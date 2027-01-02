/**
 * A refused write has to say so.
 *
 * Every committed mesh write is optimistic — the value is on screen before the
 * authority has agreed to it — and a refusal makes the peer restore the
 * pre-write state. So a rejected edit LOOKS like the field spontaneously
 * reverting, which is indistinguishable from a bug in the editor.
 *
 * One observer on the tab's peer reports them all. These pin that every shape
 * of refusal surfaces once, and — just as important — that an ACCEPTED write
 * stays silent, since a toast per keystroke would be worse than none.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeshPeer, ReportedOutcome, WriteInfo } from '@fennsorenn/mesh';
import i18n from '../src/i18n';
import {
  actionLabel,
  observeOutcomes,
  reasonText,
  ReportedError,
} from '../src/mesh/writeFeedback';
import { commitNodePath, commitSceneDelete } from '../src/mesh/writes';
import { commitElementsDelete } from '../src/mesh/elementBatch';
import { createDoc, removeDoc } from '../src/mesh/docs';
import {
  commitEnded,
  commitPlay,
  commitStop,
} from '../src/mesh/playbackWrites';
import { useToastStore } from '../src/store/toastStore';
import { docsOf, seedClip, seedEditor, testPeer } from './helpers/mesh';

const tr = (key: string, vars?: Record<string, unknown>) =>
  i18n.t(key, { ns: 'misc', ...vars }) as string;
const messages = () => useToastStore.getState().toasts.map((t) => t.message);
/** Acks, the observer and its notice: all microtasks. */
const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => useToastStore.getState().clear());

/** An observer fed by hand: what the peer reports, in one go. */
function report(...what: [ReportedOutcome, Partial<WriteInfo>?][]) {
  let cb!: (o: ReportedOutcome, w: WriteInfo) => void;
  observeOutcomes({
    onOutcome: (f: typeof cb) => ((cb = f), () => {}),
  } as Pick<MeshPeer, 'onOutcome'>);
  for (const [o, w] of what)
    cb(o, {
      rtype: 'scene_node',
      id: 'n',
      op: 'patch',
      channel: 'committed',
      ...w,
    });
  return settle();
}
const refused = (reason?: string) =>
  ({ status: 'rejected', reason }) as ReportedOutcome;
const node = () => actionLabel('scene_node');

describe('what a notice says', () => {
  it('names the reason the authority gave', async () => {
    await report([refused('name required')]);
    expect(useToastStore.getState().toasts[0].kind).toBe('error');
    expect(messages()).toEqual([
      tr('write.rejectedWithReason', {
        subject: node(),
        reason: 'name required',
      }),
    ]);
  });

  it('falls back to a reason-less message when there is none', async () => {
    await report([refused()]);
    expect(messages()).toEqual([tr('write.rejected', { subject: node() })]);
  });

  it('says that a write was not answered', async () => {
    await report([{ status: 'reverted' }]);
    expect(messages()).toEqual([tr('write.failed', { subject: node() })]);
  });

  it('says nothing when the home corrected the value', async () => {
    await report([{ status: 'corrected' } as ReportedOutcome]);
    expect(messages()).toEqual([]);
  });

  it('says nothing of a preview: the write that ends the drag reports it', async () => {
    await report([refused('denied'), { channel: 'preview' }]);
    expect(messages()).toEqual([]);
  });

  it('says that an undo was refused, not that a save was', async () => {
    await report([refused('x'), { replay: 'undo' }]);
    await report([refused(), { replay: 'redo' }]);
    expect(messages()).toEqual([
      tr('write.undoRefusedWithReason', { reason: 'x' }),
      tr('write.redoRefused'),
    ]);
  });

  it('is one for an action, named after its kind of document', async () => {
    await report([refused('x')], [refused('x')]);
    expect(messages()).toEqual([
      tr('write.rejectedWithReason', { subject: node(), reason: 'x' }),
    ]);
  });

  it('names no kind when an action had several', async () => {
    await report([refused('x')], [refused('x'), { rtype: 'scene' }]);
    expect(messages()).toEqual([
      tr('write.rejectedWithReason', {
        subject: tr('write.subject.doc'),
        reason: 'x',
      }),
    ]);
  });

  it('translates the mesh refusal codes, and passes on any other reason', () => {
    // They are codes: "cross-home" in a notice tells the user nothing.
    expect(reasonText('cross-home')).toBe(tr('write.reason.crossHome'));
    expect(reasonText('authority-offline')).toBe(
      tr('write.reason.authorityOffline')
    );
    expect(reasonText('name required')).toBe('name required');
  });

  it('has its texts in both locales', async () => {
    const en = (await import('../src/i18n/locales/en/misc.json')).default;
    const de = (await import('../src/i18n/locales/de/misc.json')).default;
    expect(Object.keys(de.write)).toEqual(Object.keys(en.write));
    expect(Object.keys(de.write.reason)).toEqual(Object.keys(en.write.reason));
    expect(de.write.undoRefused).not.toBe(en.write.undoRefused);
  });

  it('falls back to "the change" for a type without a name', () => {
    expect(actionLabel('nonsense')).toBe(tr('write.subject.doc'));
  });
});

describe('toast store', () => {
  it('collapses an identical message instead of stacking it', () => {
    // One failing gesture often produces several writes; the user learns
    // nothing from the third copy of the same sentence.
    useToastStore.getState().push('error', 'same');
    useToastStore.getState().push('error', 'same');
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });

  it('caps the stack so a failing loop cannot paper the screen', () => {
    for (let i = 0; i < 10; i++)
      useToastStore.getState().push('error', `msg ${i}`);
    expect(useToastStore.getState().toasts).toHaveLength(4);
    // The newest survive: the oldest failure is the least useful one.
    expect(useToastStore.getState().toasts.at(-1)!.message).toBe('msg 9');
  });

  it('dismisses by id', () => {
    const id = useToastStore.getState().push('error', 'a');
    useToastStore.getState().push('error', 'b');
    useToastStore.getState().dismiss(id);
    expect(useToastStore.getState().toasts.map((t) => t.message)).toEqual([
      'b',
    ]);
  });

  it('auto-dismisses after its time is up', () => {
    vi.useFakeTimers();
    useToastStore.getState().push('info', 'transient');
    expect(useToastStore.getState().toasts).toHaveLength(1);
    vi.advanceTimersByTime(4000);
    expect(useToastStore.getState().toasts).toEqual([]);
    vi.useRealTimers();
  });
});

// ── wiring ────────────────────────────────────────────────────────────────────

/** The writes of the app, on a peer whose home refuses (or not). */
describe('a refused write is reported', () => {
  /** From now on every write of `rtype` is refused. */
  const refuse = (...rtypes: string[]) => {
    for (const rtype of rtypes)
      testPeer()
        .collection(rtype)
        .onCommitted(() => {
          throw new Error('guard said no');
        });
  };

  beforeEach(() => {
    seedEditor({
      projectId: 'p1',
      scenes: [{ id: 's1', name: 'S' }],
      nodes: ['n1', 'n2', 'n3'].map((id) => ({
        id,
        name: id,
        kind: 'group',
        parentId: null,
        rootSceneNodeId: 's1',
        components: {},
        properties: {},
      })),
    });
    observeOutcomes(testPeer());
  });
  const ids = () => docsOf<{ id: string }>('scene_node').map((d) => d.id);

  it('a field edit, which nobody waits for', async () => {
    refuse('scene_node');
    commitNodePath('n1', 'name', 'Renamed');
    await settle();
    expect(messages()).toHaveLength(1);
    expect(messages()[0]).toContain('guard said no');
  });

  it('not one that is accepted', async () => {
    commitNodePath('n1', 'name', 'Renamed');
    await settle();
    expect(messages()).toEqual([]);
  });

  it('a create, whose caller is told that the user knows', async () => {
    refuse('scene_node');
    await expect(
      createDoc(
        'scene_node',
        { id: 'new', name: 'N', kind: 'group' },
        { rtype: 'scene', id: 's1' }
      )
    ).rejects.toBeInstanceOf(ReportedError);
    await settle();
    expect(messages()).toHaveLength(1);
  });

  it('a delete, which leaves the document', async () => {
    refuse('scene_node');
    expect(await removeDoc('scene_node', 'n1')).toBe(false);
    await settle();
    expect(messages()).toHaveLength(1);
    expect(ids()).toContain('n1');
  });

  it('once, when several documents were to go', async () => {
    refuse('scene_node');
    expect(
      await commitElementsDelete('scene_node', ['n1', 'n2', 'n3'], false)
    ).toBe(false);
    await settle();
    expect(messages()).toHaveLength(1);
    expect(messages()[0]).toContain(node());
    expect(ids().sort()).toEqual(['n1', 'n2', 'n3']);
  });

  it('a scene that stays', async () => {
    refuse('scene');
    expect(await commitSceneDelete('s1')).toBe(false);
    await settle();
    expect(messages()).toHaveLength(1);
  });

  it('Play and Stop, but not that a clip reached its end', async () => {
    seedClip({ id: 'c1', lanes: [], events: [] });
    refuse('clip_playback');
    // Every tab writes this by itself, in each frame until it shows.
    commitEnded('c1');
    await settle();
    expect(messages()).toEqual([]);
    commitPlay('c1');
    await settle();
    expect(messages()).toHaveLength(1);
    useToastStore.getState().clear();
    commitStop('c1');
    await settle();
    expect(messages()).toHaveLength(1);
  });
});

describe('the tab peer', () => {
  it('reports its writes from the start', async () => {
    // Without a server there is nobody to decide the write.
    vi.stubGlobal('fetch', async () => ({
      json: async () => ({ serverPeerId: 'S1' }),
    }));
    vi.stubGlobal(
      'WebSocket',
      class {
        addEventListener() {}
        send() {}
        close() {}
      }
    );
    const { initMeshPeer } =
      await vi.importActual<typeof import('../src/mesh/peer')>(
        '../src/mesh/peer'
      );
    const { peer } = await initMeshPeer();
    try {
      peer
        .collection('project')
        .create(
          { id: 'p9', name: 'P' },
          { parent: { rtype: 'home', id: 'S1' } }
        );
      await settle();
      expect(messages()).toEqual([
        tr('write.rejectedWithReason', {
          subject: actionLabel('project'),
          reason: tr('write.reason.authorityOffline'),
        }),
      ]);
    } finally {
      peer.close();
      vi.unstubAllGlobals();
    }
  });
});

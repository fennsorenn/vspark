/**
 * Connections → "Shared with you" lists the share documents our server holds
 * for a connected peer (phase 5). Mounting a scene and placing / removing an
 * object are document writes of ours (undoable), not REST calls; the legacy
 * stream unsubscribe still goes over REST (W7).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  renderWithProviders,
  screen,
  waitFor,
} from './helpers/render';
import { seedEditor, seedShare, testPeer } from './helpers/mesh';
import { ConnectionsWindow } from '../src/components/ConnectionsWindow';
import { DialogProvider } from '../src/components/DialogProvider';
import type { SharedByMe } from '../src/api/client';
import { useProjectStore } from '../src/store/projectStore';
import { useConnectionsStore } from '../src/store/connectionsStore';
import { typedCollection } from '@vspark/shared/models';
import { loadDoc } from './helpers/mesh';
import { parentIdOf } from '../src/mesh/tree';

const AUTHOR = 'author-peer';
const peerUnsubscribe = vi.fn(async () => ({}));
const unshareAll = vi.fn(async () => ({}));
let sharedByMe: SharedByMe[] = [];
vi.mock('../src/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/api/client')>()),
  getConnectionStatus: async () => ({
    enabled: true,
    status: 'ready',
    peerId: 'me',
  }),
  getConnectionIdentity: async () => ({ peerId: 'me' }),
  getConnectionPeers: async () => [
    { peerId: AUTHOR, connected: true, displayName: 'Alex' },
  ],
  getConnectionDisplayName: async () => ({ displayName: 'Me' }),
  getSharedByMe: async () => sharedByMe,
  unshareAllObject: (...a: unknown[]) =>
    (unshareAll as (...x: unknown[]) => Promise<unknown>)(...a),
  getCollabScenes: async () => [],
  peerUnsubscribe: (...a: unknown[]) =>
    (peerUnsubscribe as (...x: unknown[]) => Promise<unknown>)(...a),
}));
vi.mock('../src/sync/shareDirect', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/sync/shareDirect')>()),
  unsubscribeDirect: vi.fn(),
}));

type Node = { id: string; kind: string; components?: Record<string, unknown> };
const nodes = () => typedCollection<Node>(testPeer(), 'scene_node');

async function openShared() {
  renderWithProviders(
    <DialogProvider>
      <ConnectionsWindow visible />
    </DialogProvider>
  );
  const toggle = await screen.findByText(/Shared with you/);
  fireEvent.click(toggle);
}

describe('Connections — Shared with you', () => {
  beforeEach(() => {
    peerUnsubscribe.mockClear();
    unshareAll.mockClear();
    sharedByMe = [];
    useConnectionsStore.setState({ enabled: false, peers: [] });
    seedEditor({
      projectId: 'p1',
      activeSceneId: 's1',
      scenes: [{ id: 's1', name: 'Own' }],
    });
  });

  it('lists offers from share documents and mounts a scene', async () => {
    seedShare({
      home: AUTHOR,
      rootId: 'S',
      offer: { name: 'Stage', kind: 'scene' },
    });
    // A share without an offer (e.g. plugin names) is not listed.
    seedShare({ home: AUTHOR, rootId: 'other' });
    await openShared();

    expect(await screen.findByText('Stage')).toBeTruthy();
    const mountBtn = document.querySelector('.vs-share-mount') as HTMLElement;
    expect(document.querySelectorAll('.vs-share-mount')).toHaveLength(1);
    act(() => mountBtn.click());

    const mount = typedCollection<Node>(testPeer(), 'scene')
      .all()
      .find((n) => n.id !== 's1');
    expect(mount).toMatchObject({
      components: {
        remoteRef: { ownerPeerId: AUTHOR, remoteObjectId: 'S' },
      },
    });
    expect(useProjectStore.getState().activeSceneId).toBe(mount!.id);
  });

  it('places an object as a container and removes it again', async () => {
    seedShare({
      home: AUTHOR,
      rootId: 'obj',
      offer: { name: 'Crate', kind: 'object' },
    });
    await openShared();
    await screen.findByText('Crate');
    const containers = () =>
      nodes()
        .all()
        .filter((n) => n.kind === 'remote_object');

    act(() =>
      (document.querySelector('.vs-share-place') as HTMLElement).click()
    );
    await waitFor(() => expect(containers()).toHaveLength(1));
    expect(parentIdOf(containers()[0])).toBe('s1');
    expect(containers()[0]).toMatchObject({
      components: {
        remoteRef: { ownerPeerId: AUTHOR, remoteObjectId: 'obj' },
      },
    });

    const remove = await waitFor(() => {
      const el = document.querySelector('.vs-share-remove') as HTMLElement;
      expect(el).toBeTruthy();
      return el;
    });
    act(() => remove.click());
    await waitFor(() => expect(containers()).toHaveLength(0));
    expect(peerUnsubscribe).toHaveBeenCalledWith(AUTHOR, 'obj');

    // Removing is a document delete of ours: undo puts the container back.
    act(() => {
      testPeer().undo();
    });
    expect(containers()).toHaveLength(1);
  });

  it("does not place an object into a mounted scene (its content is the author's)", async () => {
    seedShare({
      home: AUTHOR,
      rootId: 'obj',
      offer: { name: 'Crate', kind: 'object' },
    });
    seedEditor({
      projectId: 'p1',
      activeSceneId: 'm1',
      scenes: [{ id: 's1', name: 'Own' }],
    });
    loadDoc(
      typedCollection<Node>(testPeer(), 'scene'),
      {
        id: 'm1',
        projectId: 'p1',
        name: 'Mounted',
        properties: {},
        components: {
          remoteRef: { ownerPeerId: AUTHOR, remoteObjectId: 'S' },
        },
      } as Node,
      { v: { t: 1_000_000, c: 0, n: 'seed' } }
    );
    await openShared();
    await screen.findByText('Crate');
    const place = document.querySelector(
      '.vs-share-place'
    ) as HTMLButtonElement;
    await waitFor(() => expect(place.disabled).toBe(true));
    act(() => place.click());
    expect(
      nodes()
        .all()
        .filter((n) => n.kind === 'remote_object')
    ).toHaveLength(0);
  });
});

describe('Connections — Shared by you', () => {
  beforeEach(() => {
    unshareAll.mockClear();
    useConnectionsStore.setState({
      enabled: false,
      peers: [],
      nameById: { [AUTHOR]: 'Alex' },
    });
    seedEditor({ projectId: 'p1' });
  });

  it('Unshare asks first, naming who loses access (U166)', async () => {
    sharedByMe = [
      { objectId: 'S', name: 'Stage', shareKind: 'scene', grantees: [AUTHOR] },
    ];
    renderWithProviders(
      <DialogProvider>
        <ConnectionsWindow visible />
      </DialogProvider>
    );
    const btn = await waitFor(() => {
      const el = document.querySelector('.vs-share-unshare') as HTMLElement;
      expect(el).toBeTruthy();
      return el;
    });
    act(() => btn.click());
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain('Stop sharing “Stage”?');
    expect(dialog.textContent).toContain('Alex will lose access');
    act(() =>
      (document.querySelector('.vs-dialog-cancel') as HTMLElement).click()
    );
    expect(unshareAll).not.toHaveBeenCalled();

    act(() => btn.click());
    await screen.findByRole('alertdialog');
    act(() =>
      (document.querySelector('.vs-dialog-confirm') as HTMLElement).click()
    );
    await waitFor(() => expect(unshareAll).toHaveBeenCalledWith('S'));
  });
});

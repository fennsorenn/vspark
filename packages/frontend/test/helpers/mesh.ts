/**
 * The mesh peer component tests run against: what the app's tab peer is, minus
 * the network. One fresh peer per test (reset in setup.ts), opened with the
 * shared declarations. It is not a participant, so it decides its own writes —
 * a test writes, reads back, and undoes exactly as the app does.
 *
 * Write documents with `putDoc(testPeer().collection('scene_node'), {...})`: it
 * puts each where its fields say it sits, on stubs when a test doesn't make the
 * parent itself.
 */
import { vi } from 'vitest';
import {
  type Collection,
  createMeshPeer,
  type GrantOffer,
  type MeshPeer,
  type NodeRef,
  type Rights,
  SHARE_RTYPE,
  type ShareDoc,
  shareIdFor,
  type WriteHandle,
  type WriteOpts,
} from '@fennsorenn/mesh';
import {
  MODELS,
  parentFromFields,
  TAB_TYPES,
  typedCollection,
} from '@vspark/shared/models';
import { useProjectStore } from '../../src/store/projectStore';
import { setEditorState } from './stores';

let current: MeshPeer | null = null;

export function testPeer(): MeshPeer {
  if (!current) {
    current = createMeshPeer({
      identity: { peerId: 'test-server' },
      models: MODELS,
    });
    for (const rtype of TAB_TYPES) current.collection(rtype);
  }
  return current;
}

/** What a stub sits under, and its fields. */
const STUB_PROJECT = { rtype: 'project', id: 'stub-project' };
const STUB_PARENT: Record<string, NodeRef> = {
  track_clip: { rtype: 'scene_node', id: 'stub-node' },
  behavior: { rtype: 'scene_node', id: 'stub-node' },
};

/** Hold `ref` in the peer if it isn't: a parent a test only names. It is in a
 *  project that isn't open, so no list shows it. */
function ensureHeld(peer: MeshPeer, ref: NodeRef): void {
  if (ref.rtype === 'home') return;
  const col = peer.collection(ref.rtype) as Collection<any>;
  if (col.get(ref.id)) return;
  const parent =
    ref.rtype === 'project'
      ? { rtype: 'home', id: peer.id }
      : (STUB_PARENT[ref.rtype] ?? STUB_PROJECT);
  ensureHeld(peer, parent);
  col.put(
    {
      id: ref.id,
      ...(ref.rtype === 'project'
        ? { name: '', home: peer.id }
        : { projectId: STUB_PROJECT.id, kind: 'stub' }),
    },
    { v: { t: 0, c: 0, n: 'stub' }, place: { parent, order: '' } }
  );
}

/** Hold the parent a test's documents are going to be created under. */
export const hold = (rtype: string, id: string): void =>
  ensureHeld(testPeer(), { rtype, id });

/** Where a document's fields say it sits, held in the peer. A document that
 *  names no parent gets a stub one. */
function parentOf(peer: MeshPeer, rtype: string, doc: object): NodeRef {
  const named = parentFromFields(rtype, doc as Record<string, unknown>, (id) =>
    peer.collection('spawn').get(id) ? 'spawn' : undefined
  );
  const allowed = peer.collection(rtype).cfg.parents;
  const parent =
    named ??
    (allowed?.includes('home')
      ? { rtype: 'home', id: peer.id }
      : { rtype: allowed![0]!, id: `stub-${allowed![0]}` });
  ensureHeld(peer, parent);
  return parent;
}

/** Create or replace a document where its fields say it sits. */
export function putDoc(
  col: Collection<any>,
  doc: object,
  opts: WriteOpts = {},
  peer: MeshPeer = testPeer()
): WriteHandle {
  const parent = parentOf(peer, col.rtype, doc);
  return col.create(doc, { ...opts, parent });
}

/** Load a document, as from a snapshot: no write, nothing to undo. */
export function loadDoc(
  col: Collection<any>,
  doc: object,
  opts: { v: { t: number; c: number; n: string } },
  peer: MeshPeer = testPeer()
): void {
  const parent = parentOf(peer, col.rtype, doc);
  col.put(doc, { ...opts, place: { parent, order: '' } });
}

/** The peer as `getMeshHandles()` returns it in the app. */
export function testHandles() {
  const peer = testPeer();
  const collections: Record<string, Collection<Record<string, unknown>>> = {};
  for (const rtype of [...TAB_TYPES, SHARE_RTYPE])
    collections[rtype] = peer.collection(rtype) as never;
  return { peer, serverPeerId: 'test-server', collections };
}

export function resetTestPeer(): void {
  current?.close();
  current = null;
}

/** Editor-state keys that are mesh documents now, by the collection holding
 *  them. */
const MESH_SLICES: Record<string, string> = {
  behaviors: 'behavior',
  cameraEffects: 'camera_effect',
  composeLayers: 'compose_layer',
  composeScenes: 'compose_layer',
  nodes: 'scene_node',
  scenes: 'scene_node',
  themes: 'theme',
  looks: 'look',
};

/** Project-scoped collections: the hooks show only the open project's. */
const PROJECT_SCOPED = new Set([
  'compose_layer',
  'scene_node',
  'theme',
  'look',
]);

/** Each seed is newer than the last, so re-seeding a document replaces it. */
let seedClock = 0;

/**
 * Seed editor state the way the app holds it: the keys that are mesh documents
 * (MESH_SLICES) go into the test peer — hydrated, so they are not on the undo
 * stack — and everything else into the zustand store. A scene (`scenes`) is a
 * `kind: 'scene'` root node; documents without a `projectId` get the open
 * project's (one is opened if none is).
 */
export function seedEditor(state: Record<string, unknown>): void {
  const rest: Record<string, unknown> = { ...state };
  const projectId =
    (state.projectId as string | undefined) ??
    useProjectStore.getState().projectId ??
    'proj-test';
  rest.projectId = projectId;
  ensureHeld(testPeer(), { rtype: 'project', id: projectId });
  for (const [key, rtype] of Object.entries(MESH_SLICES)) {
    if (!(key in rest)) continue;
    let docs = rest[key] as Record<string, unknown>[];
    delete rest[key];
    if (key === 'scenes')
      docs = docs.map((sc) => ({
        id: sc.id,
        name: sc.name,
        kind: 'scene',
        rootSceneNodeId: sc.id,
        parentId: null,
        components: {},
        properties: sc.runtimeSettings ?? {},
        projectId: sc.projectId ?? projectId,
      }));
    else if (PROJECT_SCOPED.has(rtype))
      docs = docs.map((d) => ({ projectId, ...d }));
    const col = typedCollection<{ id: string }>(testPeer(), rtype);
    for (const d of docs)
      loadDoc(col, d, { v: { t: ++seedClock, c: 0, n: 'seed' } });
  }
  // Files (the editor's `AssetFile` shape) → `asset_file` documents.
  if ('assets' in rest) {
    const files = rest.assets as Record<string, unknown>[];
    delete rest.assets;
    const col = typedCollection<{ id: string }>(testPeer(), 'asset_file');
    files.forEach((f, i) =>
      loadDoc(
        col,
        {
          id: f.id as string,
          projectId: (f.projectId as string | undefined) ?? projectId,
          originalName: (f.name as string | undefined) ?? '',
          storedPath: (f.url as string | undefined) ?? '',
          mimeType: (f.mimeType as string | undefined) ?? '',
          size: 0,
          hash: '',
          isDeduplicated: false,
          // Listed newest first: keep the seeded order.
          createdAt: new Date(Date.UTC(2026, 0, 1) - i * 1000).toISOString(),
          metadata: f.metadata ?? null,
        } as { id: string },
        { v: { t: ++seedClock, c: 0, n: 'seed' } }
      )
    );
  }
  setEditorState(rest);
}

/** One collection's documents, in the test peer (stub parents left out). */
export function docsOf<T extends object = Record<string, unknown>>(
  rtype: string
): T[] {
  return typedCollection<T & { kind?: string }>(testPeer(), rtype)
    .all()
    .filter((d) => d.kind !== 'stub');
}

/** A track clip in record form (lists) → its document form (keyed by id), as
 *  the mesh holds it. */
export function clipDoc(clip: {
  id: string;
  lanes: { id: string; keyframes: { id: string }[] }[];
  events: { id: string }[];
}): Record<string, unknown> {
  const byId = <T extends { id: string }>(xs: readonly T[]) =>
    Object.fromEntries(xs.map((x) => [x.id, x]));
  return {
    ...clip,
    lanes: byId(
      clip.lanes.map((l) => ({ ...l, keyframes: byId(l.keyframes) }))
    ),
    events: byId(clip.events),
  };
}

/** Put a track clip (record form) into the test peer. */
export function seedClip(clip: Parameters<typeof clipDoc>[0]): void {
  loadDoc(testPeer().collection('track_clip'), clipDoc(clip), {
    v: { t: ++seedClock, c: 0, n: 'seed' },
  });
}

/** Put a share document into the test peer, as the mesh makes one on our
 *  server from the grant `home` delivered on scene node `rootId`. */
export function seedShare(s: {
  home: string;
  rootId: string;
  offer?: GrantOffer;
  rights?: Rights;
  link?: 'up' | 'down';
}): ShareDoc {
  const doc: ShareDoc = {
    id: shareIdFor(s.home, s.rootId),
    holder: 'test-server',
    home: s.home,
    root: { rtype: 'scene_node', id: s.rootId },
    types: ['scene_node'],
    rights: s.rights ?? { read: true },
    grants: [],
    ...(s.offer ? { offer: s.offer } : {}),
    link: s.link ?? 'up',
  };
  loadDoc(testPeer().collection(SHARE_RTYPE), doc, {
    v: { t: ++seedClock, c: 0, n: 'seed' },
  });
  return doc;
}

/** Remove a share document, as the mesh does when its grant is withdrawn. */
export function dropShare(home: string, rootId: string): void {
  typedCollection<ShareDoc>(testPeer(), SHARE_RTYPE).remove(
    shareIdFor(home, rootId),
    { undo: false }
  );
}

/** Stand in for the server's command handlers: every command of `type` is
 *  answered by `answer`. Returns what was sent, and to which mailbox. */
export function answerCommands<C extends object>(
  type: string,
  answer: (cmd: C) => object
): { cmd: C; mailbox: string; home: string | undefined }[] {
  const sent: { cmd: C; mailbox: string; home: string | undefined }[] = [];
  const { mailboxes } = testPeer();
  const open = mailboxes.open.bind(mailboxes);
  vi.spyOn(mailboxes, 'open').mockImplementation(((
    t: string,
    id: string,
    opts?: { home?: string }
  ) =>
    t !== type
      ? open(t, id, opts as never)
      : {
          request: async (cmd: C) => {
            sent.push({ cmd, mailbox: id, home: opts?.home });
            return { status: 'replied', data: answer(cmd) };
          },
        }) as never);
  return sent;
}

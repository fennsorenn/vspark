/**
 * The mesh peer component tests run against: what the app's tab peer is, minus
 * the network. One fresh peer per test (reset in setup.ts), opened with the
 * shared declarations. It is not a participant, so it decides its own writes —
 * a test writes, reads back, and undoes exactly as the app does.
 *
 * Write documents with `putDoc(testPeer().collection('scene_node'), {...})`, each
 * as one flat record that also names what it belongs to (`nodeId`, `parentId` ...,
 * shared/test/helpers/docs.ts): it
 * puts each where its fields say it sits, on stubs when a test doesn't make the
 * parent itself. What a test hands to a component or a pure function is an
 * `asDoc(rtype, {...})`.
 */
import { vi } from 'vitest';
import {
  type Collection,
  createMeshPeer,
  type GrantOffer,
  type MeshPeer,
  type NodeRef,
  parentOf,
  type Rights,
  SHARE_RTYPE,
  type ShareDoc,
  shareIdFor,
  type WriteHandle,
  type WriteOpts,
} from '@fennsorenn/mesh';
import {
  MODELS,
  orderOfRow,
  TAB_TYPES,
  typedCollection,
} from '@vspark/shared/models';
import { asDoc, fieldsIn, placeIn } from '../../../shared/test/helpers/docs';
import { useProjectStore } from '../../src/store/projectStore';
import { setEditorState } from './stores';

export { asDoc };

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
  scene_node: { rtype: 'scene', id: 'stub-scene' },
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
        ? { name: '' }
        : { kind: 'stub', stub: true }),
    },
    { v: { t: 0, c: 0, n: 'stub' }, place: { parent, order: '' } }
  );
}

/** Hold the parent a test's documents are going to be created under. */
export const hold = (rtype: string, id: string): void =>
  ensureHeld(testPeer(), { rtype, id });

/** The types that make up a scene: what names the scene root in a record, and
 *  the type and (if it has one) kind of a root. */
const IN_SCENE: Record<string, { root: string; rtype: string; kind?: string }> =
  {
    scene_node: { root: 'rootSceneNodeId', rtype: 'scene' },
    compose_layer: {
      root: 'rootComposeSceneId',
      rtype: 'compose_layer',
      kind: 'compose_scene',
    },
  };

/** The scene root a flat element record is under, held in the peer: the one it
 *  names, else one stub scene per project. */
function heldRoot(peer: MeshPeer, rtype: string, d: Record<string, any>) {
  const { root, kind, rtype: of } = IN_SCENE[rtype]!;
  const parent = d.projectId
    ? { rtype: 'project', id: d.projectId as string }
    : STUB_PROJECT;
  const id = d[root] && d[root] !== d.id ? d[root] : `stub-scene:${parent.id}`;
  ensureHeld(peer, parent);
  const col = peer.collection(of) as Collection<any>;
  if (!col.get(id))
    col.put(
      {
        id,
        name: '',
        ...(kind ? { kind } : {}),
        components: {},
        properties: {},
        stub: true,
      },
      { v: { t: 0, c: 0, n: 'stub' }, place: { parent, order: '' } }
    );
  return { rtype: of, id: id as string };
}

/** Where a flat record says it sits (or a document carries), held in the peer.
 *  One that names no parent gets a stub one. */
function parentFor(peer: MeshPeer, rtype: string, doc: object): NodeRef {
  const d = doc as Record<string, any>;
  const carried = parentOf(doc);
  // An element's parent nobody seeded (yet): a stub scene of its project.
  if (
    IN_SCENE[rtype] &&
    (carried?.rtype === rtype || carried?.rtype === 'scene') &&
    !peer.collection(carried.rtype).get(carried.id)
  )
    return heldRoot(peer, rtype, { ...d, [IN_SCENE[rtype]!.root]: carried.id });
  if (
    !carried &&
    IN_SCENE[rtype] &&
    !(d.kind && d.kind === IN_SCENE[rtype]!.kind)
  ) {
    const root = heldRoot(peer, rtype, d);
    if (!d.parentId || d.parentId === root.id) return root;
    const col = peer.collection(rtype) as Collection<any>;
    if (!col.get(d.parentId))
      col.put(
        { id: d.parentId, kind: 'stub', stub: true },
        { v: { t: 0, c: 0, n: 'stub' }, place: { parent: root, order: '' } }
      );
    return { rtype, id: d.parentId };
  }
  const named0 = carried ?? placeIn(rtype, doc);
  // A record names a scene as a node.
  const at =
    named0?.rtype === 'scene_node' && peer.collection('scene').get(named0.id)
      ? { ...named0, rtype: 'scene' }
      : named0;
  const named =
    at && peer.collection('spawn').get(at.id) ? { ...at, rtype: 'spawn' } : at;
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
  const parent = parentFor(peer, col.rtype, doc);
  return col.create(fieldsIn(col.rtype, doc), { ...opts, parent });
}

/** Load a document, as from a snapshot: no write, nothing to undo. Its place
 *  among its siblings is its record's `orderKey`. */
export function loadDoc(
  col: Collection<any>,
  doc: object,
  opts: { v: { t: number; c: number; n: string } },
  peer: MeshPeer = testPeer()
): void {
  const parent = parentFor(peer, col.rtype, doc);
  col.put(fieldsIn(col.rtype, doc), {
    ...opts,
    place: { parent, order: orderOfRow(col.rtype, doc) },
  });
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
  scenes: 'scene',
  behaviors: 'behavior',
  cameraEffects: 'camera_effect',
  composeLayers: 'compose_layer',
  composeScenes: 'compose_layer',
  nodes: 'scene_node',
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
 * stack — and everything else into the zustand store. Documents without a `projectId` get the open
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

/** The ids of `parentId`'s children of one type, in sibling order. */
export const childIds = (rtype: string, parentId: string): string[] =>
  testPeer()
    .tree.children(parentId, rtype)
    .map((c) => c.id);

/** One collection's documents, in the test peer (stub parents left out). */
export function docsOf<T extends object = Record<string, unknown>>(
  rtype: string
): T[] {
  return typedCollection<T & { stub?: boolean }>(testPeer(), rtype)
    .all()
    .filter((d) => !d.stub);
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
 *  server from the grant `home` delivered on scene or scene node `rootId`. */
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
    root: {
      rtype: s.offer?.kind === 'scene' ? 'scene' : 'scene_node',
      id: s.rootId,
    },
    types: ['scene', 'scene_node'],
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

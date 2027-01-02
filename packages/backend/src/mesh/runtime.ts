/**
 * Runtime state as mesh documents — graph-driven param overrides, and the
 * published data fields that feed templates — plus the mailboxes for one-shot
 * sound cues.
 *
 * Overrides and data fields are STATE, not events: a tab that connects later
 * gets the current values with its subscription. They are on the runtime
 * channel (@vspark/shared/models, RUNTIME): reliable, never saved, and never on
 * an undo stack, so a graph that fires overrides at 60 Hz doesn't bury the
 * author's undo steps. A sound cue is an EVENT: it is played once by whoever
 * listens now, so it is a message.
 *
 * ## Keying (overrides)
 *
 * `${targetKind}:${targetId}:${paramPath}` — one document per overridden path,
 * so two graphs overriding different params of one node don't clobber each
 * other, and a clear is a plain `remove`. `targetKind` has no colon and
 * `targetId` is a uuid, so the two `indexOf` splits are unambiguous even though
 * a paramPath contains dots.
 *
 * An override sits under its TARGET, so the scene-subtree grants carry it — the
 * same way track clips ride a scene grant. A spawned copy's overrides target the
 * spawn's id and hang off the `spawn` document (which hangs off its source's
 * scene), so they ride the same grants.
 */
import {
  type Collection,
  MAILBOX_RTYPE,
  type Mailbox,
  type MailSubscription,
  type MeshBlobs,
  type MeshPeer,
  SHARE_RTYPE,
  type ShareDoc,
} from '@fennsorenn/mesh';
import type { ParamTargetKind } from '@vspark/shared/paramPaths';
import { typedCollection } from '@vspark/shared/models';
import type { SoundCue } from '@vspark/shared/types';
import { soundCueId } from '@vspark/shared';
import {
  mountProjectsOfShare,
  mountsOfShare,
  shareIdOfMount,
} from './mounts.js';

export { RUNTIME as RUNTIME_CHANNEL } from '@vspark/shared/models';
export const RUNTIME_OVERRIDE_RTYPE = 'runtime_override';

export interface RuntimeOverrideDoc {
  /** `${targetKind}:${targetId}:${paramPath}` */
  id: string;
  /** The kind of the entity it is on (its parent); on a spawned copy, that of
   *  the entity copied. */
  targetKind: ParamTargetKind;
  paramPath: string;
  value: number | string | boolean;
  [k: string]: unknown;
}

/** The document id for one overridden param path. */
export const overrideKey = (
  targetKind: ParamTargetKind,
  targetId: string,
  paramPath: string
): string => `${targetKind}:${targetId}:${paramPath}`;

/** Split a key back into its parts, or null if it isn't one of ours. */
export function parseOverrideKey(key: string): {
  targetKind: ParamTargetKind;
  targetId: string;
  paramPath: string;
} | null {
  const i = key.indexOf(':');
  if (i < 0) return null;
  const targetKind = key.slice(0, i) as ParamTargetKind;
  if (targetKind !== 'scene_node' && targetKind !== 'compose_layer')
    return null;
  const rest = key.slice(i + 1);
  const j = rest.indexOf(':');
  if (j < 0) return null;
  return {
    targetKind,
    targetId: rest.slice(0, j),
    paramPath: rest.slice(j + 1),
  };
}

// --- data channels -----------------------------------------------------------

export const DATA_FIELD_RTYPE = 'data_field';

/** One published field of one scope.
 *
 *  ONE DOCUMENT PER FIELD, not per scope. The bus MERGES fields into a scope
 *  precisely so two producers publishing different fields don't clobber each
 *  other; a whole-scope document would reinstate that clobber at the LWW layer,
 *  and the alternative — a dotted path per field — cannot survive a field label
 *  containing a dot, and the labels are arbitrary user text from `set_data`'s
 *  input ports.
 *
 *  It hangs off the entity it is scoped to. A field of no entity, and a
 *  writer-tree patch (a field this server publishes into a scope of another
 *  home's entity, a mounted scene's node or layer, keyed by
 *  {@link dataFieldPatchKey}), hangs off the writing server's home. */
export interface DataFieldDoc {
  /** `${scope}:${field}` — scope is an entity id or '' for global, so it never
   *  contains a colon and the single split is unambiguous. */
  id: string;
  scope: string;
  /** What `scope` names; `null` for the global scope, and for a project's,
   *  which belong to no entity. */
  scopeKind: 'scene_node' | 'compose_layer' | null;
  /** Set on a patch written by `seed` (a declared field's placeholder,
   *  before the first publish). Readers rank it below the author's field;
   *  the first real publish rewrites the patch without it. */
  seeded?: true;
  field: string;
  value: unknown;
  [k: string]: unknown;
}

export const dataFieldKey = (scope: string, field: string): string =>
  `${scope}:${field}`;

/** A writer-tree patch of a field scoped to another home's entity
 *  (mesh-home-tree.md phase 6): one per (writer, scope, field), so it never
 *  shares an id with the author's own field document. Inferred scheme. */
export const dataFieldPatchKey = (
  writer: string,
  scope: string,
  field: string
): string => `~${writer}:${scope}:${field}`;

/** Split a data-field key. The scope may be empty (global). */
export function parseDataFieldKey(
  key: string
): { scope: string; field: string } | null {
  const i = key.indexOf(':');
  if (i < 0) return null;
  return { scope: key.slice(0, i), field: key.slice(i + 1) };
}

/** Is it a writer-tree patch (see {@link dataFieldPatchKey})? */
export const isDataFieldPatch = (d: { id: string }): boolean =>
  d.id.startsWith('~');

// --- sound cues ----------------------------------------------------------------

export const SOUND_CUE_RTYPE = 'sound_cue';

/** How long a cue waits in its mailbox: long enough for a tab whose link just
 *  dropped, too short to be heard out of place. */
export const SOUND_CUE_TIMEOUT_MS = 5000;

/** A cue as it is sent; each copy is a message with an id of its own. */
export type SoundCueMessage = Omit<SoundCue, 'id'>;
type CueBox = Mailbox<Record<string, unknown>>;

let _overrides: Collection<RuntimeOverrideDoc> | null = null;
let _dataFields: Collection<DataFieldDoc> | null = null;
let _peer: MeshPeer | null = null;
let _unwatch: (() => void) | null = null;
let _blobs: MeshBlobs | null = null;
let _home: string | null = null;

/** Register the runtime channel + collections. Idempotent. */
export function initMeshRuntime(peer: MeshPeer): void {
  if (_overrides) return;
  // Tabs display these; only this server writes them.
  _overrides = typedCollection<RuntimeOverrideDoc>(
    peer,
    RUNTIME_OVERRIDE_RTYPE
  );
  _dataFields = typedCollection<DataFieldDoc>(peer, DATA_FIELD_RTYPE);
  _blobs = peer.blobs;
  _home = peer.id;
  _peer = peer;
  for (const rtype of [
    RUNTIME_OVERRIDE_RTYPE,
    DATA_FIELD_RTYPE,
    SOUND_CUE_RTYPE,
  ])
    peer.grants.grant({
      id: 'tabs:' + rtype,
      grantee: peer.id, // our tabs: they display these, only we write them
      root: { rtype: 'home', id: peer.id },
      types: [rtype],
      rights: { read: true },
    });
  openProjectSoundBoxes(peer);
}

/** The override collection, or null before the mesh is up (tests that skip it,
 *  and the window before `initBackendMesh`). Callers no-op rather than throw:
 *  an override is best-effort by design — the bus logs and drops on a bad path
 *  too, and a missing store must not take down a running graph. */
export function overrideCollection(): Collection<RuntimeOverrideDoc> | null {
  return _overrides;
}

/** The data-field collection, or null before the mesh is up. Same best-effort
 *  contract as {@link overrideCollection}. */
export function dataFieldCollection(): Collection<DataFieldDoc> | null {
  return _dataFields;
}

/** Whether this server holds the document and decides it. */
export const ownsDocument = (ref: { rtype: string; id: string }): boolean =>
  !!_peer?.collection(ref.rtype).get(ref.id) &&
  _peer.decider.isSelf(ref.rtype, ref.id);

/** The id of this server's home document (its peer id), for runtime
 *  documents that hang off it; null before the mesh is up. */
export function runtimeHome(): string | null {
  return _home;
}

/** The mailbox for the sound cues of a project (its tabs play them) or of a
 *  shared scene (the servers that mount it pass them on); made when it isn't
 *  there. Null before the mesh is up. */
export function soundCueBox(root: {
  rtype: 'project' | 'scene_node';
  id: string;
}): CueBox | null {
  const id = soundCueId(root.id);
  if (!_peer) return null;
  return _peer.collection(MAILBOX_RTYPE).get(id)
    ? _peer.mailboxes.open(SOUND_CUE_RTYPE, id)
    : _peer.mailboxes.create(SOUND_CUE_RTYPE, {
        id,
        parent: root,
        timeoutMs: SOUND_CUE_TIMEOUT_MS,
      });
}

/** That mailbox, without the cues it still holds (made when it isn't there).
 *  Who listens to it goes on with the new one. */
export function emptySoundCueBox(root: {
  rtype: 'project' | 'scene_node';
  id: string;
}): void {
  const boxes = _peer?.collection(MAILBOX_RTYPE);
  const id = soundCueId(root.id);
  if (boxes?.get(id)) boxes.remove(id, { undo: false });
  soundCueBox(root);
}

/** Every project has its mailbox from the start, so that its tabs are
 *  subscribed when the first cue comes. */
function openProjectSoundBoxes(peer: MeshPeer): void {
  const projects = typedCollection<{ id: string }>(peer, 'project');
  const open = (id: string) => soundCueBox({ rtype: 'project', id });
  for (const p of projects.all()) open(p.id);
  _unwatch = projects.observe('**', (c) => {
    if (c.op !== 'remove' && c.doc && peer.decider.isSelf('project', c.id))
      peer.afterCommit(() => open(c.id));
  });
}

/** Mounting server: listen to the cues of every scene another server shares
 *  with us that one of our projects mounts, and pass each on to the mailboxes
 *  of those projects, so our tabs play it like any of their sounds. Whether the
 *  author lets us hear them is a grant of theirs (./collab.ts): without it the
 *  subscription waits. `boxOf`: a project's mailbox (a test runs several peers
 *  in one process). Returns the unsubscribe. */
export function relayCollaboratorCues(
  peer: MeshPeer,
  boxOf = (projectId: string) =>
    soundCueBox({ rtype: 'project', id: projectId })
): () => void {
  const heard = new Map<string, MailSubscription>();
  const shares = typedCollection<ShareDoc>(peer, SHARE_RTYPE);
  const listen = (share: ShareDoc): MailSubscription =>
    peer.mailboxes
      .open(SOUND_CUE_RTYPE, soundCueId(share.root.id), { home: share.home })
      .subscribe(({ data }) => {
        const { id: _, ...cue } = data;
        for (const projectId of mountProjectsOfShare(peer, share.id))
          boxOf(projectId)?.send({
            ...cue,
            projectId,
          });
      });
  const update = (shareId: string): void => {
    const share = shares.get(shareId);
    const wanted =
      !!share &&
      share.root.rtype === 'scene_node' &&
      mountsOfShare(peer, shareId).length > 0;
    const sub = heard.get(shareId);
    if (wanted && !sub) heard.set(shareId, listen(share));
    else if (!wanted && sub) {
      sub.unsubscribe();
      heard.delete(shareId);
    }
  };
  for (const s of shares.all()) update(s.id);
  const unwatch = [
    shares.observe('**', (c) => update(c.id)),
    typedCollection<Record<string, unknown>>(peer, 'scene_node').observe(
      '**',
      (c) => {
        const mounts = shareIdOfMount(c.doc);
        if (mounts) update(mounts);
        else if (c.op === 'remove')
          for (const id of [...heard.keys()]) update(id);
      }
    ),
  ];
  return () => {
    for (const u of unwatch) u();
    for (const s of heard.values()) s.unsubscribe();
    heard.clear();
  };
}

/** The mesh blob store (generated audio for sound cues), or null before the
 *  mesh is up. */
export function meshBlobs(): MeshBlobs | null {
  return _blobs;
}

/** Test seam — drops the registered collections so the next init rebuilds
 *  them against a fresh peer. */
export function resetMeshRuntime(): void {
  _overrides = null;
  _dataFields = null;
  _home = null;
  _peer = null;
  _unwatch?.();
  _unwatch = null;
  _blobs = null;
}

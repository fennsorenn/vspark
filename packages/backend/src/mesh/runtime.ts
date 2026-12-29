/**
 * Runtime state as mesh documents — graph-driven param overrides, and the
 * published data fields that feed templates — plus one-shot sound cues on the
 * unretained `control` channel.
 *
 * Both used to travel three transports at once: the local `/ws` broadcast
 * (`runtime_override_set` / `data_channel_set` / `_clear`, plus a `_snapshot`
 * replayed to each new client), the collab `runtime_control` relay, and the
 * object-share `_share_override` / `_share_datachannel` envelopes. Three
 * writers, three delivery guarantees, and a fourth copy of the state in each
 * manager's own map.
 *
 * They are STATE, not events: each manager held every live value (`_bySceneId`,
 * `_scopes`) precisely so it could replay them to a freshly-connected tab. That
 * is what a retained channel is, so the collections replace the maps — a
 * subscriber gets the current values in its subscription snapshot, and the
 * `_snapshot` messages have nothing left to do.
 *
 * ## Why this channel and not `committed` or `control`
 *
 * - `committed` acks through the collection authority, and an acked write is a
 *   logged one: a graph firing overrides at 60 Hz would bury the authoring
 *   tab's undo stack under writes the user never made. Only
 *   `ch.ack === 'authority'` writes are logged, so dropping `ack` drops them
 *   from undo — which is the intent, not an accident of configuration.
 * - `control` (used by clip/runtime events) is `retained: false`. Events are
 *   fine to lose if you weren't listening; an override is not. A late joiner
 *   would render the un-overridden value forever.
 *
 * So: reliable + stamped + retained, no ack. Stamped is not optional — LWW
 * needs versions, and the registry rejects a retained channel without it.
 *
 * ## Keying (overrides)
 *
 * `${targetKind}:${targetId}:${paramPath}` — one document per overridden path,
 * so two graphs overriding different params of one node don't clobber each
 * other, and a clear is a plain `remove`. `targetKind` has no colon and
 * `targetId` is a uuid, so the two `indexOf` splits are unambiguous even though
 * a paramPath contains dots.
 *
 * Containment parent is the TARGET, so the existing scene-subtree grants route
 * overrides cross-type — the same trick track clips use to ride a scene grant.
 * A spawned copy's overrides target the spawn's id, and the containment index
 * keys by id across rtypes, so they hang off the `spawn` document (which hangs
 * off its source's scene) and ride the same scene grants.
 */
import type { Collection, MeshBlobs, MeshPeer } from '@fennsorenn/mesh';
import type { ParamTargetKind } from '@vspark/shared/paramPaths';
import { modelDecl } from '@vspark/shared/models';
import type { SoundCue } from '@vspark/shared/types';
import { soundCueId } from '@vspark/shared';

/** Built-in mesh channel: retained state that must reach late joiners, without
 *  an ack (and so without an undo entry). */
export const RUNTIME_CHANNEL = 'runtime';
export const RUNTIME_OVERRIDE_RTYPE = 'runtime_override';

export interface RuntimeOverrideDoc {
  /** `${targetKind}:${targetId}:${paramPath}` */
  id: string;
  targetKind: ParamTargetKind;
  targetId: string;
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

/** Containment: an override hangs off the entity it overrides, so a grant
 *  rooted at a scene whose types list `runtime_override` (SCENE_TREE_TYPES)
 *  covers every override inside it. Declared in `@vspark/shared/models`. */
export const overrideParent = modelDecl('runtime_override').parent!;

// --- data channels -----------------------------------------------------------

export const DATA_FIELD_RTYPE = 'data_field';

/** One published field of one scope.
 *
 *  ONE DOCUMENT PER FIELD, not per scope. The bus MERGES fields into a scope
 *  precisely so two producers publishing different fields don't clobber each
 *  other; a whole-scope document would reinstate that clobber at the LWW layer,
 *  and the alternative — a dotted path per field — cannot survive a field label
 *  containing a dot, and the labels are arbitrary user text from `set_data`'s
 *  input ports. */
export interface DataFieldDoc {
  /** `${scope}:${field}` — scope is an entity id or '' for global, so it never
   *  contains a colon and the single split is unambiguous. */
  id: string;
  scope: string;
  /** What `scope` names, so both peers derive the same containment parent
   *  without a database lookup. `null` for the global scope, which belongs to
   *  no entity. */
  scopeKind: 'scene_node' | 'compose_layer' | null;
  /** The writing server's peer id. Set on global-scope fields (scope ''),
   *  and on writer-tree patches: a field this server publishes into a scope
   *  of another home's entity (a mounted scene's node or layer), keyed by
   *  {@link dataFieldPatchKey}. Both hang off that server's home document.
   *  Absent on fields scoped to our own entities. */
  home?: string;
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

/** Containment: a scoped field hangs off the entity it is scoped to, so a
 *  share/collab subtree grant carries it. A global field belongs to no entity
 *  and hangs off the writing server's home (its `home` field); so does a
 *  writer-tree patch (a field scoped to another home's entity). Both reach
 *  our tabs through the grant rooted at that home. Declared in `@vspark/shared/models`. */
export const dataFieldParent = modelDecl('data_field').parent!;

// --- sound cues ----------------------------------------------------------------

/** Built-in mesh channel: commands that must not drop but are events, not
 *  state — never replayed to a participant that connects later. */
export const CONTROL_CHANNEL = 'control';

/** One-shot sounds for a whole project, on the unretained `control`
 *  channel. Keyed by project (`soundCueId(projectId)`: one live slot per
 *  project, so cues stay in order); a fresh `cueId` makes a repeat still a
 *  change. */
export const SOUND_CUE_RTYPE = 'sound_cue';
export type SoundCueDoc = SoundCue & { [k: string]: unknown };

let _overrides: Collection<RuntimeOverrideDoc> | null = null;
let _dataFields: Collection<DataFieldDoc> | null = null;
let _sounds: Collection<SoundCueDoc> | null = null;
let _blobs: MeshBlobs | null = null;
let _home: string | null = null;

/** Register the runtime channel + collections. Idempotent. */
export function initMeshRuntime(peer: MeshPeer): void {
  if (_overrides) return;
  // `runtime` and `control` are built-in mesh channels. Tabs display these
  // documents; only this server writes them.
  _overrides = peer.collection<RuntimeOverrideDoc>(RUNTIME_OVERRIDE_RTYPE);
  _dataFields = peer.collection<DataFieldDoc>(DATA_FIELD_RTYPE);
  _sounds = peer.collection<SoundCueDoc>(SOUND_CUE_RTYPE);
  _blobs = peer.blobs;
  _home = peer.id;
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

/** The id of this server's home document (its peer id), for runtime
 *  documents that hang off it; null before the mesh is up. */
export function runtimeHome(): string | null {
  return _home;
}

/** The sound-cue collection, or null before the mesh is up. */
export function soundCueCollection(): Collection<SoundCueDoc> | null {
  return _sounds;
}

/** Mounting server: an author's cue copy addressed to us (`sceneId`, a
 *  scene that author shared with us) becomes an ordinary cue of every project
 *  that mounts the scene (*inferred*, phase 5), so our tabs play it like any
 *  of its sounds. Rewritten, not passed on as is: hung off the shared scene
 *  it would also travel back to the author (who granted us writes there) and
 *  on to every other peer that mounts the scene. Returns the unsubscribe. */
export function relayCollaboratorCues(
  peer: MeshPeer,
  mountProjects: (sceneId: string, authorPeerId: string) => string[]
): () => void {
  const col = peer.collection<SoundCueDoc>(SOUND_CUE_RTYPE);
  return col.observe('**', (c) => {
    const doc = c.doc;
    if (c.op === 'remove' || !doc || c.origin === peer.id) return;
    if (typeof doc.sceneId !== 'string' || !doc.sceneId) return;
    const { sceneId, ...cue } = doc;
    for (const projectId of mountProjects(sceneId, c.origin)) {
      const id = soundCueId(projectId);
      col.set(id, '', { ...cue, id, projectId }, { channel: CONTROL_CHANNEL });
    }
  });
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
  _sounds = null;
  _blobs = null;
}

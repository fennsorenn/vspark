/** Runtime document types: short-lived state the server's graphs and
 *  managers publish (overrides, spawned copies, data fields, cues, statuses,
 *  stream frames). */
import { clockField, field, model } from '@fennsorenn/mesh';
import {
  CONTROL,
  type Dto,
  either,
  homeOf,
  inProject,
  nonEmpty,
  type ParentRef,
  RUNTIME,
  scopedTo,
} from './parents.js';

/** Runtime state hangs off the entity it targets or is scoped to. */
@model('runtime_override', { channels: [RUNTIME] })
export class RuntimeOverrideModel {
  @field('string') id!: string;
  @field('string') targetKind!: string;
  @field('uuid') targetId!: string;

  static parent = scopedTo('targetKind', 'targetId');
}

/** A spawned copy (@vspark/shared/spawn): written by the server whose graph
 *  spawned it, gone when it ends and on that server's restart. A spawn of
 *  the writer's own content hangs off its source's scene (a scene root node
 *  or a compose scene), so a collab grant on the scene carries it. A spawn of
 *  another home's content (a mounted scene's clip) carries `home` = its
 *  writer and hangs off the writer's home: a writer-tree patch
 *  (dev-notes/plans/mesh-home-tree.md, phase 6). A runtime override on the
 *  copy hangs off the spawn by its id. startedAt / endsAt are on the
 *  writer's clock. */
@model('spawn', { channels: [RUNTIME] })
export class SpawnModel {
  @field('string') id!: string;
  @field('string') home!: string;
  @field('string') kind!: string;
  @field('uuid') sceneId!: string;
  @clockField() @field('timestamp') startedAt!: number;
  @clockField() @field('timestamp') endsAt!: number;

  static parent = either(homeOf('home'), scopedTo('kind', 'sceneId'));
}

/** A data field scoped to an entity of the writer's own home hangs off it;
 *  a global one (scope '') hangs off the home of the server that publishes
 *  it (`home`). A field scoped to another home's entity (a mounted scene's
 *  node or layer) carries both the scope and `home` = its writer, and hangs
 *  off the writer's home: a writer-tree patch (mesh-home-tree.md, phase 6). */
@model('data_field', { channels: [RUNTIME] })
export class DataFieldModel {
  @field('string') id!: string;
  @field('string') home!: string;
  @field('string') scopeKind!: string | null;
  @field('string') scope!: string;

  static parent = either(homeOf('home'), scopedTo('scopeKind', 'scope'));
}

/** A one-shot sound for a whole project, hanging off the project (id
 *  `soundCueId(projectId)`, so it does not share the project's id). A copy
 *  for the peers that mount one of the project's shared scenes hangs off
 *  that scene, so the scene's collab grant carries it. */
@model('sound_cue', { channels: [CONTROL] })
export class SoundCueModel {
  @field('string') id!: string;
  @field('uuid') sceneId!: string;
  @field('uuid') projectId!: string;

  static parent = either(
    (d: Dto): ParentRef =>
      nonEmpty(d.sceneId) ? { rtype: 'scene_node', id: d.sceneId } : null,
    inProject()
  );
}

/** A status about a document hangs off it; a status about the server itself
 *  (no `of`) hangs off that server's home (`home`). */
@model('server_status', { channels: [RUNTIME] })
export class ServerStatusModel {
  @field('string') id!: string;
  @field('json') of!: { rtype: string; id: string } | null;
  @field('string') home!: string;

  static parent = either((d: Dto): ParentRef => {
    const of = d.of as { rtype?: unknown; id?: unknown } | null | undefined;
    return of && typeof of.rtype === 'string' && typeof of.id === 'string'
      ? { rtype: of.rtype, id: of.id }
      : null;
  }, homeOf('home'));
}

/** Server-to-server only: pose/blendshape/drag frames on collab nodes. A
 *  frame is about a node rather than a document in the tree: it is keyed by
 *  its subject scene node's id and routed through that node's index entry
 *  (backend mesh/streams.ts), so it has no parent of its own; one would
 *  collide with the node's entry. */
@model('node_stream', { channels: ['preview'] })
export class NodeStreamModel {
  @field('uuid') id!: string;
}

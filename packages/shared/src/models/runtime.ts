/** Runtime document types: short-lived state the server's graphs and
 *  managers publish (overrides, spawned copies, data fields, statuses, stream
 *  frames). */
import { clockField, field, model } from '@fennsorenn/mesh';
import { RUNTIME, STREAM } from './channels.js';

/** Runtime state hangs off the entity it targets: a node, a layer, or a
 *  spawned copy of one (then `targetKind` is the kind of the copied entity, and
 *  the parent the `spawn` document). */
@model('runtime_override', {
  channels: [RUNTIME],
  parents: ['scene_node', 'compose_layer', 'spawn'],
  ordered: false,
})
export class RuntimeOverrideModel {
  @field('string') id!: string;
  @field('string') targetKind!: string;
  @field('uuid') targetId!: string;
}

/** A spawned copy (@vspark/shared/spawn): written by the server whose graph
 *  spawned it, gone when it ends and on that server's restart. A spawn of
 *  the writer's own content hangs off its source's scene (a scene root node
 *  or a compose scene), so a collab grant on the scene carries it. A spawn of
 *  another home's content (a mounted scene's clip) carries `home` = its
 *  writer and hangs off the writer's home: a writer-tree patch
 *  (dev-notes/plans/mesh-home-tree.md, phase 6). A runtime override on the
 *  copy hangs off the spawn. startedAt / endsAt are on the writer's clock. */
@model('spawn', {
  channels: [RUNTIME],
  parents: ['home', 'scene_node', 'compose_layer'],
  ordered: false,
})
export class SpawnModel {
  @field('string') id!: string;
  @field('string') home!: string;
  @field('string') kind!: string;
  @field('uuid') sceneId!: string;
  @clockField() @field('timestamp') startedAt!: number;
  @clockField() @field('timestamp') endsAt!: number;
}

/** A data field scoped to an entity of the writer's own home hangs off it;
 *  a global one (scope '') hangs off the home of the server that publishes
 *  it (`home`). A field scoped to another home's entity (a mounted scene's
 *  node or layer) carries both the scope and `home` = its writer, and hangs
 *  off the writer's home: a writer-tree patch (mesh-home-tree.md, phase 6). */
@model('data_field', {
  channels: [RUNTIME],
  parents: ['home', 'scene_node', 'compose_layer', 'spawn'],
  ordered: false,
})
export class DataFieldModel {
  @field('string') id!: string;
  @field('string') home!: string;
  @field('string') scopeKind!: string | null;
  @field('string') scope!: string;
}

/** A status about a document hangs off it; a status about the server itself
 *  (no `of`) hangs off that server's home (`home`). */
@model('server_status', {
  channels: [RUNTIME],
  parents: ['home', 'behavior', 'plugin_account'],
  ordered: false,
})
export class ServerStatusModel {
  @field('string') id!: string;
  @field('json') of!: { rtype: string; id: string } | null;
  @field('string') home!: string;
}

/** Server-to-server only: pose, blendshape and IK frames on collab nodes. One
 *  document per node and kind of frame (`nodeStreamId`) under the node, so the
 *  scene's collab grant carries it. Per kind, because only the latest frame of a
 *  document counts, and because frames with the same keys go out in binary. */
@model('node_stream', {
  channels: [STREAM],
  parents: ['scene_node'],
  ordered: false,
  unit: 'document',
})
export class NodeStreamModel {
  @field('string') id!: string;
  @field('uuid') nodeId!: string;
  @field('string') kind!: string;
  @field('json') payload!: Record<string, unknown>;
}

/** The id of a node's stream of one kind of frame. Ids are unique across all
 *  types, so it can't be the node's own. */
export const nodeStreamId = (nodeId: string, kind: string): string =>
  `stream:${nodeId}:${kind}`;

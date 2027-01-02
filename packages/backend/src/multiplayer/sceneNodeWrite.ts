/**
 * Owner-authoritative application of a remote scene_node write (multiplayer
 * Phase 6). A granted remote peer's edit arrives as a `_share_write` envelope;
 * the owner checks it (see {@link ./sharing}) and writes it here to its mesh, which
 * tells every subscriber of the shared object, the originator included.
 *
 * This is a focused full-DTO write, deliberately *not* the partial-update REST
 * path (`routes/scene-nodes.ts`): the wire carries the complete node document,
 * and shared Objects don't need the route's scene-instance validation surface.
 * See dev-notes/plans/multiplayer-phase6.md.
 */
import { type Dto, getMeshCollection, sceneOrNode } from '../mesh/stored.js';

/** The canonical scene_node DTO carried on the wire (mirrors resources rowToNode). */
export interface SceneNodeDto {
  id: string;
  rootSceneNodeId: string;
  projectId: string;
  parentId: string | null;
  boneAttachment: string | null;
  name: string;
  kind: string;
  filePath: string | null;
  components: Record<string, unknown>;
  properties: Record<string, unknown>;
  hidden?: boolean;
}

const nodes = () => getMeshCollection('scene_node')!;

/** Whether the node exists (distinguishes create from update). */
export const sceneNodeExists = (id: string): boolean => !!nodes().get(id);

const contentOf = (dto: SceneNodeDto): Dto => ({
  name: dto.name,
  kind: dto.kind,
  filePath: dto.filePath ?? null,
  components: dto.components ?? {},
  properties: dto.properties ?? {},
  hidden: dto.hidden === true,
});

/** Content only: where a node sits is its owner's business, and never taken from
 *  the wire (the receiver shows the object elsewhere in its own tree). Covers
 *  transform, material/properties, model swap, name, visibility. */
export function applySceneNodeUpdate(dto: SceneNodeDto): void {
  const cur = nodes().get(dto.id);
  if (!cur) return;
  nodes().set(dto.id, '', { ...cur, ...contentOf(dto) }, { undo: false });
}

/** A new node below one of ours. Returns false if that vanished. */
export function applySceneNodeCreate(dto: SceneNodeDto): boolean {
  const parent = sceneOrNode(dto.parentId ?? '');
  if (!getMeshCollection(parent.rtype)?.get(parent.id)) return false;
  nodes().create(
    {
      id: dto.id,
      boneAttachment: dto.boneAttachment ?? null,
      ...contentOf(dto),
    },
    { parent, undo: false }
  );
  return true;
}

/** Remove a node with everything below it. */
export function applySceneNodeRemove(id: string): void {
  nodes().remove(id, { undo: false });
}

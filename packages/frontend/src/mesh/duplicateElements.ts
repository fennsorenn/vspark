/**
 * Duplicate (Ctrl+D / row menu) for scene nodes and compose layers
 * (multi-select step 6, dev-notes/plans/multi-select.md). Each selected
 * element is copied with its subtree and placed beside the original — same
 * parent, same bone, same scene — through the preset round trip the copy
 * already uses (serialize several roots → instantiate). Elements nested
 * inside another selected element go with it; a composite's part is left out
 * (it would land inside the composite as a stray child); scenes themselves
 * have their own Duplicate.
 */
import type { CompositeRootRtype } from '@vspark/shared/composites';
import { api } from '../api/client';
import { useProjectStore } from '../store/projectStore';
import { useSelectionStore } from '../store/selectionStore';
import { topmostIds } from '../store/listSelection';
import { pushToast } from '../store/toastStore';
import i18n from '../i18n';
import { collectionOf } from './docs';
import { owningCompositeId } from './composites';

type ElementDoc = {
  id: string;
  kind?: string;
  parentId?: string | null;
  boneAttachment?: string | null;
  rootSceneNodeId?: string | null;
  rootComposeSceneId?: string | null;
};

export interface DuplicateGroup {
  /** Roots that share a place, in the order given. */
  ids: string[];
  parentId: string | null;
  /** Scene nodes: the bone the roots hang on. */
  bone: string | null;
  /** The scene (scene nodes) or compose scene (layers) they live in. */
  sceneId: string | null;
}

/** What a duplicate of `ids` covers, grouped by where the copies go. Ids
 *  that don't exist, scenes, and ids inside another selected id drop out;
 *  `isPart` ids are counted in `skippedParts`. */
export function duplicateGroups(
  rtype: CompositeRootRtype,
  ids: readonly string[],
  docs: readonly ElementDoc[],
  isPart: (id: string) => boolean
): { groups: DuplicateGroup[]; skippedParts: number } {
  const byId = new Map(docs.map((d) => [d.id, d]));
  const isScene = (d: ElementDoc) =>
    d.kind === (rtype === 'scene_node' ? 'scene' : 'compose_scene');
  const known = ids.filter((id) => {
    const d = byId.get(id);
    return d && !isScene(d);
  });
  const top = topmostIds(known, (id) => byId.get(id)?.parentId ?? null);
  const parts = top.filter(isPart);
  const groups = new Map<string, DuplicateGroup>();
  for (const id of top) {
    if (parts.includes(id)) continue;
    const d = byId.get(id)!;
    const parentId = d.parentId ?? null;
    const bone = rtype === 'scene_node' ? (d.boneAttachment ?? null) : null;
    const sceneId =
      (rtype === 'scene_node' ? d.rootSceneNodeId : d.rootComposeSceneId) ??
      null;
    const key = `${sceneId}|${parentId}|${bone}`;
    const g = groups.get(key);
    if (g) g.ids.push(id);
    else groups.set(key, { ids: [id], parentId, bone, sceneId });
  }
  return { groups: [...groups.values()], skippedParts: parts.length };
}

/** Duplicate `ids` (one kind) and select the copies. Returns their ids. */
export async function duplicateElements(
  rtype: CompositeRootRtype,
  ids: readonly string[]
): Promise<string[]> {
  const { projectId, activeSceneId } = useProjectStore.getState();
  if (!projectId || !activeSceneId || ids.length === 0) return [];
  const { groups, skippedParts } = duplicateGroups(
    rtype,
    ids,
    collectionOf<ElementDoc>(rtype).all() as ElementDoc[],
    (id) => owningCompositeId(rtype, id) != null
  );
  if (skippedParts)
    pushToast(
      'info',
      i18n.t('partDuplicateSkipped', {
        ns: 'composites',
        count: skippedParts,
      }) as string
    );
  const created: string[] = [];
  try {
    for (const g of groups) {
      const preset = await api.serializePreset(
        rtype,
        g.ids.length > 1 ? g.ids : g.ids[0]!,
        true
      );
      const res =
        rtype === 'scene_node'
          ? await api.instantiatePreset(
              preset as never,
              projectId,
              g.sceneId ?? activeSceneId,
              null,
              g.parentId,
              g.bone
            )
          : await api.instantiatePreset(
              preset as never,
              projectId,
              activeSceneId, // required by the route, unused for layer roots
              g.sceneId,
              g.parentId
            );
      created.push(...(res.rootIds ?? [res.rootId]));
    }
  } catch (e) {
    pushToast(
      'error',
      e instanceof Error
        ? e.message
        : (i18n.t('selection.duplicateFailed', { ns: 'common' }) as string)
    );
  }
  if (created.length) useSelectionStore.getState().setSelection(rtype, created);
  return created;
}

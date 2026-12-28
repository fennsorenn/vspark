/**
 * Stack order of a compose layer among its siblings: the Properties Stack
 * order buttons, the layer menu's Bring to front / Send to back and their
 * keys (Ctrl+] / Ctrl+[) all re-key through here.
 *
 * Paint order is ascending `orderKey`, so index 0 is the back and the last
 * index the front. A move writes one key, not a renumbering of the group.
 */
import { compareByOrder, keyBetween } from '@fennsorenn/mesh';
import type { ComposeLayerRecord } from '../../store/editorStore';
import { composeLayersNow } from '../../mesh/compose';
import { commitLayerPatch } from '../../mesh/layerWrites';

/** The layer's siblings (itself included) in paint order, back first. */
export function siblingsInPaintOrder(
  layer: ComposeLayerRecord,
  all: readonly ComposeLayerRecord[] = composeLayersNow()
): ComposeLayerRecord[] {
  return all
    .filter(
      (l) =>
        l.rootComposeSceneId === layer.rootComposeSceneId &&
        (l.parentId ?? null) === (layer.parentId ?? null)
    )
    .sort(compareByOrder);
}

/** The order key that puts the layer at `target` in the back→front sequence
 *  of `siblings` (which includes it). */
export function orderKeyAt(
  siblings: readonly ComposeLayerRecord[],
  layerId: string,
  target: number
): string {
  const rest = siblings.filter((l) => l.id !== layerId);
  const clamped = Math.max(0, Math.min(target, rest.length));
  return keyBetween(
    rest[clamped - 1]?.orderKey ?? null,
    rest[clamped]?.orderKey ?? null
  );
}

/** Where the layer sits among its siblings: whether it is already at the
 *  front or the back (an only child is both). */
export function stackPlace(
  layer: ComposeLayerRecord,
  all?: readonly ComposeLayerRecord[]
): { atFront: boolean; atBack: boolean } {
  const sibs = siblingsInPaintOrder(layer, all);
  const idx = sibs.findIndex((l) => l.id === layer.id);
  return { atBack: idx <= 0, atFront: idx < 0 || idx >= sibs.length - 1 };
}

/** Move the layer to the front or the back of its level. False when it is
 *  there already (or gone). */
export function restackLayer(layerId: string, to: 'front' | 'back'): boolean {
  const all = composeLayersNow();
  const layer = all.find((l) => l.id === layerId);
  if (!layer) return false;
  const sibs = siblingsInPaintOrder(layer, all);
  const idx = sibs.findIndex((l) => l.id === layerId);
  if (to === 'front' ? idx >= sibs.length - 1 : idx <= 0) return false;
  commitLayerPatch(layerId, {
    orderKey: orderKeyAt(sibs, layerId, to === 'front' ? sibs.length - 1 : 0),
  });
  return true;
}

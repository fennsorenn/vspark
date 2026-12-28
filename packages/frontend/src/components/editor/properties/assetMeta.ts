import type { AssetFile } from '../../../api/client';

/** Asset metadata (bones / materials / morph targets / expressions) for a
 *  node's model file, matched by stored path. Null when the node has no model
 *  or the asset predates metadata extraction. */
export function assetMetaForNode(
  filePath: string | null | undefined,
  assets: AssetFile[]
): AssetFile['metadata'] {
  if (!filePath) return null;
  return assets.find((a) => a.url === filePath)?.metadata ?? null;
}

/** Prefer the live VRM list (exact for the loaded instance); fall back to the
 *  upload-time metadata list so name pickers populate even before / without the
 *  viewport loading the model (avatar in a non-active scene, just after a swap). */
export function liveOrMetaList(
  live: string[] | undefined,
  meta: AssetFile['metadata'],
  key: 'bones' | 'materials' | 'morphTargets' | 'expressions'
): string[] {
  if (live && live.length) return live;
  return meta?.[key] ?? [];
}

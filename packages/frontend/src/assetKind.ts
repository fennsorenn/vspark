import type { AssetKind } from './api/client';

/** What kind of file an asset is, from its name (`.model3.json` is a
 *  Live2D manifest; anything unknown counts as a model). */
export function guessAssetKind(name: string): AssetKind {
  // Live2D manifests carry a compound extension; match before the simple-ext logic.
  if (name.toLowerCase().endsWith('.model3.json')) return 'live2d';
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (['fbx', 'bvh'].includes(ext)) return 'animation';
  if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'svg'].includes(ext))
    return 'image';
  if (['mp4', 'webm', 'mov', 'm4v', 'ogv'].includes(ext)) return 'video';
  if (['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'].includes(ext)) return 'audio';
  return 'model';
}

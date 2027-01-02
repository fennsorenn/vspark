/**
 * Camera effects, read from the replica (writes: ./effectWrites).
 */
import { useMeshAll, useMeshChildren } from '@fennsorenn/mesh-react';
import { useCollection } from './useCollection';
import type { CameraEffectRecord } from '../api/client';

/** The camera effects on a node, live from the replica. */
export function useCameraEffects(
  nodeId: string | null | undefined
): CameraEffectRecord[] {
  const col = useCollection<CameraEffectRecord>('camera_effect');
  return useMeshChildren(col, nodeId ?? '');
}

/** Every camera effect in the project (several selected across cameras). */
export function useAllCameraEffects(): CameraEffectRecord[] {
  return useMeshAll(useCollection<CameraEffectRecord>('camera_effect'));
}

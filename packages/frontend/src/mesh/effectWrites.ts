/**
 * Camera-effect writes, straight on the mesh (see ./docs).
 *
 * The tab authors them so they land on its undo stack: adding a bloom effect,
 * or toggling one off, is undoable. The REST endpoints stay for outside
 * services (principle 5); they are not how this tab writes.
 */
import { createDoc, patchDoc, previewField, removeDoc, setField } from './docs';
import type { CameraEffectRecord } from '../api/client';

import { randomUUID } from '@fennsorenn/mesh';
const RTYPE = 'camera_effect';

export const commitEffectPath = (
  id: string,
  path: string,
  value: unknown
): void => void setField(RTYPE, id, path, value);

/** In-flight value of one field (a colour being dragged): shown to everyone,
 *  not committed; the commit clears it. */
export const previewEffectPath = (
  id: string,
  path: string,
  value: unknown
): void => previewField(RTYPE, id, path, value);

export const commitEffectPatch = (
  id: string,
  patch: Partial<CameraEffectRecord>
): void => void patchDoc(RTYPE, id, patch);

export const commitEffectDelete = (id: string): Promise<boolean> =>
  removeDoc(RTYPE, id);

/** Attach an effect to a node. */
export function commitEffectCreate(
  nodeId: string,
  spec: {
    id?: string;
    kind: string;
    enabled?: boolean;
    config?: Record<string, unknown>;
  }
): Promise<CameraEffectRecord> {
  return createDoc<CameraEffectRecord>(
    RTYPE,
    {
      id: spec.id ?? randomUUID(),
      kind: spec.kind,
      enabled: spec.enabled !== false,
      config: spec.config ?? {},
    },
    { rtype: 'scene_node', id: nodeId }
  );
}

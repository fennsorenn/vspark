/**
 * Behavior writes, straight on the mesh (see ./docs).
 *
 * Attaching, reconfiguring or detaching a behavior instantiates or tears down
 * its signal graph. That side effect lives in the backend's persistence tap
 * (behaviors/refresh.ts), so it runs whoever wrote the document. The tab
 * authors the writes so they land on its undo stack; the REST endpoints stay
 * for outside services.
 */
import {
  createDoc,
  elementRef,
  previewField,
  removeDoc,
  setField,
} from './docs';
import { createSwitchable, patchSwitchable } from './activation';
import type { Behavior } from '../store/editorTypes';

import { randomUUID } from '@fennsorenn/mesh';
const RTYPE = 'behavior';

export const commitBehaviorPath = (
  id: string,
  path: string,
  value: unknown
): void => void setField(RTYPE, id, path, value);

/** A field the editor fills in by itself (a stored default), not a user edit:
 *  replicated and saved, but kept off the undo stack.
 *
 *  Mesh undo is guarded on the whole document, so a write like this makes the
 *  user's earlier undo entries on the same behavior refuse to apply. Use it
 *  only where that cannot hit a fresh entry (see the receivers' mapper
 *  defaults in PropertiesPanel). */
export const fillBehaviorPath = (
  id: string,
  path: string,
  value: unknown
): void => void setField(RTYPE, id, path, value, { undo: false });

/** An in-flight value (a drag), on the preview channel: shown, not saved. */
export const previewBehaviorPath = (
  id: string,
  path: string,
  value: unknown
): void => previewField(RTYPE, id, path, value);

export const commitBehaviorPatch = (
  id: string,
  patch: Partial<Behavior>
): void => patchSwitchable(RTYPE, id, patch);

export const commitBehaviorDelete = (id: string): Promise<boolean> =>
  removeDoc(RTYPE, id);

/** Attach a behavior to a node. */
export function commitBehaviorCreate(
  nodeId: string,
  spec: {
    id?: string;
    kind: string;
    enabled?: boolean;
    config?: Record<string, unknown>;
  }
): Promise<Behavior> {
  return createSwitchable(
    nodeId,
    {
      id: spec.id ?? randomUUID(),
      kind: spec.kind,
      enabled: spec.enabled !== false,
      config: spec.config ?? {},
    },
    (doc) => createDoc<Behavior>(RTYPE, doc, elementRef('scene_node', nodeId))
  );
}

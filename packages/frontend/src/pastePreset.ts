/**
 * Instantiate a preset payload where the editor's selection points: a
 * compose-layer preset into the active compose scene (under the selected
 * layer when that layer lives there), any other preset into the active 3D
 * scene under the selected node. Shared by Ctrl+V (`pages/Editor.tsx`) and
 * the preset library's paste / import / instantiate actions.
 */
import { instantiatePreset } from './api/client';
import { useProjectStore } from './store/projectStore';
import { useSelectionStore } from './store/selectionStore';
import { useComposeViewStore } from './store/composeViewStore';
import { composeLayersNow } from './mesh/compose';
import { PRESET_FORMATS } from './clipboard';
import { sceneRootOf } from './mesh/docs';

/** Returns null when the payload is not a preset or there is no scene to put
 *  it in. The instantiated entities arrive through the mesh. */
export async function instantiatePresetAtSelection(
  rawPayload: unknown
): Promise<{ missingAssets: string[] } | null> {
  const { projectId, activeSceneId } = useProjectStore.getState();
  const { selectedNodeId, selectedComposeLayerId } =
    useSelectionStore.getState();
  const { activeComposeSceneId } = useComposeViewStore.getState();
  if (!projectId) return null;
  const payload = rawPayload as { format?: string; rootKind?: string } | null;
  if (!payload || !PRESET_FORMATS.includes(payload.format ?? '')) return null;
  if (payload.rootKind === 'compose_layer') {
    if (!activeComposeSceneId) return null;
    // Only nest under the selected layer if it actually lives in the active
    // compose scene; otherwise the new layer would get a parent from another
    // scene and never render (orphaned in the tree). Fall back to a root layer.
    const selected = selectedComposeLayerId
      ? composeLayersNow().find((l) => l.id === selectedComposeLayerId)
      : null;
    const parentId =
      selected &&
      sceneRootOf('compose_layer', selected.id) === activeComposeSceneId
        ? selectedComposeLayerId
        : null;
    return instantiatePreset(
      payload,
      projectId,
      // No 3D scene root for compose presets.
      '',
      activeComposeSceneId,
      parentId
    );
  }
  if (!activeSceneId) return null;
  return instantiatePreset(
    payload,
    projectId,
    activeSceneId,
    null,
    selectedNodeId
  );
}

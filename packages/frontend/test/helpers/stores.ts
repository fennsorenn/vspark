/**
 * The editor's zustand stores, for tests that seed or reset editor state by
 * field name: each key goes to the store that holds it.
 */
import type { StoreApi } from 'zustand';
import { useEditorStore } from '../../src/store/editorStore';
import { useSelectionStore } from '../../src/store/selectionStore';
import { useLogicViewStore } from '../../src/store/logicViewStore';
import { useLayoutStore } from '../../src/store/layoutStore';
import { useLookEditStore } from '../../src/store/lookEditStore';
import { useActionsViewStore } from '../../src/store/actionsViewStore';
import { useWindowsStore } from '../../src/store/windowsStore';
import { useMediaStore } from '../../src/store/mediaStore';
import { useComposeViewStore } from '../../src/store/composeViewStore';
import { useViewportStore } from '../../src/store/viewportStore';
import { useRigStore } from '../../src/store/rigStore';
import { useOverridesStore } from '../../src/store/overridesStore';
import { useLiveViewStore } from '../../src/store/liveViewStore';
import { useProjectedNodesStore } from '../../src/store/projectedNodesStore';
import { useCatalogStore } from '../../src/store/catalogStore';
import { useClipboardStore } from '../../src/store/clipboardStore';
import { useUpdateStore } from '../../src/store/updateStore';

const STORES: StoreApi<object>[] = [
  useSelectionStore,
  useLogicViewStore,
  useLayoutStore,
  useLookEditStore,
  useActionsViewStore,
  useWindowsStore,
  useMediaStore,
  useComposeViewStore,
  useViewportStore,
  useRigStore,
  useOverridesStore,
  useLiveViewStore,
  useProjectedNodesStore,
  useCatalogStore,
  useClipboardStore,
  useUpdateStore,
];

/** Merge `state` into the editor stores, each key into the store that has
 *  it; a key no store has goes to useEditorStore. */
export function setEditorState(state: Record<string, unknown>): void {
  const rest: Record<string, unknown> = {};
  const parts = new Map<StoreApi<object>, Record<string, unknown>>();
  for (const [k, v] of Object.entries(state)) {
    const store = STORES.find((s) => k in s.getState());
    if (!store) {
      rest[k] = v;
      continue;
    }
    const part = parts.get(store) ?? {};
    part[k] = v;
    parts.set(store, part);
  }
  for (const [store, part] of parts) store.setState(part);
  useEditorStore.setState(rest as never);
}

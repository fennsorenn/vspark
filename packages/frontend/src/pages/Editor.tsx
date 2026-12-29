import { isDeleteKey } from '../lib/keys';
import { useEffect, useCallback, useRef } from 'react';
import { elementRoots } from '../store/listSelection';
import { duplicateElements } from '../mesh/duplicateElements';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api, serializePreset } from '../api/client';
import {
  clipboardPreset,
  copyToClipboard,
  hasOwnClipboardKeys,
  pasteLatestFromClipboard,
  presetClipboardItem,
} from '../clipboard';
import { instantiatePresetAtSelection } from '../pastePreset';
import { useProjectStore } from '../store/projectStore';
import { useSelectionStore } from '../store/selectionStore';
import { useLogicViewStore } from '../store/logicViewStore';
import { useLayoutStore } from '../store/layoutStore';
import { useLookEditStore } from '../store/lookEditStore';
import { useMediaStore } from '../store/mediaStore';
import { useComposeViewStore } from '../store/composeViewStore';
import { useCatalogStore } from '../store/catalogStore';
import { useClipboardStore } from '../store/clipboardStore';
import { useSoundCues } from '../mesh/soundCues';
import { setLive2dConsent } from '../lib/puppet2d/live2d/coreLoader';
import { useWsSync } from '../hooks/useWsSync';
import {
  deleteKeyDeletesElement,
  behaviorPanelHidesNode,
  useDeleteElement,
} from '../hooks/useDeleteElement';
import { useTrackClipEvaluator } from '../hooks/useTrackClipEvaluator';
import { useSharedSubscriptions } from '../hooks/useSharedSubscriptions';
import { useClientMesh } from '../hooks/useClientMesh';
import {
  initMeshPeer,
  meshUndo,
  meshRedo,
  setPairingPrompt,
} from '../mesh/peer';
import { usePrompt } from '../components/DialogProvider';
import { startMeshProjection } from '../sync/meshProjection';
import { TopBar } from '../components/editor/TopBar';
import { useProjectDoc, useProjectsLoaded } from '../mesh/projects';
import { NotFound } from '../components/NotFound';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { renameKey, startRename } from '../store/renameStore';
import { InactiveProjectBanner } from '../components/editor/InactiveProjectBanner';
import { GettingStartedCard } from '../components/editor/GettingStartedCard';
import { SceneGraph } from '../components/editor/SceneGraph';
import { Viewport } from '../components/editor/Viewport';
import { PropertiesPanel } from '../components/editor/PropertiesPanel';
import { LookEditorPanel } from '../components/looks/LookEditorPanel';
import { AssetManager } from '../components/editor/AssetManager';
import { SignalGraphCanvas } from '../components/editor/signal/SignalGraphCanvas';
import { ActionEditor } from '../components/editor/actions/ActionEditor';
import { NodePalette } from '../components/editor/signal/NodePalette';
import { ActionKindDrawer } from '../components/editor/actions/ActionKindDrawer';
import { ComposeView } from '../components/editor/ComposeView';
import { startLayerRename } from '../components/editor/composeLayerMenu';
import { startNodeRename } from '../components/editor/nodeRename';
import { HelpWindow } from '../help/HelpWindow';
import { AssistantWindow } from '../components/editor/AssistantWindow';
import { AttachOverlay } from '../components/editor/AttachOverlay';
import {
  handleSceneNodeDrop,
  handleSceneFileDrop,
  isFileDrag,
  hasCreatePayload,
} from '../components/editor/dnd';
import { useComposeScenes } from '../mesh/compose';
import { useScenes } from '../mesh/nodes';
import { useLogicOwnerKind } from '../mesh/logicReads';

export function Editor() {
  useWsSync();
  useTrackClipEvaluator();
  useSharedSubscriptions();
  useClientMesh();
  // Feed shared-object projections (placed remote objects, Phase 6) from the
  // replica. The documents themselves are read straight from it.
  useEffect(() => {
    void initMeshPeer().catch(console.warn);
    startMeshProjection();
  }, []);
  // A browser on another machine joins with vspark's pairing code.
  const prompt = usePrompt();
  const { t: tConn } = useTranslation('connections');
  useEffect(() => {
    setPairingPrompt(() =>
      prompt({
        title: tConn('pairing.title'),
        message: tConn('pairing.message'),
        placeholder: '000000',
        confirmLabel: tConn('pairing.confirm'),
      })
    );
  }, [prompt, tConn]);
  const { t } = useTranslation('editor');
  const { deleteSelected } = useDeleteElement();
  const { projectId } = useParams<{ projectId: string }>();
  // One-shot sounds (Play sound): audible in the editor only with audio preview
  // on, like video and audio entities.
  const audioPreview = useMediaStore((s) => s.editorAudioPreviewEnabled);
  useSoundCues(projectId, audioPreview);
  const { setProject, setActiveScene } = useProjectStore();
  const { activeLogicId, activeLogicWritable } = useLogicViewStore();
  const { leftTab } = useLayoutStore();
  const { lookEditing } = useLookEditStore();
  const { selectComposeScene } = useComposeViewStore();
  const { setBehaviorKinds, setOverliveAccounts, setPresets } =
    useCatalogStore();
  // The node catalog lives in the store: the node inspector in Properties
  // needs it too.
  const kindMeta = useCatalogStore((s) => s.signalKindMeta);
  // The palette leaves out the nodes the open graph's owner can't hold.
  const activeLogicOwner = useLogicOwnerKind(activeLogicId);
  const setKindMeta = useCatalogStore((s) => s.setSignalKindMeta);

  // Scenes and compose scenes come from the replica: once there are some,
  // keep one of each open. An open one that disappears (deleted) gives way to
  // the first; one that isn't there YET (just mounted, its documents still on
  // the way) is left alone.
  const scenes = useScenes();
  const activeSceneId = useProjectStore((s) => s.activeSceneId);
  const seenScenes = useRef(new Set<string>());
  useEffect(() => {
    for (const sc of scenes) seenScenes.current.add(sc.id);
    if (scenes.length === 0) return;
    if (scenes.some((sc) => sc.id === activeSceneId)) return;
    if (activeSceneId === null || seenScenes.current.has(activeSceneId))
      setActiveScene(scenes[0].id);
  }, [scenes, activeSceneId, setActiveScene]);
  const composeScenes = useComposeScenes();
  const activeComposeSceneId = useComposeViewStore(
    (s) => s.activeComposeSceneId
  );
  const seenComposeScenes = useRef(new Set<string>());
  useEffect(() => {
    for (const c of composeScenes) seenComposeScenes.current.add(c.id);
    if (composeScenes.length === 0) return;
    if (composeScenes.some((c) => c.id === activeComposeSceneId)) return;
    if (
      activeComposeSceneId === null ||
      seenComposeScenes.current.has(activeComposeSceneId)
    )
      selectComposeScene(composeScenes[0].id);
  }, [composeScenes, activeComposeSceneId, selectComposeScene]);

  useEffect(() => {
    api
      .getSignalNodeKinds()
      .then(setKindMeta)
      .catch(() => {});
    api
      .getBehaviorKinds()
      .then(setBehaviorKinds)
      .catch(() => {});
  }, [setBehaviorKinds, setKindMeta]);

  // Load presets when project changes
  useEffect(() => {
    if (!projectId) return;
    api
      .getPresets(projectId)
      .then(setPresets)
      .catch(() => {});
  }, [projectId, setPresets]);

  // Del / Backspace to remove the selected element; Ctrl+C / Ctrl+V for element copy/paste.
  const handleKeyDown = useCallback(
    async (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable
      )
        return;
      const state = useProjectStore.getState();
      const stateClipboard = useClipboardStore.getState();
      const stateLayout = useLayoutStore.getState();
      const stateLogicView = useLogicViewStore.getState();
      const stateSel = useSelectionStore.getState();
      if (!state.projectId || !state.activeSceneId) return;
      const panelState = {
        leftTab: stateLayout.leftTab,
        selectedBehaviorId: stateSel.selectedBehaviorId,
        selectedNodeId: stateSel.selectedNodeId,
        selections: stateSel.selections,
      };

      // Undo / redo (mesh-native, tab peer). Ctrl/Cmd+Z undoes; Ctrl+Shift+Z
      // and Ctrl+Y redo. Shift uppercases e.key, so compare case-insensitively.
      if (e.ctrlKey || e.metaKey) {
        const k = e.key.toLowerCase();
        if (k === 'z' && !e.shiftKey) {
          e.preventDefault();
          meshUndo();
          return;
        }
        if ((k === 'z' && e.shiftKey) || k === 'y') {
          e.preventDefault();
          meshRedo();
          return;
        }
      }

      // F2 renames, in its row, the open logic graph (Logic tab), the
      // selected scene or node (Stage tab) or the selected layer (Compose
      // tab).
      if (
        e.key === 'F2' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey
      ) {
        if (stateLayout.leftTab === 'graphs' && stateLogicView.activeLogicId) {
          e.preventDefault();
          startRename(renameKey.logic(stateLogicView.activeLogicId));
        } else if (stateLayout.leftTab === 'scene' && stateSel.sceneSelected) {
          e.preventDefault();
          startRename(renameKey.scene(state.activeSceneId));
        } else if (
          stateLayout.leftTab === 'scene' &&
          stateSel.selectedNodeId &&
          (stateSel.selections.scene_node?.ids.length ?? 0) <= 1
        ) {
          // The selected node, in its stage tree row.
          e.preventDefault();
          startNodeRename(stateSel.selectedNodeId);
        } else if (
          stateLayout.leftTab === 'compose' &&
          stateSel.selectedComposeLayerId &&
          (stateSel.selections.compose_layer?.ids.length ?? 0) <= 1
        ) {
          // The selected layer, in its compose tree row (COMP-10).
          e.preventDefault();
          startLayerRename(stateSel.selectedComposeLayerId);
        }
        return;
      }

      // Delete or Backspace removes the selected element (no modifier).
      if (isDeleteKey(e) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (!deleteKeyDeletesElement(stateLayout.leftTab, target)) return;
        if (behaviorPanelHidesNode(panelState)) return;
        if (!stateSel.selectedComposeLayerId && !stateSel.selectedNodeId)
          return;
        e.preventDefault();
        await deleteSelected();
        return;
      }

      if (!e.ctrlKey && !e.metaKey) return;

      // A behavior's panel replaces the node's: copy, duplicate and paste
      // would act on a node no longer shown.
      if (
        ['c', 'd', 'v'].includes(e.key.toLowerCase()) &&
        behaviorPanelHidesNode(panelState)
      )
        return;

      // The signal-graph canvas copies / pastes its own nodes; an element copy
      // here would overwrite them on the clipboard.
      const ownKeys = hasOwnClipboardKeys(target);

      if (e.key === 'c' && !ownKeys) {
        // Don't hijack a real text selection — let the browser copy the text.
        // Only copy the selected element when nothing is text-selected.
        const sel = window.getSelection();
        if (sel && sel.toString().length > 0) return;
        // Several selected elements of one kind copy as one preset with a
        // top-level entry each (multi-select step 5).
        const roots = elementRoots(stateSel);
        if (!roots) return;
        e.preventDefault();
        try {
          const payload = await serializePreset(
            roots.rootKind,
            roots.ids.length > 1 ? roots.ids : roots.ids[0]!,
            false
          );
          await copyToClipboard(
            presetClipboardItem(payload),
            stateClipboard.setClipboard
          );
        } catch {
          /* ignore */
        }
      }

      // Ctrl+D duplicates the selected nodes or layers beside the
      // originals (multi-select step 6).
      if (e.key.toLowerCase() === 'd' && !e.shiftKey && !e.altKey) {
        const roots = elementRoots(stateSel);
        if (!roots) return;
        e.preventDefault();
        await duplicateElements(roots.rootKind, roots.ids);
        return;
      }

      if (e.key === 'v' && !ownKeys) {
        e.preventDefault();
        try {
          // Any copied node / layer preset: the tree menus' Copy, Ctrl+C,
          // the preset library, or a bare preset JSON from outside.
          const preset = clipboardPreset(
            await pasteLatestFromClipboard(stateClipboard.clipboardPayload)
          );
          if (preset) await instantiatePresetAtSelection(preset);
        } catch {
          /* paste failed */
        }
      }
    },
    [deleteSelected]
  );

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  // Mirror the persisted Live2D license acceptance into the runtime consent gate
  // so Live2D nodes can fetch the Cubism Core even before their Properties panel
  // is opened.
  useEffect(() => {
    api
      .getConfig()
      .then((c) => {
        if (c.live2dLicenseAccepted) setLive2dConsent(true);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!projectId) return;

    api
      .getOverliveAccounts(projectId)
      .then(setOverliveAccounts)
      .catch(() => {});
  }, [projectId, setProject, setActiveScene, setOverliveAccounts]);

  // The project's name, live from its document (renames follow).
  const projectDoc = useProjectDoc(projectId);
  useDocumentTitle(projectDoc?.name, t('common:titles.editor'));
  useEffect(() => {
    if (projectDoc) setProject(projectDoc.id, projectDoc.name);
  }, [projectDoc?.id, projectDoc?.name, setProject]); // eslint-disable-line react-hooks/exhaustive-deps

  // A stale bookmark, or a project deleted in another tab.
  const projectsLoaded = useProjectsLoaded();
  if (projectsLoaded && !projectDoc) return <NotFound what="project" />;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100vh',
        background: '#0f0f0f',
      }}
    >
      <TopBar />
      {projectId && <InactiveProjectBanner projectId={projectId} />}
      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
        <SceneGraph />
        {/* The main view is bound to the active left-dock tab: Scene → 3D
            viewport, Graphs → signal graph canvas, Compose → compose view.
            The Viewport always stays mounted (keeps the 3D scene + WebGL
            context alive) and is merely hidden when another tab is active. */}
        <div
          style={{ flex: 1, position: 'relative', overflow: 'hidden' }}
          onDragOver={(e) => {
            // Accept drag-create drops from the bottom dock, and OS image-file
            // drops (uploaded as billboards), only while the 3D viewport is the
            // visible tab.
            if (leftTab !== 'scene') return;
            if (hasCreatePayload(e) || isFileDrag(e)) {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
            }
          }}
          onDrop={(e) => {
            if (leftTab !== 'scene') return;
            const sceneId = useProjectStore.getState().activeSceneId;
            if (isFileDrag(e)) {
              void handleSceneFileDrop(e, sceneId);
              return;
            }
            void handleSceneNodeDrop(e, sceneId, null);
          }}
        >
          <div
            style={{
              position: 'absolute',
              inset: 0,
              visibility: leftTab === 'scene' ? 'visible' : 'hidden',
            }}
          >
            <Viewport />
          </div>
          {leftTab === 'scene' && projectId && (
            <GettingStartedCard projectId={projectId} />
          )}
          {leftTab === 'graphs' &&
            (activeLogicId ? (
              <div style={{ position: 'absolute', inset: 0 }}>
                <SignalGraphCanvas
                  graphId={activeLogicId}
                  kindMeta={kindMeta}
                />
              </div>
            ) : (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#555',
                  fontSize: 13,
                  background: '#0a0a0a',
                }}
              >
                {t('logic.emptyCanvas')}
              </div>
            ))}
          {leftTab === 'compose' && <ComposeView />}
          {leftTab === 'actions' && <ActionEditor />}
        </div>
        {lookEditing ? <LookEditorPanel /> : <PropertiesPanel />}
      </div>
      {leftTab === 'graphs' ? (
        <NodePalette
          kindMeta={kindMeta}
          graphReadonly={!activeLogicWritable}
          ownerKind={activeLogicOwner}
        />
      ) : leftTab === 'actions' ? (
        <ActionKindDrawer />
      ) : (
        <AssetManager />
      )}
      <HelpWindow />
      <AssistantWindow />
      <AttachOverlay />
    </div>
  );
}

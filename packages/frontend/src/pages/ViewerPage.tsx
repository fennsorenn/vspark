import { useAudioOutput } from '../audio/output';
import { useOffAirFrameCap } from '../video/offAir';
import { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { useProjectStore } from '../store/projectStore';
import { useMediaStore } from '../store/mediaStore';
import { useComposeViewStore } from '../store/composeViewStore';
import { useSoundCues } from '../mesh/soundCues';
import { useWsSync } from '../hooks/useWsSync';
import { useTrackClipEvaluator } from '../hooks/useTrackClipEvaluator';
import { useSharedSubscriptions } from '../hooks/useSharedSubscriptions';
import { useConnectionsSeed } from '../hooks/useConnectionsSeed';
import { startMeshProjection } from '../sync/meshProjection';
import { CameraCanvas } from '../components/editor/CameraCanvas';
import {
  ComposeLayerStack,
  ComposeStageSizeContext,
} from '../components/editor/ComposeLayerStack';
import {
  ComposeStage,
  composeSceneResolution,
} from '../components/editor/ComposeView';
import { FrameBudgetContext } from '../components/frameBudget';
import { useComposeLayers, useComposeScenes } from '../mesh/compose';
import {
  sceneIdsForContentRoot,
  useSceneNode,
  useSceneNodes,
  useScenes,
} from '../mesh/nodes';
import { useProjectDoc, useProjectsLoaded } from '../mesh/projects';
import { NotFound } from '../components/NotFound';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useTranslation } from 'react-i18next';
import { useAssets } from '../mesh/assets';
import { inScene, rootsIn } from '../mesh/tree';

/** The output page (OBS window / browser source): rendering may take more of
 *  the main thread here than in the editor — there is no editor UI to keep
 *  responsive — but never all of it, so mesh messages still get through. */
const OUTPUT_FRAME_SHARE = 0.9;

export function ViewerPage() {
  return (
    <FrameBudgetContext.Provider value={OUTPUT_FRAME_SHARE}>
      <ViewerContent />
    </FrameBudgetContext.Provider>
  );
}

function ViewerContent() {
  useWsSync();
  useTrackClipEvaluator();
  // Placed shared objects (remote_object): subscribe to their owners and
  // project the shared subtree from the replica, as the editor does. This
  // page writes no documents; subscribing only asks our server to receive
  // the owner's object.
  useConnectionsSeed();
  useSharedSubscriptions();
  useEffect(() => {
    startMeshProjection();
  }, []);
  // Live behavior/effect updates ride the tab's mesh replica now (§11) —
  // the viewer needs its own peer just like the editor.
  const { projectId, nodeId, composeSceneId } = useParams<{
    projectId: string;
    nodeId?: string;
    composeSceneId?: string;
  }>();
  const { setProject, setActiveScene } = useProjectStore();
  const { selectComposeScene } = useComposeViewStore();
  const assets = useAssets();
  // Slowed while OBS doesn't show it, if the project asks (Settings → Video).
  useOffAirFrameCap(projectId);
  // Project audio output: say what this page is, and play what the
  // project's audio route gives it (audio/output.ts).
  useAudioOutput(
    projectId,
    composeSceneId ? 'compose' : 'camera',
    composeSceneId ?? nodeId ?? null
  );
  // One-shot sounds (Play sound): only on the page the route plays them on.
  const cuesAudible = useMediaStore((s) => s.outputAudio.cues);
  useSoundCues(projectId, cuesAudible);
  const nodes = useSceneNodes();
  // The camera with its live transform, so the output follows a camera drag.
  const liveCamNode = useSceneNode(nodeId);
  const scenes = useScenes();
  const composeLayers = useComposeLayers();
  const composeScenes = useComposeScenes();

  useEffect(() => {
    // OBS browser sources composite over a transparent page, so we must keep
    // the document transparent there. A normal browser has nothing behind the
    // page, so we paint it black for a solid backdrop. Detect OBS via the
    // `window.obsstudio` global it injects (more reliable than the UA, which
    // can be overridden in the browser-source settings); fall back to the UA.
    const inOBS =
      typeof (window as unknown as { obsstudio?: unknown }).obsstudio !==
        'undefined' || /\bOBS\b/.test(navigator.userAgent);
    // `?output=window` is the backend's off-screen output window, captured by
    // OBS Window Capture — it composites over the desktop, so stay transparent.
    const outputWindow =
      new URLSearchParams(window.location.search).get('output') === 'window';
    const bg = inOBS || outputWindow ? 'transparent' : '#000000';
    document.documentElement.style.background = bg;
    document.body.style.background = bg;
    return () => {
      document.documentElement.style.background = '';
      document.body.style.background = '';
    };
  }, []);

  // The project's name, live from its document.
  const projectDoc = useProjectDoc(projectId);
  const { t } = useTranslation('common');
  useDocumentTitle(
    composeSceneId
      ? composeScenes.find((l) => l.id === composeSceneId)?.name
      : liveCamNode?.name,
    t('titles.viewer'),
    projectDoc?.name
  );
  useEffect(() => {
    if (projectDoc) setProject(projectDoc.id, projectDoc.name);
  }, [projectDoc?.id, projectDoc?.name, setProject]); // eslint-disable-line react-hooks/exhaustive-deps

  // Activate the scene this link actually targets — for a single-camera link
  // that's the camera's own scene, not blindly the first one. Compose links
  // select a compose scene instead; their 3D content is keyed per
  // camera_view, so any 3D scene works as the base — fall back to the first.
  // Scenes and nodes arrive from the replica.
  const firstSceneId = scenes[0]?.id;
  // The camera's scene root → the project's scene showing it (for a mounted
  // scene, the mount: mesh/nodes.ts).
  const target = nodeId ? nodes.find((n) => n.id === nodeId) : undefined;
  const targetRoot = target && rootsIn(nodes)(target);
  const targetSceneId = targetRoot
    ? sceneIdsForContentRoot(scenes, targetRoot)[0]
    : undefined;
  useEffect(() => {
    if (composeSceneId) selectComposeScene(composeSceneId);
    const sid = (nodeId && targetSceneId) || firstSceneId;
    if (sid) setActiveScene(sid);
  }, [
    composeSceneId,
    nodeId,
    targetSceneId,
    firstSceneId,
    selectComposeScene,
    setActiveScene,
  ]);

  // A stale browser-source URL, or a deleted project.
  const projectsLoaded = useProjectsLoaded();
  if (projectsLoaded && !projectDoc) return <NotFound what="project" />;

  // ── Compose-scene mode: stream a whole compose scene (its layer stack,
  //    including camera_view 3D). The broadcast IS the compose output. ──
  if (composeSceneId) {
    const stackLayers = inScene(composeLayers, composeSceneId);
    const scene = composeScenes.find((s) => s.id === composeSceneId);
    const { width: canonW, height: canonH } = composeSceneResolution(scene);
    return (
      <div
        style={{
          width: '100vw',
          height: '100vh',
          background: 'transparent',
          position: 'relative',
        }}
      >
        {/* Fixed-resolution canonical stage, letterbox-scaled to the viewer
            window so streamed output matches the editor at any window size. */}
        <ComposeStage canonW={canonW} canonH={canonH}>
          <ComposeStageSizeContext.Provider value={`${canonW}x${canonH}`}>
            <ComposeLayerStack
              layers={stackLayers}
              assets={assets}
              mode="viewer"
            />
          </ComposeStageSizeContext.Provider>
        </ComposeStage>
      </div>
    );
  }

  // ── Single-camera mode (legacy /viewer/:projectId/:nodeId) ──
  // Streams ONLY this camera's 3D output — no compose layers (those are shown
  // exclusively by the compose-scene viewer above) — through the same camera
  // view a compose camera_view layer uses.
  return (
    <div
      style={{
        width: '100vw',
        height: '100vh',
        background: 'transparent',
        position: 'relative',
      }}
    >
      {liveCamNode && (
        <CameraCanvas
          cameraNode={liveCamNode}
          sceneId={rootsIn(nodes)(liveCamNode)}
        />
      )}
    </div>
  );
}

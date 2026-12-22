import { Canvas } from '@react-three/fiber';
import { SafeEnvironment } from '../SafeEnvironment';
import * as THREE from 'three';
import type { StageObject } from '../../store/editorStore';
import {
  SceneNodes,
  CameraEffects,
  ShadowCatcher,
  ShadowMaterialSync,
  canvasShadowsProp,
  type ShadowQuality,
} from './Viewport';
import { ComposeSceneInteractions } from './ComposeSceneInteractions';
import { useSceneFadeIn } from '../../hooks/useSceneFadeIn';
import { FrameBudget } from '../frameBudget';
import { SceneDefaultLights } from '../defaultLights';
import { makeEffectiveVisible } from '../nodeVisibility';
import { useSceneNodes } from '../../mesh/nodes';
import { useSceneNodeVisibleOverrides } from '../../mesh/runtime';

/**
 * Renders one camera's 3D scene into a self-contained R3F canvas: what the
 * camera's outputs show. Used by camera_view compose layers (one canvas per
 * layer) and by the single-camera viewer route. The camera is mounted in the
 * scene tree under its parents (SceneNodes `viewCameraId`), so it follows
 * track clips, graph overrides and its parent groups like the editor's camera
 * gizmo. The camera's background image sits behind the canvas; a hidden camera
 * (hidden itself, by a graph, or by a hidden ancestor) shows nothing and
 * pauses its render loop. The canvas is pointer-events:none so the compose
 * event-capture overlay owns input; in-layer 3D interaction is wired through
 * ComposeSceneInteractions, keyed by composeLayerId.
 *
 * NOTE: this is the per-camera-Canvas implementation. A future change will swap
 * the rendering behind this boundary to a single shared WebGLRenderer
 * (createPortal + priority useFrame + drawImage blit) without changing callers.
 */
export function CameraCanvas({
  cameraNode,
  sceneId,
  composeLayerId,
  active = true,
}: {
  cameraNode: StageObject;
  sceneId: string;
  /** Identifies this camera_view for interaction routing. */
  composeLayerId?: string;
  /** When false, the canvas pauses its render loop (hidden / off-screen). */
  active?: boolean;
}) {
  const cc = cameraNode.components?.camera as
    | {
        shadowsEnabled?: boolean;
        shadowQuality?: ShadowQuality;
        envIntensity?: number;
        backgroundImage?: string;
      }
    | undefined;
  const shadowsEnabled = cc?.shadowsEnabled ?? false;
  const envIntensity = cc?.envIntensity ?? 1;
  const bgImage = cc?.backgroundImage || null;
  // The renderer's visibility rule (graph override > saved flag, hidden
  // ancestors hide it too).
  const nodes = useSceneNodes();
  const visibleOverrides = useSceneNodeVisibleOverrides();
  const shown = makeEffectiveVisible(nodes, visibleOverrides)(cameraNode);
  // Hide the view until the avatar(s) have loaded and the first pose frames
  // settle, then fade in — avoids the pop-in/glitch when a scene first opens.
  const fadeIn = useSceneFadeIn();

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        visibility: shown ? 'visible' : 'hidden',
      }}
    >
      {bgImage && (
        <img
          src={bgImage}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            pointerEvents: 'none',
          }}
          alt=""
        />
      )}
      <Canvas
        // Rendered by the page's shared, budgeted loop (see frameBudget.tsx).
        frameloop="never"
        // Measure the OFFSET (layout) size, not getBoundingClientRect: the compose
        // stage is CSS transform-scaled, so the bounding rect is the scaled size,
        // which R3F would then apply back as the canvas' layout size (leaving it
        // fractionally sized and not filling its layer). offsetWidth/Height are the
        // unscaled canonical dimensions.
        resize={{ offsetSize: true }}
        gl={{ alpha: true, antialias: true, toneMapping: THREE.NoToneMapping }}
        shadows={canvasShadowsProp(shadowsEnabled, cc?.shadowQuality)}
        style={{
          width: '100%',
          height: '100%',
          background: 'transparent',
          ...fadeIn,
        }}
        onCreated={({ gl }) => gl.setClearColor(0x000000, 0)}
      >
        <FrameBudget active={active && shown} />
        <ComposeSceneInteractions composeLayerId={composeLayerId}>
          <SceneNodes
            omitKinds={['camera']}
            viewCameraId={cameraNode.id}
            viewerMode
            sceneId={sceneId}
          />
        </ComposeSceneInteractions>
        <SceneDefaultLights sceneId={sceneId} shadows={shadowsEnabled} />
        {shadowsEnabled && <ShadowCatcher />}
        <ShadowMaterialSync enabled={shadowsEnabled} />
        <SafeEnvironment preset="city" environmentIntensity={envIntensity} />
        <CameraEffects forceNodeId={cameraNode.id} sceneId={sceneId} />
      </Canvas>
    </div>
  );
}

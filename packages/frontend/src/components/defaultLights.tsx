import { useMemo } from 'react';
import { useSceneNodes } from '../mesh/nodes';
import type { StageObject } from '../store/editorStore';

/** Whether scene `sceneId` has a light of its own that is shown. */
export function sceneHasLights(
  nodes: readonly StageObject[],
  sceneId: string | null | undefined
): boolean {
  if (!sceneId) return false;
  return nodes.some(
    (n) => n.kind === 'light' && n.rootSceneNodeId === sceneId && !n.hidden
  );
}

/**
 * The default lighting: a soft ambient light and one directional light from
 * above. Used where a scene has no lights of its own (so a fresh scene isn't
 * black), and in the editor as the "work light" when switched on.
 */
export function DefaultLights({ shadows = false }: { shadows?: boolean }) {
  return (
    <>
      <ambientLight intensity={0.4} />
      <directionalLight
        position={[5, 10, 5]}
        intensity={0.8}
        castShadow={shadows}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-bias={-0.0005}
        shadow-normalBias={0.02}
        shadow-camera-near={0.1}
        shadow-camera-far={50}
        shadow-camera-left={-10}
        shadow-camera-right={10}
        shadow-camera-top={10}
        shadow-camera-bottom={-10}
      />
    </>
  );
}

/** The default lighting, only while scene `sceneId` has no lights of its own
 *  (or always, with `force`: the editor's work light). Its own component so
 *  node edits re-render just this, not the canvas around it. */
export function SceneDefaultLights({
  sceneId,
  shadows,
  force = false,
}: {
  sceneId: string | null | undefined;
  shadows?: boolean;
  force?: boolean;
}) {
  const nodes = useSceneNodes();
  const lit = useMemo(() => sceneHasLights(nodes, sceneId), [nodes, sceneId]);
  return force || !lit ? <DefaultLights shadows={shadows} /> : null;
}

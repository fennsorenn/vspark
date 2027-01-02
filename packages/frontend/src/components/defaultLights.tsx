import { useMemo } from 'react';
import { sceneContentRoot, useSceneNodes } from '../mesh/nodes';
import { useWithSpawns } from '../mesh/spawns';
import type { StageObject } from '../store/editorTypes';
import { useSceneNodeVisibleOverrides } from '../mesh/runtime';
import { makeEffectiveVisible } from './nodeVisibility';
import { rootsIn } from '../mesh/tree';

/** Whether scene `sceneId` has a light of its own that is shown: by the same
 *  rule as the renderer (graph overrides, hidden ancestors), and counting the
 *  lights of the scenes it shows through visible scene instances. Pass the
 *  list with spawned copies (`useWithSpawns`) to count those too. */
export function sceneHasLights(
  nodes: readonly StageObject[],
  sceneId: string | null | undefined,
  visibleOverrides: Readonly<Record<string, boolean>> = {}
): boolean {
  if (!sceneId) return false;
  const shown = makeEffectiveVisible(nodes, visibleOverrides);
  const seen = new Set<string>();
  // A scene id or a scene instance's source may name a mount: its nodes hang
  // off the shared scene's root (mesh/nodes.ts).
  const rootOf = rootsIn(nodes);
  const lit = (sceneOrRoot: string): boolean => {
    const id = sceneContentRoot(sceneOrRoot);
    if (seen.has(id)) return false;
    seen.add(id);
    return nodes.some((n) => {
      if (rootOf(n) !== id || !shown(n)) return false;
      if (n.kind === 'light') return true;
      if (n.kind !== 'scene_instance') return false;
      const src = (n.properties as Record<string, unknown> | undefined)
        ?.sourceSceneId;
      return typeof src === 'string' && lit(src);
    });
  };
  return lit(sceneId);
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
  // Judged on what is drawn: a spawned copy of a light lights the scene.
  const nodes = useWithSpawns('scene_node', useSceneNodes());
  const overrides = useSceneNodeVisibleOverrides();
  const lit = useMemo(
    () => sceneHasLights(nodes, sceneId, overrides),
    [nodes, sceneId, overrides]
  );
  return force || !lit ? <DefaultLights shadows={shadows} /> : null;
}

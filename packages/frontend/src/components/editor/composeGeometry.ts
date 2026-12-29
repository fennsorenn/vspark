/**
 * A compose layer's effective geometry: its saved x / y / width / height /
 * rotation / opacity with the graph's runtime overrides and the track clip's
 * override folded over them (the clip wins; see compositeScalars and
 * dev-notes/plans/unified-sync-layer.md).
 *
 * The layer stack renders this; hit-testing, the selection overlay, drop
 * highlights and send-to-3D work on it too, so a layer a clip or graph has
 * moved is clicked, outlined and sent where it is shown.
 */
import { useMemo } from 'react';
import { compositeScalars, type ScalarLayer } from '../../compositor';
import {
  useOverridesStore,
  type ComposeLayerOverride,
} from '../../store/overridesStore';
import { type RuntimeOverrideMap } from '../../store/editorTypes';
import { type ComposeLayerRecord } from '../../api/client';
import { numericOverridesNow, useNumericOverrides } from '../../mesh/runtime';

/** The param paths that place and size a layer (and its opacity). */
export const LAYER_GEOMETRY_PATHS = [
  'x',
  'y',
  'width',
  'height',
  'rotation',
  'opacity',
] as const;

export interface LayerGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
}

/** The layer's own visibility: a graph-driven `visible` override (when it is
 *  a boolean) wins over the saved flag, mirroring opacity's
 *  override-replaces-base semantics. The layer stack renders by this, and
 *  hit-testing picks by it (composeHitTest `layerShownNow`, which applies it
 *  to the layer and every layer enclosing it, as the stack does through
 *  `LayerShownContext`). */
export function layerVisible(
  layer: ComposeLayerRecord,
  visibleOverride: unknown
): boolean {
  return typeof visibleOverride === 'boolean' ? visibleOverride : layer.visible;
}

/** The layer's geometry with its runtime override, then its clip override,
 *  folded over the saved values. */
export function effectiveGeometry(
  layer: ComposeLayerRecord,
  clipOverride?: ComposeLayerOverride,
  runtimeOverride?: RuntimeOverrideMap
): LayerGeometry {
  return compositeScalars(
    {
      x: layer.x,
      y: layer.y,
      rotation: layer.rotation,
      width: layer.width,
      height: layer.height,
      opacity:
        typeof layer.config.opacity === 'number' ? layer.config.opacity : 1,
    },
    [
      runtimeOverride as ScalarLayer,
      clipOverride as Record<string, number | undefined> | undefined,
    ]
  ) as unknown as LayerGeometry;
}

/** The layer with its effective x / y / width / height / rotation in place of
 *  the saved ones (the same object when nothing overrides them). */
export function effectiveLayer(
  layer: ComposeLayerRecord,
  clipOverride?: ComposeLayerOverride,
  runtimeOverride?: RuntimeOverrideMap
): ComposeLayerRecord {
  if (!clipOverride && !runtimeOverride) return layer;
  const g = effectiveGeometry(layer, clipOverride, runtimeOverride);
  if (
    g.x === layer.x &&
    g.y === layer.y &&
    g.width === layer.width &&
    g.height === layer.height &&
    g.rotation === layer.rotation
  )
    return layer;
  return {
    ...layer,
    x: g.x,
    y: g.y,
    width: g.width,
    height: g.height,
    rotation: g.rotation,
  };
}

/** {@link effectiveLayer} for each layer, overrides read right now (event
 *  handlers, hit tests). */
export function effectiveLayersNow(
  layers: readonly ComposeLayerRecord[]
): ComposeLayerRecord[] {
  const clips = useOverridesStore.getState().composeLayerOverrides;
  return layers.map((l) =>
    effectiveLayer(
      l,
      clips[l.id],
      numericOverridesNow('compose_layer', l.id, LAYER_GEOMETRY_PATHS)
    )
  );
}

/** {@link effectiveLayer} for each layer, re-rendering when an override
 *  changes. */
export function useEffectiveLayers(
  layers: readonly ComposeLayerRecord[]
): ComposeLayerRecord[] {
  const clips = useOverridesStore((s) => s.composeLayerOverrides);
  const runtime = useNumericOverrides('compose_layer', LAYER_GEOMETRY_PATHS);
  return useMemo(
    () => layers.map((l) => effectiveLayer(l, clips[l.id], runtime[l.id])),
    [layers, clips, runtime]
  );
}

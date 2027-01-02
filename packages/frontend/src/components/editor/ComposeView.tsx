import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { notifyError } from '../../lib/notify';
import { useTranslation } from 'react-i18next';
import { useProjectStore } from '../../store/projectStore';
import { useSelectionStore } from '../../store/selectionStore';
import { useComposeViewStore } from '../../store/composeViewStore';
import { type ComposeLayerRecord } from '../../api/client';
import {
  ComposeLayerStack,
  ComposeStageSizeContext,
} from './ComposeLayerStack';
import { ComposeSelectionOverlay } from './ComposeSelectionOverlay';
import { ComposeEventCapture } from './ComposeEventCapture';
import { useEffectiveLayers } from './composeGeometry';
import {
  composeViewportRect,
  composeStageScale,
  layersAtClientPoint,
  layerFrame,
} from './composeHitTest';
import { api } from '../../api/client';
import { commitLayerPath } from '../../mesh/layerWrites';
import {
  assetLayerKind,
  createLayer,
  dropAssetIntoCompose,
  applyFrameImage,
} from './createKinds';
import { DND_ASSET, DND_CREATE_LAYER, DND_LOOK, assetDrag } from './dnd';
import { applyLookToLayer, takesFrameLook } from './elementFrame';
import { looksNow } from '../../mesh/looks';
import type { ComposeLayerKind } from '../../api/client';
import { ComposeToolbar } from './ComposeToolbar';
import {
  NO_PAN,
  clampPan,
  clampZoom,
  fitScale as fitScaleOf,
  nextZoomStep,
  wheelZoom,
  zoomAround,
  type Pan,
} from './composeZoom';
import { isTypingTarget } from '../../lib/keys';
import { overlayOpen } from '../../hooks/useEscapeKey';
import { useComposeLayers, useComposeScenes } from '../../mesh/compose';
import { assetNow, useAssets } from '../../mesh/assets';
import { groupsIn, inScene } from '../../mesh/tree';

/** Fallback canonical compose resolution when a scene has none set. */
export const DEFAULT_COMPOSE_WIDTH = 1920;
export const DEFAULT_COMPOSE_HEIGHT = 1080;

/** Diagonal two-tone grey stripes for the editor letterbox (the area around the
 *  fixed-resolution stage). Signals "outside the canvas". */
const LETTERBOX_BG =
  'repeating-linear-gradient(45deg, #161616 0 12px, #202020 12px 24px)';

/** Editor-only checkerboard used as the default scene preview background — makes
 *  it unambiguous that the actual (viewer/OBS) output is transparent there. */
const CHECKER_STYLE: CSSProperties = {
  backgroundColor: '#141414',
  backgroundImage: 'repeating-conic-gradient(#232323 0% 25%, #141414 0% 50%)',
  backgroundSize: '24px 24px',
};

export interface PreviewBg {
  mode?: 'transparent' | 'color' | 'image';
  color?: string;
  assetId?: string;
}

/** CSS for the editor stage's preview background from a compose scene's config.
 *  Editor-only; the viewer stage always stays transparent. Defaults to the
 *  transparency checkerboard. */
export function previewBgStyle(
  scene: { config?: Record<string, unknown> } | null | undefined,
  assets: { id: string; url: string }[]
): CSSProperties {
  const pb = (scene?.config?.previewBg ?? {}) as PreviewBg;
  if (pb.mode === 'color' && pb.color) return { background: pb.color };
  if (pb.mode === 'image' && pb.assetId) {
    const url = assets.find((a) => a.id === pb.assetId)?.url;
    if (url)
      return {
        backgroundImage: `url(${url})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      };
  }
  return CHECKER_STYLE;
}

/** Resolve a compose scene's canonical resolution, falling back to the default. */
export function composeSceneResolution(
  scene:
    | {
        width?: number;
        height?: number;
      }
    | null
    | undefined
): { width: number; height: number } {
  return {
    width:
      scene?.width && scene.width > 0 ? scene.width : DEFAULT_COMPOSE_WIDTH,
    height:
      scene?.height && scene.height > 0 ? scene.height : DEFAULT_COMPOSE_HEIGHT,
  };
}

/** A fixed-resolution compose stage, letterbox scale-to-fit into its container.
 *  Non-interactive — used by the viewer (and internally mirrored by the editor,
 *  which needs refs + overlays inside the stage). */
export function ComposeStage({
  canonW,
  canonH,
  background = 'transparent',
  children,
}: {
  canonW: number;
  canonH: number;
  background?: string;
  children: React.ReactNode;
}) {
  const [scale, setScale] = useState(1);
  const roRef = useRef<ResizeObserver | null>(null);
  // Callback ref so the observer attaches whenever the container mounts and
  // re-attaches when canonW/canonH change (see the note in ComposeView).
  const attachContainer = useCallback(
    (el: HTMLDivElement | null) => {
      roRef.current?.disconnect();
      roRef.current = null;
      if (!el) return;
      const fit = () => {
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return;
        setScale(Math.min(r.width / canonW, r.height / canonH));
      };
      fit();
      const ro = new ResizeObserver(fit);
      ro.observe(el);
      roRef.current = ro;
    },
    [canonW, canonH]
  );
  return (
    <div
      ref={attachContainer}
      style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}
    >
      <div
        style={{
          position: 'absolute',
          left: '50%',
          top: '50%',
          width: canonW,
          height: canonH,
          transform: `translate(-50%, -50%) scale(${scale})`,
          transformOrigin: 'center center',
          background,
          overflow: 'hidden',
        }}
      >
        {children}
      </div>
    </div>
  );
}

export function ComposeView() {
  const { t } = useTranslation('compose');
  const activeComposeSceneId = useComposeViewStore(
    (s) => s.activeComposeSceneId
  );
  const composeScenes = useComposeScenes();
  const composeLayers = useComposeLayers();
  const assets = useAssets();
  const projectId = useProjectStore((s) => s.projectId);
  const selectComposeLayer = useSelectionStore((s) => s.selectComposeLayer);
  const selectedComposeLayerId = useSelectionStore(
    (s) => s.selectedComposeLayerId
  );
  const selectedIds = useSelectionStore((s) => s.selections.compose_layer?.ids);

  // The outer container holds the letterboxed, fixed-resolution stage. Layer
  // coordinates live in the stage's canonical pixel space; the stage is CSS
  // scaled into the container: scale-to-fit, or a manual zoom (COMP-4), and
  // shifted by a pan offset (COMP-5).
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [fitScale, setFitScale] = useState(1);
  // A manual zoom (absolute stage scale), or null to follow the fit scale.
  const [zoom, setZoom] = useState<number | null>(null);
  const [pan, setPan] = useState<Pan>(NO_PAN);
  const scale = zoom ?? fitScale;
  const scaleRef = useRef(1);
  // Space held over the canvas (Space+drag pans) and a pan in progress.
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [panning, setPanning] = useState(false);
  // The layer under the pointer, outlined (COMP-7).
  const [hoverId, setHoverId] = useState<string | null>(null);
  // Drag-and-drop onto the preview (OS media files, drawer assets, palette
  // tiles). `dropTarget` drives the highlight: a layer id (the drop replaces
  // that layer's asset) or 'new' (the drop adds a layer at the cursor).
  const [dropTarget, setDropTarget] = useState<string | 'new' | null>(null);
  const [isDropping, setIsDropping] = useState(false);

  const selectedLayer =
    composeLayers.find((l) => l.id === selectedComposeLayerId) ?? null;

  const composeScene =
    composeScenes.find((s) => s.id === activeComposeSceneId) ?? null;

  // Canonical stage resolution (per compose scene; defaults to 1920×1080).
  const canonW =
    composeScene?.width && composeScene.width > 0
      ? composeScene.width
      : DEFAULT_COMPOSE_WIDTH;
  const canonH =
    composeScene?.height && composeScene.height > 0
      ? composeScene.height
      : DEFAULT_COMPOSE_HEIGHT;

  // Fit the canonical stage into the container (letterbox scale-to-fit). A
  // callback ref (re)attaches the ResizeObserver whenever the container element
  // actually mounts — the container is only rendered once a compose scene has
  // loaded, and its size can change independently of canonW/canonH, so an
  // effect keyed on those would miss the mount and leave the scale stuck at 1.
  const fitRoRef = useRef<ResizeObserver | null>(null);
  const attachContainer = useCallback(
    (el: HTMLDivElement | null) => {
      containerRef.current = el;
      setContainerEl(el);
      fitRoRef.current?.disconnect();
      fitRoRef.current = null;
      if (!el) return;
      const fit = () => {
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return;
        setFitScale(fitScaleOf(r.width, r.height, canonW, canonH));
      };
      fit();
      const ro = new ResizeObserver(fit);
      ro.observe(el);
      fitRoRef.current = ro;
    },
    [canonW, canonH]
  );

  // Every hit-test and drag conversion reads the scale on screen (fit or
  // zoom) through scaleRef / composeStageScale.
  useLayoutEffect(() => {
    scaleRef.current = scale;
  }, [scale]);

  // Zoom and pan are view state: back to Fit for another scene (decision 34).
  useEffect(() => {
    setZoom(null);
    setPan(NO_PAN);
  }, [activeComposeSceneId]);

  // The latest view for the native listeners below.
  const viewRef = useRef({ scale, pan, canonW, canonH, fitScale });
  viewRef.current = { scale, pan, canonW, canonH, fitScale };

  /** Zoom to `next` around `at` (screen px from the canvas centre; the centre
   *  by default), keeping the canvas point there in place. */
  const zoomTo = useCallback((next: number, at: Pan = NO_PAN) => {
    const v = viewRef.current;
    const el = containerRef.current;
    const z = clampZoom(next, v.fitScale);
    const p = zoomAround(v.pan, v.scale, z, at);
    const r = el?.getBoundingClientRect();
    const nextPan = r
      ? clampPan(p, z, v.canonW, v.canonH, r.width, r.height)
      : p;
    // Several wheel events can arrive before the next render.
    viewRef.current = { ...v, scale: z, pan: nextPan };
    setZoom(z);
    setPan(nextPan);
  }, []);
  const zoomIn = () => zoomTo(nextZoomStep(scale, 1));
  const zoomOut = () => zoomTo(nextZoomStep(scale, -1));
  const zoom100 = () => zoomTo(1);
  const zoomFit = () => {
    setZoom(null);
    setPan(NO_PAN);
  };

  // Canvas gestures for the view: Alt+wheel zooms around the pointer;
  // Space+drag or a middle-mouse drag pans (decision 35). They are caught on
  // the way down (capture phase), before the layer capture overlay sees them;
  // plain, Shift and Ctrl wheel keep their 3D-object meanings there.
  const spaceRef = useRef(false);
  useEffect(() => {
    const el = containerEl;
    if (!el) return;
    let over = false;
    const onEnter = () => (over = true);
    const onLeave = () => (over = false);

    const onWheel = (e: WheelEvent) => {
      if (!e.altKey) return;
      e.preventDefault();
      e.stopPropagation();
      const r = el.getBoundingClientRect();
      const at = {
        x: e.clientX - (r.left + r.width / 2),
        y: e.clientY - (r.top + r.height / 2),
      };
      const delta = e.deltaY || e.deltaX;
      const v = viewRef.current;
      zoomTo(wheelZoom(v.scale, delta, e.deltaMode, v.fitScale), at);
    };

    const onPointerDown = (e: PointerEvent) => {
      const pan = e.button === 1 || (e.button === 0 && spaceRef.current);
      if (!pan) return;
      e.preventDefault();
      e.stopPropagation();
      const start = { x: e.clientX, y: e.clientY };
      const from = viewRef.current.pan;
      setPanning(true);
      setHoverId(null);
      const onMove = (ev: PointerEvent) => {
        const v = viewRef.current;
        const r = el.getBoundingClientRect();
        setPan(
          clampPan(
            {
              x: from.x + ev.clientX - start.x,
              y: from.y + ev.clientY - start.y,
            },
            v.scale,
            v.canonW,
            v.canonH,
            r.width,
            r.height
          )
        );
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        setPanning(false);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    };
    // No autoscroll (or paste) from the middle button over the canvas.
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 1) e.preventDefault();
    };

    // Space arms the pan only while the pointer is over the canvas, so it
    // still presses a focused button anywhere else; never while typing or
    // while a dialog or menu has the keys.
    const release = () => {
      if (!spaceRef.current) return;
      spaceRef.current = false;
      setSpaceHeld(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      if (spaceRef.current) {
        e.preventDefault();
        return;
      }
      if (!over || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target) || overlayOpen()) return;
      e.preventDefault();
      spaceRef.current = true;
      setSpaceHeld(true);
      setHoverId(null);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || !spaceRef.current) return;
      // Keyup would click a focused button.
      e.preventDefault();
      release();
    };

    el.addEventListener('pointerenter', onEnter);
    el.addEventListener('pointerleave', onLeave);
    el.addEventListener('wheel', onWheel, { passive: false, capture: true });
    el.addEventListener('pointerdown', onPointerDown, { capture: true });
    el.addEventListener('mousedown', onMouseDown, { capture: true });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', release);
    return () => {
      el.removeEventListener('pointerenter', onEnter);
      el.removeEventListener('pointerleave', onLeave);
      el.removeEventListener('wheel', onWheel, { capture: true });
      el.removeEventListener('pointerdown', onPointerDown, { capture: true });
      el.removeEventListener('mousedown', onMouseDown, { capture: true });
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', release);
      release();
    };
  }, [containerEl, zoomTo]);

  // Install module-level getters so the capture/pick helpers can resolve the
  // stage rect and its scale without prop-drilling.
  useEffect(() => {
    composeViewportRect.current = () =>
      stageRef.current?.getBoundingClientRect() ?? null;
    composeStageScale.current = () => scaleRef.current;
    return () => {
      composeViewportRect.current = null;
      composeStageScale.current = null;
    };
  }, []);

  // All layers in the active compose scene. 3D output is itself a camera_view
  // layer, so there's no separate camera filter anymore.
  const stackLayers = useMemo(
    () => inScene(composeLayers, activeComposeSceneId),
    [composeLayers, activeComposeSceneId]
  );

  // What the preview accepts: OS media files, an asset tile from the bottom
  // drawer, or a Create-palette layer tile. Internal layer drags
  // (`text/compose-layer`) are not handled here.
  const dragKind = (
    e: React.DragEvent
  ): 'files' | 'asset' | 'create' | 'look' | null => {
    const types = Array.from(e.dataTransfer.types);
    if (types.includes(DND_LOOK)) return 'look';
    if (types.includes('Files')) return 'files';
    if (types.includes(DND_ASSET)) return 'asset';
    if (types.includes(DND_CREATE_LAYER)) return 'create';
    return null;
  };

  /** The layer kind an OS file would become, from its MIME type. */
  const fileLayerKind = (type: string) =>
    assetLayerKind(type.split('/')[0] ?? '');

  // Topmost layer of `kind` under the cursor, if any — the drop target for a
  // replace. layersAtClientPoint reads the module stage rect + scale, so it
  // hit-tests in canonical space.
  const layerOfKindAt = (
    kind: string | null,
    clientX: number,
    clientY: number
  ): string | null => {
    if (!kind) return null;
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const ids = layersAtClientPoint(rect, stackLayers, clientX, clientY);
    for (const id of ids) {
      const at = stackLayers.find((l) => l.id === id)?.kind;
      // An image also takes a frame's place: it becomes the 9-slice image.
      if (at === kind || (kind === 'image' && at === 'frame')) return id;
    }
    return null;
  };

  /** Topmost layer under the cursor that takes a dropped frame look. */
  const layerTakingLookAt = (clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const ids = layersAtClientPoint(rect, stackLayers, clientX, clientY);
    return (
      ids
        .map((id) => stackLayers.find((l) => l.id === id))
        .find((l) => l && takesFrameLook(l.kind)) ?? null
    );
  };

  /** The layer kind the current drag would replace, when known while hovering:
   *  an asset tile's kind, or the first dragged file's. A palette tile never
   *  replaces. */
  const hoverKind = (e: React.DragEvent): string | null => {
    const k = dragKind(e);
    if (k === 'asset') return assetLayerKind(assetDrag.current?.kind ?? '');
    if (k === 'files') {
      const item = Array.from(e.dataTransfer.items).find(
        (i) => i.kind === 'file'
      );
      return item ? fileLayerKind(item.type) : null;
    }
    return null;
  };

  // Convert client coords to canonical stage px (for placing a new layer).
  const toCanonical = (clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    const s = scaleRef.current || 1;
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left) / s,
      y: (clientY - rect.top) / s,
    };
  };

  const onDragOver = (e: React.DragEvent) => {
    const k = dragKind(e);
    if (!k) return;
    if (k === 'look') {
      const target = layerTakingLookAt(e.clientX, e.clientY);
      setDropTarget(target ? target.id : null);
      if (!target) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const replace = e.shiftKey
      ? null
      : layerOfKindAt(hoverKind(e), e.clientX, e.clientY);
    setDropTarget(replace ?? 'new');
  };

  const onDragLeave = (e: React.DragEvent) => {
    if (!dragKind(e)) return;
    // Only clear when leaving the viewport itself, not when crossing a child.
    if (e.currentTarget === e.target) setDropTarget(null);
  };

  const onDrop = async (e: React.DragEvent) => {
    const k = dragKind(e);
    if (!k) return;
    e.preventDefault();
    setDropTarget(null);
    if (!projectId || !activeComposeSceneId) return;
    const drop = toCanonical(e.clientX, e.clientY);
    const add = e.shiftKey;
    // Alt: a new element comes without its kind's default frame.
    const noFrame = e.altKey;

    if (k === 'look') {
      const target = layerTakingLookAt(e.clientX, e.clientY);
      if (
        target &&
        applyLookToLayer(target, e.dataTransfer.getData(DND_LOOK), looksNow())
      )
        selectComposeLayer(target.id);
      return;
    }

    if (k === 'create') {
      try {
        const { kind } = JSON.parse(
          e.dataTransfer.getData(DND_CREATE_LAYER)
        ) as { kind: ComposeLayerKind };
        await createLayer(activeComposeSceneId, kind, null, {
          at: drop,
          noFrame,
        });
      } catch {
        /* malformed payload — ignore */
      }
      return;
    }

    if (k === 'asset') {
      const asset = assetNow(e.dataTransfer.getData(DND_ASSET));
      assetDrag.current = null;
      if (!asset) return;
      const kind = assetLayerKind(asset.kind);
      const target = add ? null : layerOfKindAt(kind, e.clientX, e.clientY);
      const onto = stackLayers.find((l) => l.id === target);
      await dropAssetIntoCompose(asset, activeComposeSceneId, {
        onto,
        parentId: onto && groupsIn(stackLayers)(onto),
        at: drop,
        noFrame,
      });
      return;
    }

    // OS files: upload each one that a layer can show. Onto a layer of the
    // same kind the first file replaces its asset (Shift adds instead); the
    // rest become new layers, cascading from the cursor.
    const files = Array.from(e.dataTransfer.files).filter((f) =>
      fileLayerKind(f.type)
    );
    if (files.length === 0) return;
    setIsDropping(true);
    try {
      let lastId: string | null = null;
      for (let i = 0; i < files.length; i++) {
        const asset = await api.uploadAsset(projectId, files[i]);
        const kind = fileLayerKind(files[i].type);
        const target =
          i === 0 && !add ? layerOfKindAt(kind, e.clientX, e.clientY) : null;
        if (target) {
          if (stackLayers.find((l) => l.id === target)?.kind === 'frame')
            applyFrameImage(target, asset.id);
          else commitLayerPath(target, 'assetId', asset.id);
          lastId = target;
          continue;
        }
        await dropAssetIntoCompose(asset, activeComposeSceneId, {
          at: { x: drop.x + i * 24, y: drop.y + i * 24 },
          noFrame,
        });
      }
      if (lastId) selectComposeLayer(lastId);
    } catch (err) {
      notifyError(t('tree.errors.dropFailed'), err);
    } finally {
      setIsDropping(false);
    }
  };

  if (!composeScene) {
    return (
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#666',
          fontSize: 13,
          background: '#0a0a0a',
        }}
      >
        {t('view.noSceneSelected')}
      </div>
    );
  }

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        display: 'flex',
        flexDirection: 'column',
        background: '#0a0a0a',
      }}
    >
      <ComposeToolbar
        scene={composeScene}
        canonW={canonW}
        canonH={canonH}
        layerCount={stackLayers.length}
        scale={scale}
        onZoomOut={zoomOut}
        onZoomIn={zoomIn}
        onZoom100={zoom100}
        onFit={zoomFit}
      />
      <div
        ref={attachContainer}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        style={{
          flex: 1,
          position: 'relative',
          overflow: 'hidden',
          background: LETTERBOX_BG,
        }}
      >
        {/* Fixed-resolution stage (canonical px), letterbox-scaled to fit. Layer
            coordinates live in this canonical space so the same scene renders
            identically at any editor/viewer size. */}
        <div
          ref={stageRef}
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            width: canonW,
            height: canonH,
            transform: `translate(calc(-50% + ${pan.x}px), calc(-50% + ${pan.y}px)) scale(${scale})`,
            transformOrigin: 'center center',
            overflow: 'hidden',
            // Editor-only preview background (checkerboard = transparent output,
            // or a user-chosen color/image). The viewer stage stays transparent.
            ...previewBgStyle(composeScene, assets),
          }}
        >
          {/* 3D output is rendered by camera_view layers inside the stack. The
              stage-size context remounts camera canvases on resolution change. */}
          <ComposeStageSizeContext.Provider value={`${canonW}x${canonH}`}>
            <ComposeLayerStack layers={stackLayers} assets={assets} />
          </ComposeStageSizeContext.Provider>
          {/* The capture overlay owns all pointer/wheel events for the compose
              viewport. Sits above the layers but below the selection chrome. */}
          <ComposeEventCapture viewportRef={stageRef} onHover={setHoverId} />
          {/* The layer under the pointer gets a thin outline (not the
              selection, which has its own, and not while panning or
              dropping). */}
          {hoverId &&
            !dropTarget &&
            !spaceHeld &&
            !panning &&
            hoverId !== selectedComposeLayerId &&
            !selectedIds?.includes(hoverId) && (
              <HoverOutline
                layerId={hoverId}
                layers={stackLayers}
                canonW={canonW}
                canonH={canonH}
                scale={scale}
              />
            )}
          {/* Selection chrome (outline + resize/rotate handles) lives on top. */}
          {selectedLayer && (
            <ComposeSelectionOverlay
              viewportRef={stageRef}
              layer={selectedLayer}
              scale={scale}
            />
          )}
          {/* Drag-and-drop feedback: dashed stage border when a drop would
              create a new image layer, or the targeted image layer's outline
              when a drop would replace its asset. */}
          {dropTarget && (
            <DropHighlight
              target={dropTarget}
              layers={stackLayers}
              canonW={canonW}
              canonH={canonH}
            />
          )}
        </div>
        {/* Space held or a pan running: a grab cursor over the whole canvas,
            and layers underneath get no hover. The pan itself is started
            by the capture-phase pointerdown above. */}
        {(spaceHeld || panning) && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 130,
              cursor: panning ? 'grabbing' : 'grab',
            }}
          />
        )}
        {isDropping && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 120,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'rgba(0,0,0,0.4)',
              color: '#fff',
              fontSize: 13,
              pointerEvents: 'none',
            }}
          >
            {t('view.uploading')}
          </div>
        )}
      </div>
    </div>
  );
}

/** Visual feedback for an in-progress OS image-file drag over the compose
 *  viewport. Rendered inside the canonical stage. `'new'` outlines the whole
 *  stage (drop → create a new layer); a layer id outlines that image layer's
 *  rotated rect (drop → replace asset). */
function DropHighlight({
  target,
  layers,
  canonW,
  canonH,
}: {
  target: string | 'new';
  layers: ComposeLayerRecord[];
  canonW: number;
  canonH: number;
}) {
  // Outline the layer where it is shown (clip and graph overrides applied).
  const shown = useEffectiveLayers(layers);
  const base: CSSProperties = {
    position: 'absolute',
    inset: 0,
    zIndex: 110,
    pointerEvents: 'none',
  };
  if (target === 'new') {
    return (
      <div
        style={{
          ...base,
          boxSizing: 'border-box',
          border: '4px dashed #4a9eff',
          background: 'rgba(74,158,255,0.08)',
        }}
      />
    );
  }
  const pts = layerCorners(shown, target, canonW, canonH);
  if (!pts) return null;
  return (
    <svg
      style={{ ...base, width: '100%', height: '100%', overflow: 'visible' }}
    >
      <polygon
        points={pts.map((p) => `${p.x},${p.y}`).join(' ')}
        fill="rgba(74,158,255,0.15)"
        stroke="#4a9eff"
        strokeWidth={4}
        strokeDasharray="8 6"
      />
    </svg>
  );
}

/** The four corners of a layer's rotated frame in canonical stage px, from
 *  the layers as shown (clip and graph overrides applied). */
function layerCorners(
  shown: ComposeLayerRecord[],
  id: string,
  canonW: number,
  canonH: number
): { x: number; y: number }[] | null {
  const layer = shown.find((l) => l.id === id);
  if (!layer) return null;
  const byId = new Map(shown.map((l) => [l.id, l] as const));
  const f = layerFrame({ width: canonW, height: canonH }, layer, byId);
  const corner = (sx: number, sy: number) => ({
    x: f.cx + f.ux.x * sx * f.hx + f.uy.x * sy * f.hy,
    y: f.cy + f.ux.y * sx * f.hx + f.uy.y * sy * f.hy,
  });
  return [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
}

/** The thin outline of the layer under the pointer (COMP-7), following its
 *  rotated frame. Outline only, no name (decision 36). */
function HoverOutline({
  layerId,
  layers,
  canonW,
  canonH,
  scale,
}: {
  layerId: string;
  layers: ComposeLayerRecord[];
  canonW: number;
  canonH: number;
  scale: number;
}) {
  const shown = useEffectiveLayers(layers);
  const pts = layerCorners(shown, layerId, canonW, canonH);
  if (!pts) return null;
  return (
    <svg
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 90,
        pointerEvents: 'none',
        width: '100%',
        height: '100%',
        overflow: 'visible',
      }}
    >
      <polygon
        points={pts.map((p) => `${p.x},${p.y}`).join(' ')}
        fill="none"
        stroke="#60a5fa"
        strokeOpacity={0.9}
        strokeWidth={1 / (scale || 1)}
      />
    </svg>
  );
}

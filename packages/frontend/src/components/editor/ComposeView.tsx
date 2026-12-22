import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  useEditorStore,
  type ComposeLayerRecord,
} from '../../store/editorStore';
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
  useLayerShown,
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
import { Magnet, Bone } from 'lucide-react';
import { useComposeLayers, useComposeScenes } from '../../mesh/compose';
import { assetNow, useAssets } from '../../mesh/assets';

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
  const activeComposeSceneId = useEditorStore((s) => s.activeComposeSceneId);
  const composeScenes = useComposeScenes();
  const composeLayers = useComposeLayers();
  const assets = useAssets();
  const projectId = useEditorStore((s) => s.projectId);
  const selectComposeLayer = useEditorStore((s) => s.selectComposeLayer);
  const snapEnabled = useEditorStore((s) => s.composeSnapEnabled);
  const setSnapEnabled = useEditorStore((s) => s.setComposeSnapEnabled);
  const attachEnabled = useEditorStore((s) => s.composeAttachEnabled);
  const setAttachEnabled = useEditorStore((s) => s.setComposeAttachEnabled);
  const selectedComposeLayerId = useEditorStore(
    (s) => s.selectedComposeLayerId
  );

  // The outer container holds the letterboxed, fixed-resolution stage. Layer
  // coordinates live in the stage's canonical pixel space; the stage is CSS
  // scale-to-fit into whatever space the container has.
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const scaleRef = useRef(1);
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
      fitRoRef.current?.disconnect();
      fitRoRef.current = null;
      if (!el) return;
      const fit = () => {
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return;
        const s = Math.min(r.width / canonW, r.height / canonH);
        scaleRef.current = s;
        setScale(s);
      };
      fit();
      const ro = new ResizeObserver(fit);
      ro.observe(el);
      fitRoRef.current = ro;
    },
    [canonW, canonH]
  );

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
    () =>
      composeLayers.filter(
        (l) => l.rootComposeSceneId === activeComposeSceneId
      ),
    [composeLayers, activeComposeSceneId]
  );
  // The selection chrome draws only while the selected layer is shown — not
  // when it, or a layer enclosing it, is hidden (saved flag or a graph's
  // `visible` override), the rule the stack renders and hit-tests by. A layer
  // selected in the tree stays selected.
  const selectedShown = useLayerShown(selectedLayer, stackLayers);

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
      await dropAssetIntoCompose(asset, activeComposeSceneId, {
        onto: target ? stackLayers.find((l) => l.id === target) : null,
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
      alert(err instanceof Error ? err.message : 'Upload failed');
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
      <div
        style={{
          padding: '6px 10px',
          borderBottom: '1px solid #2a2a2a',
          display: 'flex',
          gap: 8,
          alignItems: 'center',
          background: '#141414',
          flexShrink: 0,
        }}
      >
        <span
          style={{
            fontSize: 11,
            color: '#888',
            textTransform: 'uppercase',
            letterSpacing: 0.5,
          }}
        >
          {composeScene.name}
        </span>
        <div style={{ flex: 1 }} />
        <button
          className="vs-compose-snap-toggle"
          onClick={() => setSnapEnabled(!snapEnabled)}
          title={snapEnabled ? t('view.snapOn') : t('view.snapOff')}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            color: snapEnabled ? '#4a9eff' : '#555',
            fontSize: 11,
            padding: '2px 4px',
          }}
        >
          <Magnet size={13} />
        </button>
        <button
          className="vs-compose-attach-toggle"
          onClick={() => setAttachEnabled(!attachEnabled)}
          title={attachEnabled ? t('view.attachOn') : t('view.attachOff')}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            color: attachEnabled ? '#4a9eff' : '#555',
            fontSize: 11,
            padding: '2px 4px',
          }}
        >
          <Bone size={13} />
        </button>
        <span
          style={{ fontSize: 11, color: '#555' }}
          title={t('view.resolutionHint')}
        >
          {canonW}×{canonH}
        </span>
        <span style={{ fontSize: 11, color: '#555' }}>
          {t('view.layerCount', { count: stackLayers.length })}
        </span>
      </div>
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
            transform: `translate(-50%, -50%) scale(${scale})`,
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
          <ComposeEventCapture viewportRef={stageRef} />
          {/* Selection chrome (outline + resize/rotate handles) lives on top. */}
          {selectedLayer && selectedShown && (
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
  const layer = shown.find((l) => l.id === target);
  if (!layer) return null;
  const byId = new Map(shown.map((l) => [l.id, l] as const));
  const f = layerFrame({ width: canonW, height: canonH }, layer, byId);
  const corner = (sx: number, sy: number) => ({
    x: f.cx + f.ux.x * sx * f.hx + f.uy.x * sy * f.hy,
    y: f.cy + f.ux.y * sx * f.hx + f.uy.y * sy * f.hy,
  });
  const pts = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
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

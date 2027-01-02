import {
  cutoutInsetsOf,
  cutoutInsetsVersion,
  cutoutMask,
  cutoutsAbove,
  setCutoutInsets,
  subscribeCutoutInsets,
  type CutoutInsets,
} from './composeCutout';
import { compareByOrder } from '@vspark/shared/orderKeys';
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useSelectionStore } from '../../store/selectionStore';
import { useOverridesStore } from '../../store/overridesStore';
import { useSceneNode, sceneNodesNow } from '../../mesh/nodes';
import { useMediaFollower, useMediaPlayback } from './mediaFollower';
import { useElementSink, useMediaAudible } from '../../audio/output';
import { ChromaVideoCanvas } from './ChromaVideoCanvas';
import { readChroma } from './videoFx';
import type { ComposeLayerOverride } from '../../store/overridesStore';
import type { RuntimeOverrideMap } from '../../store/editorTypes';
import type { ComposeLayerRecord, AssetFile } from '../../api/client';
import { frameLookOf } from './composeFrame';
import {
  FRAME_LOOK_IDS,
  canHaveFrame,
  type LookRef,
} from '@vspark/shared/looks';
import { drawnElementFrame } from './elementFrame';
import { imageFitSize, imageLookRef, textLookRef } from '@vspark/shared/looks';
import {
  colourChoiceOf,
  ElementColours,
  InheritColours,
  ReportPicture,
  SourcePictures,
  useReportPicture,
} from '../looks/colourSets';
import { LookView, useLookCode } from '../looks/LookView';
import { useLooks } from '../../mesh/looks';
import { opacityFor, visibilityOf } from './elementVisibility';
import { anchorCss } from './composeAnchor';
import DOMPurify from 'dompurify';
import { TEXT_SANITIZE_OPTS } from '../../lib/textSanitize';
import { CameraCanvas } from './CameraCanvas';
import { Camera } from 'lucide-react';
import { effectiveGeometry, layerVisible } from './composeGeometry';
import {
  compileTemplate,
  ElementStateContext,
  FeedContent,
  FeedErrorBoundary,
  useElementState,
} from '../../lib/feedTemplate';
import { useComposeLayers, useComposeScenes } from '../../mesh/compose';
import { useWithSpawns } from '../../mesh/spawns';
import {
  useFeedFields,
  useRuntimeOverrides,
  useVisibleOverrides,
} from '../../mesh/runtime';
import { compositeOf, useFeedDemo } from '../../mesh/composites';
import type { WidgetStates } from '@vspark/shared/composites';
import { useAssetUrl } from '../../mesh/assets';
import { inScene, parentElementId, parentIdOf, rootsIn } from '../../mesh/tree';
import { projectIdOf } from '../../mesh/docs';
import { groupLayerOf } from './composeHitTest';

interface ComposeLayerStackProps {
  layers: ComposeLayerRecord[];
  assets: AssetFile[];
  /** Editor vs viewer. Both render the same passive DOM (editor input goes
   *  through ComposeEventCapture); the only behavioural difference is media
   *  audibility — video layers are audible in the viewer, but muted in the
   *  editor unless audio preview is enabled. Defaults to 'editor'. */
  mode?: 'editor' | 'viewer';
  /** Chain of compose-scene ids currently being rendered (outermost first).
   *  Used by scene_include layers to refuse rendering a scene that's already an
   *  ancestor, preventing infinite recursion. */
  includeChain?: string[];
}

function resolveAssetUrl(
  layer: ComposeLayerRecord,
  assets: AssetFile[]
): string | null {
  if (!layer.assetId) return null;
  const a = assets.find((x) => x.id === layer.assetId);
  return a?.url ?? null;
}

/** Resolve a numeric layer field to a CSS length string, honoring a per-field
 *  unit flag in config ('%' → percentage of the compose container, else px). */
function cssLen(
  value: number,
  config: Record<string, unknown>,
  unitKey: string
): string {
  return config[unitKey] === '%' ? `${value}%` : `${value}px`;
}

/** Whether the enclosing layers (parent layers, and the layers including this
 *  compose scene) are all shown. A layer inside a hidden one is not shown
 *  either; a camera_view uses it to pause its render loop. Hit-testing applies
 *  the same rule outside React (composeHitTest `layerShownNow`). */
const LayerShownContext = createContext(true);

function layerStyle(
  layer: ComposeLayerRecord,
  clipOverride?: ComposeLayerOverride,
  runtimeOverride?: RuntimeOverrideMap
): CSSProperties {
  // Resolution order per paramPath: track-clip override > runtime override > base
  // (composeGeometry, shared with hit-testing, the selection overlay and
  // send-to-3D).
  const { x, y, rotation, width, height, opacity } = effectiveGeometry(
    layer,
    clipOverride,
    runtimeOverride
  );

  const cfg = layer.config;
  const blendMode =
    typeof cfg.blendMode === 'string' && cfg.blendMode !== 'normal'
      ? (cfg.blendMode as CSSProperties['mixBlendMode'])
      : undefined;
  const visible = layerVisible(layer, runtimeOverride?.['visible']);
  const style: CSSProperties = {
    position: 'absolute',
    width: cssLen(width, cfg, 'widthUnit'),
    height: cssLen(height, cfg, 'heightUnit'),
    transform: rotation ? `rotate(${rotation}deg)` : undefined,
    transformOrigin: 'center center',
    // 'inherit', not 'visible': an explicit `visible` would override a hidden
    // parent layer (a group, or the layer including this compose scene), so
    // its children would still show.
    visibility: visible ? 'inherit' : 'hidden',
    opacity,
    mixBlendMode: blendMode,
    // Containers no longer clip their children by default — a group can hold
    // children that extend past its own box. Opt back into cropping per-layer
    // via `config.clipContents` (e.g. a framed image window).
    overflow: cfg.clipContents === true ? 'hidden' : 'visible',
  };
  Object.assign(
    style,
    anchorCss(
      'h',
      layer.anchorH,
      cssLen(x, cfg, 'xUnit'),
      style.width as string
    ),
    anchorCss(
      'v',
      layer.anchorV,
      cssLen(y, cfg, 'yUnit'),
      style.height as string
    )
  );
  return style;
}

/** The compose stage's canonical size as a "WxH" string. The camera_view's R3F
 *  Canvas is keyed on this so it remounts (re-measures its drawing buffer) when
 *  the scene resolution changes — react-use-measure doesn't reliably re-measure
 *  a Canvas that lives inside the CSS transform-scaled stage. Resolution changes
 *  are rare + deliberate, so the brief re-init is acceptable. */
export const ComposeStageSizeContext = createContext('');

function CameraViewLayer({
  layer,
  mode,
}: {
  layer: ComposeLayerRecord;
  mode: 'editor' | 'viewer';
}) {
  const { t } = useTranslation('compose');
  const stageSizeKey = useContext(ComposeStageSizeContext);
  // Shown when this layer and every layer enclosing it are (LayerView).
  const shown = useContext(LayerShownContext);
  // Watch the ONE camera node this layer renders through, rather than the whole
  // `nodes` array: subscribing to the slice re-rendered every camera view (each
  // of which owns a Three.js canvas) whenever any node anywhere changed.
  const cam = useSceneNode(layer.cameraNodeId);
  if (!cam) {
    // Editor-only, like Placeholder: the output shows nothing.
    if (mode === 'viewer') return null;
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          background: '#111',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#666',
          fontSize: 12,
          pointerEvents: 'none',
          border: '1px dashed #333',
        }}
      >
        <Camera size={14} style={{ marginRight: 4, verticalAlign: '-2px' }} />
        {t('stack.noCamera')}
      </div>
    );
  }
  return (
    <div style={{ width: '100%', height: '100%', pointerEvents: 'none' }}>
      <CameraCanvas
        key={stageSizeKey}
        cameraNode={cam}
        sceneId={rootsIn(sceneNodesNow())(cam)}
        composeLayerId={layer.id}
        active={shown}
        selectionGlow={mode === 'editor' ? { viewName: layer.name } : undefined}
      />
    </div>
  );
}

/** Mount another compose scene's full layer stack inside this layer's frame.
 *  Refuses to render if the target scene is already an ancestor in the include
 *  chain (cycle), showing a placeholder instead. */
function SceneIncludeLayer({
  layer,
  assets,
  includeChain,
  mode,
}: {
  layer: ComposeLayerRecord;
  assets: AssetFile[];
  includeChain: string[];
  mode: 'editor' | 'viewer';
}) {
  const { t } = useTranslation('compose');
  const targetId =
    typeof layer.config.includeSceneId === 'string'
      ? layer.config.includeSceneId
      : null;
  const projectLayers = useComposeLayers();
  const targetLayers = targetId ? inScene(projectLayers, targetId) : null;
  if (!targetId) return <Placeholder text={t('stack.noScene')} mode={mode} />;
  if (includeChain.includes(targetId)) {
    return <Placeholder text={t('stack.recursiveInclude')} mode={mode} />;
  }
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
      <InheritColours choice={colourChoiceOf(layer.config)}>
        <ComposeLayerStack
          layers={targetLayers ?? []}
          assets={assets}
          includeChain={[...includeChain, targetId]}
          mode={mode}
        />
      </InheritColours>
    </div>
  );
}

/** A compose-layer <video>. It follows the layer's shared playback state
 *  (mediaFollower.ts) — started by the backend's autoplay anchor, commands
 *  and clip event lanes — so every viewer shows the same frame. Its config
 *  sets loop / onEnd / muted / volume (a command may override the last two).
 *  Audio plays in the viewer; in the editor only when preview is on. */
function VideoLayer({
  layer,
  url,
  objectFit,
  mode,
}: {
  layer: ComposeLayerRecord;
  url: string;
  objectFit: CSSProperties['objectFit'];
  mode: 'editor' | 'viewer';
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const outputAudible = useMediaAudible(mode === 'viewer');
  const cfg = layer.config as Record<string, unknown>;
  const loop = cfg.loop !== false;
  const onEnd = (cfg.onEnd as string) ?? 'freeze';
  const playback = useMediaPlayback(layer.id);
  const muted = playback?.muted ?? cfg.muted !== false;
  const volume =
    playback?.volume ?? (typeof cfg.volume === 'number' ? cfg.volume : 1);
  // A collection video swapped in by a command plays instead, once.
  const swapUrl = useAssetUrl(playback?.sourceAssetId);
  const src = swapUrl ?? url;
  const { stopped, ended } = useMediaFollower(ref, playback, loop, src);
  const hidden = onEnd === 'hide' && (stopped || ended);

  // Audibility + volume.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const audible = outputAudible && !muted;
    el.muted = !audible;
    el.volume = Math.max(0, Math.min(1, volume));
  }, [outputAudible, muted, volume, src]);
  useElementSink(ref, src);

  const chroma = readChroma(cfg.chromaKey as Record<string, unknown>);

  return (
    <>
      <video
        ref={ref}
        src={src}
        // Playing, position and looping follow the shared playback state
        // (useMediaFollower); the attribute only makes a loop gapless.
        loop={loop && !swapUrl}
        muted
        playsInline
        crossOrigin="anonymous"
        style={{
          width: '100%',
          height: '100%',
          objectFit,
          // While keying, the <video> is the off-screen source for the canvas.
          display: chroma.enabled ? 'none' : 'block',
          // 'inherit', not 'visible': an explicit `visible` on a child
          // overrides the layer's own `visibility: hidden`, so a hidden layer
          // would still show its video's first frame.
          visibility: hidden ? 'hidden' : 'inherit',
          pointerEvents: 'none',
        }}
      />
      {chroma.enabled && !hidden && (
        <ChromaVideoCanvas
          videoRef={ref}
          chroma={chroma}
          objectFit={objectFit}
        />
      )}
    </>
  );
}

/** An audio-only compose layer: a non-visual `<audio>` element following the
 *  layer's shared playback state (mediaFollower.ts). Renders nothing visible
 *  (the layer can be `visible:false` and still play, since the stack uses
 *  `visibility:hidden`, which doesn't stop playback). Audible in the viewer;
 *  in the editor only when audio preview is on, and never if muted. */
function AudioLayer({
  layer,
  url,
  mode,
}: {
  layer: ComposeLayerRecord;
  url: string | null;
  mode: 'editor' | 'viewer';
}) {
  const { t } = useTranslation('compose');
  const ref = useRef<HTMLAudioElement | null>(null);
  const outputAudible = useMediaAudible(mode === 'viewer');
  const cfg = layer.config as Record<string, unknown>;
  const loop = cfg.loop === true;
  const playback = useMediaPlayback(layer.id);
  const muted = playback?.muted ?? cfg.muted === true;
  const volume =
    playback?.volume ?? (typeof cfg.volume === 'number' ? cfg.volume : 1);
  useMediaFollower(ref, playback, loop, url);

  // Audibility + volume.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const audible = outputAudible && !muted;
    el.muted = !audible;
    el.volume = Math.max(0, Math.min(1, volume));
  }, [outputAudible, muted, volume, url]);
  useElementSink(ref, url);

  if (!url) return <Placeholder text={t('stack.noAudio')} mode={mode} />;
  return (
    <audio
      ref={ref}
      src={url}
      loop={loop}
      crossOrigin="anonymous"
      style={{ display: 'none' }}
    />
  );
}

/** An element's content inside its frame (`config.frame`, none: a plain
 *  root). Its content may report its state (a template's `State`, a widget
 *  type's `states`): the box, frame included, then fades to the element's
 *  Visibility level for that state and carries `data-idle` / `data-changed`
 *  (on the frame's root too, for its CSS). `minOpacity`: the editor keeps a
 *  selected element visible. */
function FramedContent({
  layer,
  children,
  minOpacity = 0,
}: {
  layer: ComposeLayerRecord;
  children: ReactNode;
  minOpacity?: number;
}) {
  const looks = useLooks();
  const drawn = useMemo(() => drawnElementFrame(layer, looks), [layer, looks]);
  const frame = drawn?.frame;
  const vis = visibilityOf(layer.config);
  // The element's colour-set choice (colour sets).
  const colours = useMemo(() => colourChoiceOf(layer.config), [layer.config]);
  const { state, recent, sink } = useElementState(vis.hold);
  const target = Math.max(opacityFor(vis, state), minOpacity);
  // Fade in and out at their own speeds: the duration is picked when the
  // target moves (a running transition keeps the one it started with).
  const fade = useRef({ target, seconds: vis.fadeIn });
  if (fade.current.target !== target)
    fade.current = {
      target,
      seconds: target > fade.current.target ? vis.fadeIn : vis.fadeOut,
    };
  const rootData = useMemo(
    () => ({
      ...(state === 'idle' ? { 'data-idle': '' } : {}),
      ...(recent ? { 'data-changed': '' } : {}),
    }),
    [state, recent]
  );
  return (
    <div
      {...rootData}
      style={{
        width: '100%',
        height: '100%',
        opacity: target,
        transition: `opacity ${fade.current.seconds}s`,
      }}
    >
      <ElementStateContext.Provider value={sink}>
        <ElementColours choice={colours}>
          <LookView
            lookRef={frame}
            own={frame ?? {}}
            name={layer.name}
            lookOverride={drawn?.look}
            rootData={rootData}
          >
            {children}
          </LookView>
        </ElementColours>
      </ElementStateContext.Provider>
    </div>
  );
}

/** Where the cut-out's inside (its `[data-cutout-inside]` box) sits in its
 *  frame's root, in px of the root's own (untransformed) layout; null when
 *  it is not laid out. */
function measureInside(inside: HTMLElement, root: HTMLElement) {
  let x = 0;
  let y = 0;
  for (let e: HTMLElement = inside; e !== root; ) {
    const p = e.offsetParent as HTMLElement | null;
    if (!p || !root.contains(p)) return null;
    // offsetLeft counts from the parent's padding edge: add its border.
    x += e.offsetLeft + p.clientLeft;
    y += e.offsetTop + p.clientTop;
    e = p;
  }
  const insets: CutoutInsets = {
    top: y,
    left: x,
    right: root.offsetWidth - x - inside.offsetWidth,
    bottom: root.offsetHeight - y - inside.offsetHeight,
  };
  return insets;
}

// The boxes behind a cut-out frame's inside (the inside's ancestors up to the
// frame's root) draw no background, so the frame cannot cover its own hole.
// Only those: a title bar painted with a background keeps it.
const BEHIND = 'data-cutout-behind';
const BEHIND_CSS = `[${BEHIND}] { background: transparent !important; }`;

/** A cut-out's frame: measures where the frame's inside is, so the hole is
 *  only that (composeCutout), and keeps the boxes behind it see-through. */
function CutoutFrame({
  layer,
  children,
  minOpacity,
}: {
  layer: ComposeLayerRecord;
  children: ReactNode;
  minOpacity?: number;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const owner = useRef({}).current;
  const framed = !!drawnElementFrame(layer, useLooks());
  const id = layer.id;

  const measure = () => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const inside = wrap.querySelector<HTMLElement>('[data-cutout-inside]');
    const root = inside?.closest<HTMLElement>('[data-look-scope]') ?? null;
    const chain = new Set<Element>();
    if (framed && inside && root && wrap.contains(root)) {
      for (let e = inside.parentElement; e; e = e.parentElement) {
        chain.add(e);
        if (e === root) break;
      }
      const insets = measureInside(inside, root);
      if (insets) setCutoutInsets(id, insets, owner);
    } else {
      setCutoutInsets(id, null, owner);
    }
    for (const el of Array.from(wrap.querySelectorAll(`[${BEHIND}]`)))
      if (!chain.has(el)) el.removeAttribute(BEHIND);
    for (const el of chain)
      if (!el.hasAttribute(BEHIND)) el.setAttribute(BEHIND, '');
  };
  const measureRef = useRef(measure);
  measureRef.current = measure;

  // Every render (the look or the box may have changed)…
  useLayoutEffect(() => measureRef.current());
  // …and whenever the frame's boxes resize or its template re-renders.
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const run = () => measureRef.current();
    const ro = new ResizeObserver(run);
    const observe = () => {
      ro.disconnect();
      const inside = wrap.querySelector('[data-cutout-inside]');
      const root = inside?.closest('[data-look-scope]');
      if (inside) ro.observe(inside);
      if (root) ro.observe(root);
    };
    observe();
    const mo = new MutationObserver(() => {
      observe();
      run();
    });
    mo.observe(wrap, { childList: true, subtree: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
      setCutoutInsets(id, null, owner);
    };
  }, [id, owner]);

  return (
    <div ref={wrapRef} style={{ display: 'contents' }}>
      <style>{BEHIND_CSS}</style>
      <FramedContent layer={layer} minOpacity={minOpacity}>
        {children}
      </FramedContent>
    </div>
  );
}

function LayerContent({
  layer,
  assets,
  includeChain,
  mode,
}: {
  layer: ComposeLayerRecord;
  assets: AssetFile[];
  includeChain: string[];
  mode: 'editor' | 'viewer';
}) {
  const { t } = useTranslation('compose');
  if (layer.kind === 'camera_view') {
    return <CameraViewLayer layer={layer} mode={mode} />;
  }
  if (layer.kind === 'scene_include') {
    return (
      <SceneIncludeLayer
        layer={layer}
        assets={assets}
        includeChain={includeChain}
        mode={mode}
      />
    );
  }
  if (layer.kind === 'group' || layer.kind === 'compose_scene') {
    return null;
  }
  const objectFit =
    (layer.config.objectFit as CSSProperties['objectFit']) ?? 'cover';
  if (layer.kind === 'image') {
    const url = resolveAssetUrl(layer, assets);
    if (!url) return <Placeholder text={t('stack.noImage')} mode={mode} />;
    const img = (
      <img
        src={url}
        alt=""
        draggable={false}
        style={{
          width: '100%',
          height: '100%',
          objectFit,
          display: 'block',
          pointerEvents: 'none',
        }}
      />
    );
    const lookRef = imageLookRef(layer.config);
    const report = <ReportPicture src={url} />;
    if (!lookRef)
      return (
        <>
          {report}
          {img}
        </>
      );
    // The look gets the image itself (`--image`) and its fit, so it can use
    // the image as a mask or background.
    return (
      <LookView
        lookRef={lookRef}
        own={{
          template: layer.config.template as string | undefined,
          css: layer.config.css as string | undefined,
        }}
        name={layer.name}
        style={
          {
            '--image': `url(${JSON.stringify(url)})`,
            '--image-size': imageFitSize(objectFit),
          } as CSSProperties
        }
      >
        {report}
        {img}
      </LookView>
    );
  }
  if (layer.kind === 'video') {
    const url = resolveAssetUrl(layer, assets);
    if (!url) return <Placeholder text={t('stack.noVideo')} mode={mode} />;
    return (
      <VideoLayer layer={layer} url={url} objectFit={objectFit} mode={mode} />
    );
  }
  if (layer.kind === 'audio') {
    const url = resolveAssetUrl(layer, assets);
    return <AudioLayer layer={layer} url={url} mode={mode} />;
  }
  if (layer.kind === 'text') {
    return <TextLayer layer={layer} />;
  }
  if (layer.kind === 'feed') {
    return <FeedLayer layer={layer} mode={mode} />;
  }
  if (layer.kind === 'cutout') {
    // Nothing of its own: the layers below are see-through here. The box
    // fills the frame's inside, where CutoutFrame measures the hole; the
    // editor outlines it so it can be found.
    return (
      <div
        data-cutout-inside=""
        style={{
          width: '100%',
          height: '100%',
          boxSizing: 'border-box',
          ...(mode === 'editor'
            ? { border: '2px dashed rgba(160, 160, 160, 0.8)' }
            : {}),
          pointerEvents: 'none',
        }}
      />
    );
  }
  if (layer.kind === 'frame') {
    const { ref, own } = frameLookOf(layer);
    // The 9-slice look without its image draws nothing: show the placeholder.
    if (ref.id === FRAME_LOOK_IDS.image && !ref.vars?.image)
      return <Placeholder text={t('stack.noFrameImage')} mode={mode} />;
    return <LookView lookRef={ref} own={own} name={layer.name} />;
  }
  const url = (layer.config.url as string | undefined) ?? '';
  if (!url) return <Placeholder text={t('stack.noUrl')} mode={mode} />;
  // Iframes swallow pointer events, so they stay pointer-events:none in every
  // mode: the editor needs selection to work, and the streamed output is
  // view-only. `allow="autoplay"` lets embedded overlays (alerts, widgets) play
  // sound/video without a user gesture — cross-origin frames need it delegated.
  return (
    <iframe
      src={url}
      allow="autoplay"
      sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
      style={{
        width: '100%',
        height: '100%',
        border: 'none',
        display: 'block',
        pointerEvents: 'none',
      }}
      title={layer.name}
    />
  );
}

/** Text compose layer. Content is taken from `layer.config.content`, overridden
 *  by the runtime override `text.content` when a graph node has written one.
 *  When `config.allowHtml`, the content is DOMPurified and rendered as HTML
 *  (curated allow-list: inline formatting + emote-friendly img tags); otherwise
 *  it's rendered as plain text. */
function TextLayer({ layer }: { layer: ComposeLayerRecord }) {
  const overrideValue = useRuntimeOverrides('compose_layer', layer.id)?.[
    'text.content'
  ];
  const overrideContent =
    typeof overrideValue === 'string' ? overrideValue : undefined;
  const cfg = layer.config as {
    content?: string;
    fontFamily?: string;
    fontSize?: number;
    fontSizeUnit?: string;
    color?: string;
    weight?: number | string;
    align?: 'left' | 'center' | 'right';
    allowHtml?: boolean;
    template?: string;
    css?: string;
  };
  // A text look (themes plan phase 7) sets font, colour and weight on its
  // root, the element's own fields as its values; the text inherits them.
  const lookRef = useMemo(() => textLookRef(layer.config), [layer.config]);
  // '%' sizes the text in percent of the layer's own height (container query
  // units against a wrapper), so it scales when the layer — or the group it
  // is sized in percent of — is resized.
  const relative = cfg.fontSizeUnit === '%';
  const size = typeof cfg.fontSize === 'number' ? cfg.fontSize : null;
  const content = overrideContent ?? cfg.content ?? '';
  const style: CSSProperties = {
    width: '100%',
    height: '100%',
    ...(lookRef
      ? {}
      : {
          fontFamily: cfg.fontFamily ?? 'inherit',
          color: cfg.color ?? '#ffffff',
          fontWeight: cfg.weight ?? 'normal',
        }),
    fontSize: size === null ? 16 : relative ? `${size}cqh` : `${size}px`,
    textAlign: cfg.align ?? 'left',
    pointerEvents: 'none',
    display: 'flex',
    alignItems: 'center',
    justifyContent:
      cfg.align === 'center'
        ? 'center'
        : cfg.align === 'right'
          ? 'flex-end'
          : 'flex-start',
    wordBreak: 'break-word',
    overflow: 'hidden',
  };
  const inner = cfg.allowHtml ? (
    <div
      style={style}
      dangerouslySetInnerHTML={{
        __html: DOMPurify.sanitize(content, TEXT_SANITIZE_OPTS),
      }}
    />
  ) : (
    <div style={style}>{content}</div>
  );
  const styled = lookRef ? (
    <LookView
      lookRef={lookRef}
      own={{ template: cfg.template, css: cfg.css }}
      name={layer.name}
    >
      {inner}
    </LookView>
  ) : (
    inner
  );
  if (!relative) return styled;
  return <div style={TEXT_CONTAINER}>{styled}</div>;
}

/** The query container a '%' font size measures against: the layer's box. */
const TEXT_CONTAINER: CSSProperties = {
  width: '100%',
  height: '100%',
  containerType: 'size',
  pointerEvents: 'none',
};

/** A widget type's `states` (its default say on idle / changed) reported
 *  to the element from the fields its feed draws; a look's own `State`
 *  replaces each part (useElementState). The first fields seen are no
 *  change. */
function useWidgetStates(
  states: WidgetStates | undefined,
  fields: Record<string, unknown>
) {
  const sink = useContext(ElementStateContext);
  const owner = useRef({}).current;
  const before = useRef<Record<string, unknown> | null>(null);
  const idleOf = states?.idle;
  const changedOf = states?.changed;
  useLayoutEffect(() => {
    if (!sink) return;
    let idle: boolean | null = null;
    try {
      idle = idleOf ? !!idleOf(fields) : null;
    } catch {
      idle = null;
    }
    sink.setIdle(owner, idle, true);
  }, [sink, owner, idleOf, fields]);
  useLayoutEffect(() => {
    if (!sink) return;
    sink.watchChanges(owner, !!changedOf, true);
    if (!changedOf) {
      before.current = null;
      return;
    }
    const prev = before.current;
    before.current = fields;
    if (!prev || prev === fields) return;
    let hit = false;
    try {
      hit = changedOf(fields, prev);
    } catch {
      hit = false;
    }
    if (hit) sink.changed(owner);
  }, [sink, owner, changedOf, fields]);
  useLayoutEffect(
    () => () => {
      sink?.setIdle(owner, null);
      sink?.watchChanges(owner, false);
    },
    [sink, owner]
  );
}

/**
 * Generic, data-shape-independent feed/template layer. Renders the data-channel
 * fields visible to this layer — the GLOBAL scope merged with this layer's own
 * id scope (a `set_data` node optionally targets a layer/node id) — through a
 * user-authored JSX-ish (htm) template. Every field is exposed to the template
 * by its bare name (a field labeled `chat` → `${chat.map(...)}`). Because the
 * template produces real React elements with stable keys, reconciliation handles
 * per-item enter animation. Static styles live in `config.css`, injected scoped
 * to this layer via `@scope`. See dev-notes/modules/data-channels.md.
 */
function FeedLayer({
  layer,
  mode,
}: {
  layer: ComposeLayerRecord;
  mode: 'editor' | 'viewer';
}) {
  const { t } = useTranslation('compose');
  const cfg = layer.config as {
    template?: string;
    css?: string;
    look?: LookRef;
  };
  // GLOBAL ∪ this project's fields ∪ the layer's own (later wins); in the
  // editor, a composite's demo data over them when it is on.
  const fields = useFeedDemo(
    'compose_layer',
    layer,
    useFeedFields(projectIdOf(layer), layer.id),
    mode === 'editor'
  );
  // The widget type's say on idle / changed (a look's `State` replaces it).
  const def = compositeOf('compose_layer', layer)?.def;
  useWidgetStates(def?.states, fields);
  // The picture it shows, for its own colours (colour sources).
  useReportPicture(pictureOf(def, fields));
  // A widget on a look: the look's code, its values as custom properties on
  // the root and as `vars` in the template. Without one, the layer's code.
  const code = useLookCode(
    cfg.look && typeof cfg.look === 'object' ? cfg.look : undefined,
    { template: cfg.template, css: cfg.css },
    layer.name
  );
  const channels = useMemo(
    () => (cfg.look ? { ...fields, vars: code.vars } : fields),
    [fields, code.vars, cfg.look]
  );
  const template = code.template;
  const compiled = useMemo(() => compileTemplate(template), [template]);
  const rawScopeId = useId();
  const scopeId = `feed-${rawScopeId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  if (!template)
    return <Placeholder text={t('stack.emptyTemplate')} mode={mode} />;
  if (!compiled.render)
    return <Placeholder text={t('stack.templateSyntaxError')} mode={mode} />;

  const css = code.css;
  const scopedCss = css
    ? `@scope ([data-feed-scope="${scopeId}"]) {\n${css}\n}`
    : '';

  return (
    <div
      data-feed-scope={scopeId}
      {...code.data}
      style={{
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        ...code.style,
      }}
    >
      {scopedCss && <style>{scopedCss}</style>}
      <FeedErrorBoundary key={template}>
        <FeedContent render={compiled.render} channels={channels} />
      </FeedErrorBoundary>
    </div>
  );
}

/** Placeholder shown for a layer that has no asset/url configured yet. It is an
 *  editor-only affordance so an empty layer stays visible and selectable while
 *  building a scene — in viewer (streamed) mode it renders nothing, keeping the
 *  output clean. */
function Placeholder({
  text,
  mode,
}: {
  text: string;
  mode: 'editor' | 'viewer';
}) {
  if (mode === 'viewer') return null;
  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        // Grey rectangle with light-grey diagonal stripes + a light-grey outline
        // — fills the element so its dimensions are visible; label in black.
        background:
          'repeating-linear-gradient(45deg, #8f8f8f 0 10px, #a3a3a3 10px 20px)',
        border: '1px solid #cfcfcf',
        boxSizing: 'border-box',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: '#000',
        fontSize: 13,
        fontWeight: 600,
        textAlign: 'center',
        padding: 4,
        pointerEvents: 'none',
        overflow: 'hidden',
      }}
    >
      {text}
    </div>
  );
}

/** Siblings stack by DOM order (later = on top), so we render ASCENDING by
 *  orderKey: lowest first (back), highest last (front). This matches the
 *  tree, where the top row is the front-most layer. */
function orderSiblings(layers: ComposeLayerRecord[]): ComposeLayerRecord[] {
  return [...layers].sort(compareByOrder);
}

/** In the editor, a selected layer (and its container ancestors) is forced to at
 *  least this opacity so a near-invisible layer can still be seen and
 *  manipulated. Never applied in viewer mode. */
const SELECTED_MIN_OPACITY = 0.25;

function LayerView({
  layer,
  assets,
  includeChain,
  childrenByParent,
  mode,
  boostOpacityIds,
}: {
  layer: ComposeLayerRecord;
  assets: AssetFile[];
  includeChain: string[];
  childrenByParent: Map<string | null, ComposeLayerRecord[]>;
  mode: 'editor' | 'viewer';
  /** Layer ids (selected layer + its ancestors) whose opacity is floored in the
   *  editor so the selection stays visible. */
  boostOpacityIds: Set<string>;
}) {
  // Its colour-set choice: what it wears (text and frame layers; framed kinds
  // apply theirs in FramedContent) and what its children inherit.
  const colours = useMemo(() => colourChoiceOf(layer.config), [layer.config]);
  // Per-layer subscription to its track-clip override: this keeps re-renders
  // localized to layers being animated; idle layers don't re-render each rAF.
  const clipOverride = useOverridesStore(
    (s) => s.composeLayerOverrides[layer.id]
  );
  const runtimeOverride = useRuntimeOverrides('compose_layer', layer.id);
  // Child layers are nested INSIDE this layer's box, so their CSS left/top/
  // width/height (and % units) resolve against this layer's content box and
  // their rotation composes with ours — i.e. children are positioned, rotated
  // and sized relative to their parent rather than the viewport.
  const kids = orderSiblings(childrenByParent.get(layer.id) ?? []);
  const baseStyle = layerStyle(layer, clipOverride, runtimeOverride);
  const shown =
    useContext(LayerShownContext) &&
    layerVisible(layer, runtimeOverride?.['visible']);
  const style =
    mode === 'editor' && boostOpacityIds.has(layer.id)
      ? {
          ...baseStyle,
          opacity: Math.max(
            typeof baseStyle.opacity === 'number' ? baseStyle.opacity : 1,
            SELECTED_MIN_OPACITY
          ),
        }
      : baseStyle;
  // …and its Visibility level (FramedContent) likewise.
  const minOpacity =
    mode === 'editor' && boostOpacityIds.has(layer.id)
      ? SELECTED_MIN_OPACITY
      : 0;
  // Layer wrappers are passive: pointer events go to the top-level capture
  // overlay (ComposeEventCapture), which hit-tests layers analytically (see
  // composeHitTest) via data-compose-layer-id. This single-owner model removes
  // the need to route between layer wrappers, canvas, and selection chrome.
  return (
    <LayerShownContext.Provider value={shown}>
      <div
        data-compose-layer-id={layer.id}
        style={{
          ...style,
          pointerEvents: 'none',
        }}
      >
        {canHaveFrame(layer.kind) ? (
          // Framed kinds always render through the look root (empty without a
          // frame), so putting a frame on or off never remounts the content —
          // a video keeps playing. The frame is drawn inside the box.
          layer.kind === 'cutout' ? (
            <CutoutFrame layer={layer} minOpacity={minOpacity}>
              <LayerContent
                layer={layer}
                assets={assets}
                includeChain={includeChain}
                mode={mode}
              />
            </CutoutFrame>
          ) : (
            <FramedContent layer={layer} minOpacity={minOpacity}>
              <LayerContent
                layer={layer}
                assets={assets}
                includeChain={includeChain}
                mode={mode}
              />
            </FramedContent>
          )
        ) : layer.kind === 'text' || layer.kind === 'frame' ? (
          <ElementColours choice={colours}>
            <LayerContent
              layer={layer}
              assets={assets}
              includeChain={includeChain}
              mode={mode}
            />
          </ElementColours>
        ) : (
          <LayerContent
            layer={layer}
            assets={assets}
            includeChain={includeChain}
            mode={mode}
          />
        )}
        {kids.length > 0 && (
          // A group's (any element's) colour set is what is inside it uses.
          <InheritColours choice={colours}>
            <Siblings
              list={kids}
              assets={assets}
              includeChain={includeChain}
              childrenByParent={childrenByParent}
              mode={mode}
              boostOpacityIds={boostOpacityIds}
            />
          </InheritColours>
        )}
      </div>
    </LayerShownContext.Provider>
  );
}

/** A sibling list, back to front. Each layer sits in a host filling the
 *  parent's box, which masks it where cut-outs above it are (composeCutout). */
function Siblings({
  list,
  ...rest
}: {
  list: ComposeLayerRecord[];
  assets: AssetFile[];
  includeChain: string[];
  childrenByParent: Map<string | null, ComposeLayerRecord[]>;
  mode: 'editor' | 'viewer';
  boostOpacityIds: Set<string>;
}) {
  const visibleOverrides = useVisibleOverrides('compose_layer');
  const above = cutoutsAbove(list, visibleOverrides);
  // Re-render when a framed cut-out's measured inside changes.
  useSyncExternalStore(subscribeCutoutInsets, cutoutInsetsVersion);
  return (
    <>
      {list.map((k, i) => (
        <div
          key={k.id}
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            ...cutoutMask(above[i], cutoutInsetsOf),
          }}
        >
          <LayerView layer={k} {...rest} />
        </div>
      ))}
    </>
  );
}

export function ComposeLayerStack({
  layers: docs,
  assets,
  includeChain = [],
  mode = 'editor',
}: ComposeLayerStackProps) {
  // Spawned copies of these layers are drawn with them (mesh/spawns.ts).
  const layers = useWithSpawns('compose_layer', docs);
  // Build the parent→children map for hierarchical rendering. A layer roots the
  // stack when it has no parent OR its parent isn't part of this layer set
  // (e.g. the parent is the compose_scene row, or a dangling/cross-scene
  // parent) — so it can never be orphaned out of the render entirely. This
  // mirrors ComposeTree's nesting logic. `group` layers stay in the map as
  // transparent container boxes; only the compose_scene root is excluded.
  const present = new Set(
    layers.filter((l) => l.kind !== 'compose_scene').map((l) => l.id)
  );
  const childrenByParent = new Map<string | null, ComposeLayerRecord[]>();
  for (const l of layers) {
    if (l.kind === 'compose_scene') continue;
    const up = parentElementId(l);
    const key = up && present.has(up) ? up : null;
    if (!childrenByParent.has(key)) childrenByParent.set(key, []);
    childrenByParent.get(key)!.push(l);
  }
  const roots = orderSiblings(childrenByParent.get(null) ?? []);

  // Editor-only: floor the opacity of the selected layer and its container
  // whole branch (top-level ancestor + its entire subtree) so a near-invisible
  // selection — and everything grouped with it — stays visible while editing.
  const selectedId = useSelectionStore((s) => s.selectedComposeLayerId);
  const boostOpacityIds = useMemo(() => {
    const ids = new Set<string>();
    if (mode !== 'editor' || !selectedId) return ids;
    const byId = new Map(layers.map((l) => [l.id, l]));
    // Walk up to the branch root (the top-level layer of the tree this item
    // sits on — its parent is the scene or not part of the rendered set).
    let root = byId.get(selectedId);
    const upGuard = new Set<string>();
    while (root && !upGuard.has(root.id)) {
      upGuard.add(root.id);
      const up = groupLayerOf(root, byId);
      if (!up) break;
      root = up;
    }
    if (!root) return ids;
    // Collect the root's entire subtree (the whole branch).
    const childrenBy = new Map<string, ComposeLayerRecord[]>();
    for (const l of layers) {
      const key = parentIdOf(l);
      if (!childrenBy.has(key)) childrenBy.set(key, []);
      childrenBy.get(key)!.push(l);
    }
    const stack = [root.id];
    while (stack.length) {
      const id = stack.pop()!;
      if (ids.has(id)) continue;
      ids.add(id);
      for (const c of childrenBy.get(id) ?? []) stack.push(c.id);
    }
    return ids;
  }, [layers, selectedId, mode]);

  const sceneId =
    layers.find((l) => l.kind === 'compose_scene')?.id ??
    (layers[0] && rootsIn(layers)(layers[0]));
  const sceneRow = useComposeScenes().find((l) => l.id === sceneId);
  const sceneColours = useMemo(
    () => colourChoiceOf(sceneRow?.config),
    [sceneRow?.config]
  );
  const siblings = (
    <Siblings
      list={roots}
      assets={assets}
      includeChain={includeChain}
      childrenByParent={childrenByParent}
      mode={mode}
      boostOpacityIds={boostOpacityIds}
    />
  );
  // The container stays pointer-transparent so empty space falls through to the
  // parent viewport (click-to-deselect). Individual layer wrappers re-enable
  // pointer events on their own bounds. Selection chrome lives on a separate
  // ComposeSelectionOverlay above this stack.
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 0,
        pointerEvents: 'none',
      }}
    >
      {/* The scene's colour set (an included scene without one inherits
          the including scene's). */}
      <SourcePictures projectId={projectIdOf(sceneRow ?? layers[0])}>
        <InheritColours choice={sceneColours}>{siblings}</InheritColours>
      </SourcePictures>
    </div>
  );
}

/** The picture a widget's feed fields show (its type's `picture`). */
function pictureOf(
  def: { picture?: (f: Record<string, unknown>) => unknown } | undefined,
  fields: Record<string, unknown>
): string | null {
  try {
    const v = def?.picture?.(fields);
    return typeof v === 'string' && v ? v : null;
  } catch {
    return null;
  }
}

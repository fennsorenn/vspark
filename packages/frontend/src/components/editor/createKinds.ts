import { useEditorStore, type StageObject } from '../../store/editorStore';
import i18n from 'i18next';
import { notifyError } from '../../lib/notify';
import { commitNodeCreate } from '../../mesh/writes';
import { commitLayerCreate, commitLayerPath } from '../../mesh/layerWrites';
import { createRemoteChild } from '../../sync/remoteEdit';
import type { AssetFile, ComposeLayerKind } from '../../api/client';
import { PARTICLE_DEFAULTS } from '../../particleUtils';
import {
  FEED_DEFAULT_TEMPLATE,
  FEED_DEFAULT_CSS,
} from '../../lib/feedTemplate';
import {
  AudioLines,
  Baseline,
  Box,
  Camera,
  Drama,
  Film,
  Folder,
  Globe,
  Image,
  Layers,
  Lightbulb,
  PersonStanding,
  Rss,
  Shapes,
  Sparkles,
  Sun,
  SunMedium,
  Type,
  Volume2,
  type LucideIcon,
  Frame,
  SquareDashed,
} from 'lucide-react';
import {
  FRAME_LOOK_IDS,
  defaultLookFor,
  initialImageLook,
  initialTextLook,
} from '@vspark/shared/looks';
import { initialFrame } from './elementFrame';
import { applyFrameImage as applyFrameImageTo } from './composeFrame';
import { looksNow, themesNow } from '../../mesh/looks';
import { composeLayersNow, composeScenesNow } from '../../mesh/compose';
import { sceneContentRoot, sceneNodesNow } from '../../mesh/nodes';

// ---------------------------------------------------------------------------
// Shared registry of the node + compose-layer kinds the user can create, plus
// the creation helpers behind them. Used by the scene tree (SceneGraph), the
// compose tree (ComposeTree), and the bottom-dock "Create" palette
// (AssetManager) so all three add things the exact same way.
// ---------------------------------------------------------------------------

export interface NodeKindDef {
  /** English label; also the fallback if no translation is present. */
  label: string;
  /** Stable key into the `kinds:node.*` translation namespace. */
  i18nKey: string;
  kind: string;
  /** Only meaningful for `kind === 'light'`. */
  lightType?: string;
  /** Only meaningful for `kind === 'audio'`: 'simple' | 'directional'. */
  audioType?: string;
  icon: LucideIcon;
}

export const NODE_KIND_DEFS: NodeKindDef[] = [
  { label: 'Group', i18nKey: 'group', kind: 'group', icon: Folder },
  { label: 'Avatar', i18nKey: 'avatar', kind: 'avatar', icon: PersonStanding },
  { label: 'Model', i18nKey: 'model', kind: 'model', icon: Box },
  { label: 'Prop', i18nKey: 'prop', kind: 'prop', icon: Shapes },
  {
    label: 'Point Light',
    i18nKey: 'light_point',
    kind: 'light',
    lightType: 'point',
    icon: Lightbulb,
  },
  {
    label: 'Directional Light',
    i18nKey: 'light_directional',
    kind: 'light',
    lightType: 'directional',
    icon: SunMedium,
  },
  { label: 'Camera', i18nKey: 'camera', kind: 'camera', icon: Camera },
  {
    label: 'Light Rays',
    i18nKey: 'godray_caster',
    kind: 'godray_caster',
    icon: Sun,
  },
  { label: 'Particle', i18nKey: 'particle', kind: 'particle', icon: Sparkles },
  { label: 'Billboard', i18nKey: 'billboard', kind: 'billboard', icon: Image },
  { label: 'Video', i18nKey: 'video', kind: 'video', icon: Film },
  {
    label: 'Audio (Simple)',
    i18nKey: 'audio_simple',
    kind: 'audio',
    audioType: 'simple',
    icon: Volume2,
  },
  {
    label: 'Audio (Spatial)',
    i18nKey: 'audio_directional',
    kind: 'audio',
    audioType: 'directional',
    icon: AudioLines,
  },
  {
    label: 'Plain Text',
    i18nKey: 'text_troika',
    kind: 'text_troika',
    icon: Type,
  },
  {
    label: 'Rich Text',
    i18nKey: 'text_canvas',
    kind: 'text_canvas',
    icon: Baseline,
  },
  {
    label: 'Feed (3D data overlay)',
    i18nKey: 'feed',
    kind: 'feed',
    icon: Rss,
  },
  { label: 'Live2D Avatar', i18nKey: 'live2d', kind: 'live2d', icon: Drama },
];

/** Default `components.live2d` bag for a Live2D scene node. */
export const LIVE2D_DEFAULTS = {
  type: 'live2d',
  modelUrl: null as string | null,
  scale: 1,
  width: 2,
  height: 2,
  facing: 'screen' as 'screen' | 'world',
  autoBlink: true,
  autoBreath: true,
  // Live2D param id → override of the default blendshape map (see live2dParamMap.ts).
  paramMap: {} as Record<string, unknown>,
};

const DEFAULT_COMPONENTS = {
  transform: {
    type: 'transform',
    x: 0,
    y: 0,
    z: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    sx: 1,
    sy: 1,
    sz: 1,
  },
};

/** Whether a component kind (by its `applicableTo` list) can attach to a node
 *  of the given kind. Empty / `'any'` means universally applicable. */
export function behaviorCompatibleWith(
  applicableTo: string[],
  nodeKind: string
): boolean {
  return (
    applicableTo.length === 0 ||
    applicableTo.includes('any') ||
    applicableTo.includes(nodeKind)
  );
}

/** Return `base`, or `base 2` / `base 3` / … if `base` (or a lower number) is
 *  already present in `taken`. Used to give freshly created entities a unique
 *  default name without prompting. */
export function uniqueName(base: string, taken: Set<string>): string {
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base} ${i}`)) i += 1;
  return `${base} ${i}`;
}

/** Default-name dedupe for a node in a given scene. */
export function nextNodeName(def: NodeKindDef, sceneId: string): string {
  const root = sceneContentRoot(sceneId);
  const taken = new Set(
    sceneNodesNow()
      .filter((n) => n.rootSceneNodeId === root)
      .map((n) => n.name)
  );
  return uniqueName(def.label, taken);
}

/** Build the default component bag for a node kind and create it via the API,
 *  inserting it into the store. Throws on failure; callers handle selection. */
export async function createSceneNode(
  sceneId: string,
  def: NodeKindDef,
  parentId: string | null,
  name: string
): Promise<StageObject> {
  const components: Record<string, unknown> = { ...DEFAULT_COMPONENTS };
  if (def.kind === 'light') {
    // Directional and spot lights shine along the node's local -Z
    // (lightAim.ts); start a new one pointing straight down.
    if (def.lightType === 'directional' || def.lightType === 'spot')
      components.transform = {
        ...DEFAULT_COMPONENTS.transform,
        rx: -Math.PI / 2,
      };
    components.light = {
      type: 'light',
      lightType: def.lightType ?? 'point',
      color: '#ffffff',
      intensity: 1,
    };
  } else if (def.kind === 'camera') {
    // New cameras default to orthographic (flat, no perspective distortion),
    // which suits 2D-style avatar framing. Switch to perspective in properties.
    components.camera = {
      type: 'camera',
      projection: 'orthographic',
      fov: 50,
      orthoSize: 2,
      near: 0.1,
      far: 1000,
    };
  } else if (def.kind === 'particle') {
    components.particle = { ...PARTICLE_DEFAULTS };
  } else if (def.kind === 'billboard') {
    components.billboard = {
      type: 'billboard',
      facing: 'world',
      backface: 'mirror',
      width: 1,
      height: 1,
      alpha: 1,
      textureUrl: null,
    };
  } else if (def.kind === 'video') {
    components.video = {
      type: 'video',
      assetId: null,
      sourceUrl: null,
      facing: 'world',
      backface: 'none',
      width: 1.6,
      height: 0.9,
      alpha: 1,
      autoplay: true,
      loop: true,
      onEnd: 'freeze',
      muted: true,
      volume: 1,
    };
  } else if (def.kind === 'audio') {
    components.audio = {
      type: 'audio',
      audioType: def.audioType ?? 'simple',
      assetId: null,
      sourceUrl: null,
      autoplay: true,
      loop: false,
      onEnd: 'stop',
      volume: 1,
      fadeTime: 0,
      refDistance: 1,
      rolloffFactor: 1,
      maxDistance: 100,
      coneInnerAngle: 360,
      coneOuterAngle: 360,
      coneOuterGain: 0,
    };
  } else if (def.kind === 'text_troika') {
    components.text = {
      type: 'text',
      content: 'Text',
      fontSize: 0.2,
      color: '#ffffff',
      anchorX: 'center',
      anchorY: 'middle',
      maxWidth: 0,
      billboard: true,
      // Match the BillboardNode facing controls so the user gets one
      // consistent set of options for "what direction is this thing looking".
      facing: 'screen' as 'screen' | 'world',
    };
  } else if (def.kind === 'text_canvas') {
    components.text = {
      type: 'text',
      content: 'Text',
      fontSize: 48,
      color: '#ffffff',
      padding: 16,
      width: 2,
      height: 0.5,
      allowHtml: false,
      billboard: true,
      facing: 'screen' as 'screen' | 'world',
    };
  }
  // 3D text starts with the theme's text look; its colour then follows it.
  if (def.kind === 'text_troika' || def.kind === 'text_canvas') {
    const look = initialTextLook(themesNow());
    const text = components.text as Record<string, unknown>;
    if (look) {
      text.look = look;
      delete text.color;
    }
  }
  if (def.kind === 'live2d') {
    components.live2d = { ...LIVE2D_DEFAULTS };
  } else if (def.kind === 'feed') {
    components.feed = {
      type: 'feed',
      template: FEED_DEFAULT_TEMPLATE,
      css: FEED_DEFAULT_CSS,
      width: 2,
      height: 1.2,
      padding: 16,
      fontSize: 28,
      color: '#ffffff',
      billboard: true,
    };
  }

  // If the parent is a writable *remote* node, this is a create on a shared
  // object: route it to the owner (Phase 6) instead of our local REST API.
  const parent = parentId
    ? sceneNodesNow().find((n) => n.id === parentId)
    : null;
  if (parent) {
    const remoteNode = createRemoteChild(parent, def.kind, name, components);
    if (remoteNode) return remoteNode;
  }

  return commitNodeCreate(sceneId, {
    parentId,
    name,
    kind: def.kind,
    filePath: null,
    components,
  });
}

// ---------------------------------------------------------------------------
// Creating nodes from asset files (shared by the asset cards + drag-and-drop)
// ---------------------------------------------------------------------------

/** Add a model/avatar asset to a scene as an avatar (VRM) or model node. */
export async function createNodeFromModelAsset(
  asset: AssetFile,
  sceneId: string,
  parentId: string | null = null
): Promise<StageObject> {
  const ext = asset.name.split('.').pop()?.toLowerCase();
  const kind = ext === 'vrm' ? 'avatar' : 'model';
  return commitNodeCreate(sceneId, {
    parentId,
    name: asset.name,
    kind,
    filePath: asset.url,
    components: { ...DEFAULT_COMPONENTS },
  });
}

/** Add a Live2D bundle asset (its *.model3.json manifest) to a scene as a
 *  `live2d` avatar node pointed at the manifest url. */
export async function createNodeFromLive2dAsset(
  asset: AssetFile,
  sceneId: string,
  parentId: string | null = null
): Promise<StageObject> {
  return commitNodeCreate(sceneId, {
    parentId,
    name: asset.name,
    kind: 'live2d',
    filePath: asset.url,
    components: {
      ...DEFAULT_COMPONENTS,
      live2d: { ...LIVE2D_DEFAULTS, modelUrl: asset.url },
    },
  });
}

/** Add an image asset to a scene as a billboard node textured with it. */
export async function createBillboardFromImageAsset(
  asset: AssetFile,
  sceneId: string,
  parentId: string | null = null
): Promise<StageObject> {
  return commitNodeCreate(sceneId, {
    parentId,
    name: asset.name,
    kind: 'billboard',
    filePath: asset.url,
    components: {
      ...DEFAULT_COMPONENTS,
      billboard: {
        facing: 'world',
        backface: 'mirror',
        width: 1,
        height: 1,
        alpha: 1,
        textureUrl: asset.url,
      },
    },
  });
}

// ---------------------------------------------------------------------------
// Compose layers
// ---------------------------------------------------------------------------

export interface LayerKindDef {
  kind: ComposeLayerKind;
  label: string;
  icon: LucideIcon;
}

// Layer kinds the user can add inside a compose scene.
export const LAYER_KIND_DEFS: LayerKindDef[] = [
  { kind: 'camera_view', label: 'Camera View', icon: Camera },
  { kind: 'scene_include', label: 'Include Scene', icon: Layers },
  { kind: 'image', label: 'Image', icon: Image },
  { kind: 'video', label: 'Video', icon: Film },
  { kind: 'audio', label: 'Audio', icon: Volume2 },
  { kind: 'browser', label: 'Browser', icon: Globe },
  { kind: 'text', label: 'Text', icon: Type },
  { kind: 'feed', label: 'Feed', icon: Rss },
  { kind: 'frame', label: 'Frame', icon: Frame },
  { kind: 'cutout', label: 'Cut-out', icon: SquareDashed },
  { kind: 'group', label: 'Group', icon: Folder },
];

/** Create a compose layer of the given kind inside a compose scene, with sane
 *  defaults, then select it. Surfaces blocking preconditions (no camera / no
 *  other scene to include) via alert and bails. */
export async function createLayer(
  composeSceneId: string,
  kind: ComposeLayerKind,
  parentId: string | null = null,
  opts: {
    /** Source asset of a media layer (image / video / audio). */
    assetId?: string;
    /** Base name; made unique within the compose scene. */
    name?: string;
    /** Top-left position in the parent's px (anchored top-left). */
    at?: { x: number; y: number };
    /** Without the kind's default frame (Alt held on drop). */
    noFrame?: boolean;
  } = {}
): Promise<void> {
  const baseName = opts.name
    ? opts.name
    : kind === 'camera_view'
      ? 'Camera View'
      : kind === 'scene_include'
        ? 'Included Scene'
        : kind[0].toUpperCase() + kind.slice(1) + ' Layer';

  // Camera views default to the first available camera; reassign in properties.
  let cameraNodeId: string | null = null;
  if (kind === 'camera_view') {
    const cameras = sceneNodesNow().filter((n) => n.kind === 'camera');
    if (cameras.length === 0) {
      notifyError(i18n.t('compose:tree.errors.noCameras'));
      return;
    }
    cameraNodeId = cameras[0].id;
  }

  const config: Record<string, unknown> =
    kind === 'browser'
      ? { url: 'https://example.com' }
      : kind === 'feed'
        ? { template: FEED_DEFAULT_TEMPLATE, css: FEED_DEFAULT_CSS }
        : kind === 'video'
          ? {
              objectFit: 'contain',
              autoplay: true,
              loop: true,
              onEnd: 'freeze',
              muted: true,
              volume: 1,
            }
          : kind === 'audio'
            ? { autoplay: false, loop: false, muted: false, volume: 1 }
            : kind === 'frame'
              ? {
                  look: {
                    id:
                      defaultLookFor('frame', themesNow(), null) ??
                      FRAME_LOOK_IDS.solid,
                    vars: {},
                  },
                }
              : {};
  if (kind === 'text') {
    const look = initialTextLook(themesNow());
    if (look) config.look = look;
  }
  // Images start with the theme's image look, if a theme names one.
  if (kind === 'image') {
    const look = initialImageLook(themesNow());
    if (look) config.look = look;
  }

  // Framed kinds start with the theme's default frame for the kind.
  const frame = initialFrame(kind, themesNow(), opts.noFrame);
  if (frame !== undefined) config.frame = frame;

  // Scene includes default to the first OTHER compose scene; reassign in
  // properties. They mount that scene's whole layer stack.
  if (kind === 'scene_include') {
    const others = composeScenesNow().filter((s) => s.id !== composeSceneId);
    if (others.length === 0) {
      notifyError(i18n.t('compose:tree.errors.noOtherScene'));
      return;
    }
    config.includeSceneId = others[0].id;
  }

  // Camera views and scene includes default to filling the whole compose frame
  // (100% × 100%).
  const fills = kind === 'camera_view' || kind === 'scene_include';
  const sizeDefaults = fills
    ? { width: 100, height: 100 }
    : ({} as { width?: number; height?: number });
  if (fills) {
    config.widthUnit = '%';
    config.heightUnit = '%';
  }

  const taken = new Set(
    composeLayersNow()
      .filter((l) => l.rootComposeSceneId === composeSceneId)
      .map((l) => l.name)
  );
  const name = uniqueName(baseName, taken);

  try {
    const created = await commitLayerCreate(composeSceneId, {
      name,
      kind,
      cameraNodeId,
      parentId,
      config,
      ...sizeDefaults,
      ...(opts.assetId ? { assetId: opts.assetId } : {}),
      ...(opts.at
        ? {
            x: Math.round(opts.at.x),
            y: Math.round(opts.at.y),
            anchorH: 'left' as const,
            anchorV: 'top' as const,
          }
        : {}),
    });
    // The created layer is already in the replica; just select it.
    useEditorStore.getState().selectComposeLayer(created.id);
  } catch (e) {
    notifyError(i18n.t('compose:tree.errors.addLayerFailed'), e);
  }
}

/** The compose layer kind that shows an asset of this kind, or null when no
 *  layer can (models, animations, …). */
export function assetLayerKind(
  assetKind: string
): 'image' | 'video' | 'audio' | null {
  return assetKind === 'image' || assetKind === 'video' || assetKind === 'audio'
    ? assetKind
    : null;
}

/** Make an image asset a frame layer's 9-slice image (and switch the frame
 *  to image mode). */
export function applyFrameImage(layerId: string, assetId: string): void {
  const layer = composeLayersNow().find((l) => l.id === layerId);
  if (layer) applyFrameImageTo(layer, assetId, looksNow());
}

/** Drop an asset from the bottom drawer onto the compose tree or preview.
 *
 *  Dropped ONTO a layer of the matching kind (an image on an image layer), it
 *  replaces that layer's asset — unless `add` (Shift held), which adds a new
 *  layer next to it instead. Dropped onto a group it becomes a child of the
 *  group; anywhere else it becomes a new layer in `parentId`'s group. Returns
 *  false when no layer can show the asset. */
export async function dropAssetIntoCompose(
  asset: { id: string; kind: string; name: string },
  composeSceneId: string,
  opts: {
    /** The layer the asset was dropped onto, if any. */
    onto?: { id: string; kind: string; parentId: string | null } | null;
    /** Group a new layer goes into when there is no `onto` layer. */
    parentId?: string | null;
    add?: boolean;
    at?: { x: number; y: number };
    /** A new layer comes without its default frame (Alt held). */
    noFrame?: boolean;
  } = {}
): Promise<boolean> {
  const kind = assetLayerKind(asset.kind);
  if (!kind) return false;
  const onto = opts.onto ?? null;
  if (onto && onto.kind === kind && !opts.add) {
    commitLayerPath(onto.id, 'assetId', asset.id);
    useEditorStore.getState().selectComposeLayer(onto.id);
    return true;
  }
  // An image dropped onto a frame becomes its 9-slice image.
  if (onto && onto.kind === 'frame' && kind === 'image' && !opts.add) {
    applyFrameImage(onto.id, asset.id);
    useEditorStore.getState().selectComposeLayer(onto.id);
    return true;
  }
  const parentId = onto
    ? onto.kind === 'group'
      ? onto.id
      : onto.parentId
    : (opts.parentId ?? null);
  await createLayer(composeSceneId, kind, parentId, {
    assetId: asset.id,
    name: asset.name,
    at: opts.at,
    noFrame: opts.noFrame,
  });
  return true;
}

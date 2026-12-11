import type { Live2dBundleReport, Live2dFileRef } from '@vspark/shared/live2d';
import { itemsOf, type IdMap } from '@vspark/shared/idMap';
import { toGraphDescriptor } from '@vspark/shared/signal';

export type { Live2dBundleReport, Live2dFileRef };

const BASE = '/api';

/** Thrown by `request()` on a non-ok response. `status` is the HTTP status so
 *  callers can branch on 404 / 503 / etc; `code` is the backend's error code.
 *  `details` carries any structured payload the backend attached — e.g. the
 *  Live2D bundle report listing which referenced files were missing. */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code: string,
    public details?: unknown
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(BASE + path, {
    headers: { 'Content-Type': 'application/json', ...init?.headers },
    ...init,
  });
  const json = await res.json().catch(() => null);
  if (!json?.ok) {
    const status = json?.error?.status ?? res.status;
    const code = json?.error?.code ?? 'UNKNOWN';
    const msg = json?.error?.message ?? `API error ${status}`;
    throw new ApiError(status, msg, code, json?.error?.details);
  }
  return json.data as T;
}

// Strip legacy absolute backend origin from stored paths so they route through the Vite proxy.
function normalizeFilePath(raw: unknown): string | null {
  if (!raw) return null;
  let s = raw as string;
  try {
    const u = new URL(s);
    // If it points to localhost (any port), keep only the path so it routes via proxy.
    if (u.hostname === 'localhost' || u.hostname === '127.0.0.1')
      s = u.pathname + u.search;
  } catch {
    /* not an absolute URL — already relative, keep as-is */
  }
  return s;
}

// snake_case → camelCase for rows coming out of SQLite
function mapNode(
  r: Record<string, unknown>,
  rootSceneNodeId?: string
): StageObject {
  const components =
    typeof r.components === 'string'
      ? JSON.parse(r.components as string)
      : (r.components ?? {});
  // Normalize any localhost URLs nested inside component blobs (e.g. animation.idleUrl)
  if (
    components.animation &&
    typeof (components.animation as Record<string, unknown>).idleUrl ===
      'string'
  ) {
    (components.animation as Record<string, unknown>).idleUrl =
      normalizeFilePath(
        (components.animation as Record<string, unknown>).idleUrl
      );
  }
  const properties =
    typeof r.properties === 'string'
      ? JSON.parse(r.properties as string)
      : (r.properties ?? {});
  return {
    id: r.id as string,
    // backend may return snake_case (from SQLite rows) or camelCase (from INSERT response)
    rootSceneNodeId: (r.root_scene_node_id ??
      r.rootSceneNodeId ??
      rootSceneNodeId ??
      '') as string,
    projectId: (r.project_id ?? r.projectId ?? '') as string,
    parentId: (r.parent_id ?? r.parentId ?? null) as string | null,
    boneAttachment: (r.bone_attachment ?? r.boneAttachment ?? null) as
      | string
      | null,
    name: r.name as string,
    kind: r.kind as string,
    filePath: normalizeFilePath(r.file_path ?? r.filePath),
    components,
    properties,
    hidden: Boolean(r.hidden),
  };
}

function mapScene(r: Record<string, unknown>): SceneItem {
  const raw = (r.runtime_settings ?? r.runtimeSettings ?? '{}') as
    | string
    | Record<string, unknown>;
  let runtimeSettings: SceneRuntimeSettings = {};
  if (typeof raw === 'string') {
    try {
      runtimeSettings = JSON.parse(raw || '{}') as SceneRuntimeSettings;
    } catch {
      /* keep default */
    }
  } else {
    runtimeSettings = raw as SceneRuntimeSettings;
  }
  return {
    id: r.id as string,
    name: r.name as string,
    runtimeSettings,
  };
}

function mapProject(r: Record<string, unknown>): Project {
  return {
    id: r.id as string,
    name: r.name as string,
    description: (r.description ?? undefined) as string | undefined,
    createdAt: (r.created_at ?? '') as string,
    updatedAt: (r.updated_at ?? '') as string,
  };
}

function mapAsset(r: Record<string, unknown>): AssetFile {
  return {
    id: r.id as string,
    projectId: (r.project_id ?? '') as string,
    name: (r.original_name ?? '') as string,
    storedPath: (r.stored_path ?? '') as string,
    url: r.stored_path as string,
    mimeType: (r.mime_type ?? '') as string,
    kind: guessAssetKind((r.original_name as string) ?? ''),
    metadata: parseAssetMetadata(r.metadata),
  };
}

/** Parse the asset_files.metadata JSON column (string|object|null) → typed. */
function parseAssetMetadata(
  raw: unknown
): import('@vspark/shared').VrmAssetMetadata | null {
  if (raw == null) return null;
  try {
    return (
      typeof raw === 'string' ? JSON.parse(raw) : raw
    ) as import('@vspark/shared').VrmAssetMetadata;
  } catch {
    return null;
  }
}

function guessAssetKind(name: string): AssetKind {
  // Live2D manifests carry a compound extension; match before the simple-ext logic.
  if (name.toLowerCase().endsWith('.model3.json')) return 'live2d';
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (['fbx', 'bvh'].includes(ext)) return 'animation';
  if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'].includes(ext))
    return 'image';
  if (['mp4', 'webm', 'mov', 'm4v', 'ogv'].includes(ext)) return 'video';
  if (['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'].includes(ext)) return 'audio';
  return 'model';
}

export interface Project {
  id: string;
  name: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SceneRuntimeSettings {
  /** Broadcast Bus tick rate in Hz. Defaults to 60 when undefined. */
  broadcastTickHz?: number;
}

export interface SceneItem {
  id: string;
  name: string;
  runtimeSettings: SceneRuntimeSettings;
}

/** Per-node free-form properties stored in scene_nodes.properties.
 *  Mirrors the shared `SceneNodeProperties` shape — kind-specific keys live here. */
export interface NodeProperties {
  /** VRM avatar: seconds to ramp between override and additive when the bus flips
   *  blend mode (e.g. on tracking loss). Default 0.5. */
  blendTransitionTime?: number;
  /** VRM avatar: seconds a tracking dropout is tolerated before the avatar is
   *  treated as untracked and falls back to idle. Pairs with
   *  `blendTransitionTime` — this is when the return starts, that is how fast it
   *  runs. Shared by every tracking source on the node. Default 2. */
  trackingGracePeriod?: number;
  /** VRM avatar: resting expression weights (expression name → 0..1) applied as a
   *  baseline each frame; live blendshape broadcasts override them per-key. */
  defaultExpressions?: Record<string, number>;
  /** VRM avatar: per-material shader/param overrides (MToon ⇄ PBR), keyed by a
   *  stable material identity. See components/editor/materialOverrides.ts. */
  materialOverrides?: import('../components/editor/materialOverrides').MaterialOverrides;
  /** Avatar animation config. `idle` is the content-addressed resting loop
   *  (animation_clip id + speed); the scheduled timeline layers over it. `base`
   *  is the loop live tracking stacks onto (raw url slot; falls back to idle). */
  animation?: {
    idle?: { clipId: string; speed: number };
    base?: { clipId?: string; url?: string; speed?: number };
  };
  /** VRM avatar: the motion filter for broadcast (tracking) bone rotations
   *  (interpolation, smoothing, spring; poseFilter.ts). Default: Minimal. */
  poseFilter?: Partial<import('../poseFilter').PoseFilterConfig>;
  /** VRM avatar: synthesize forearm twist bones when the model lacks them, so
   *  wrist pronation spreads along the forearm instead of pinching at the
   *  elbow. Models with their own twist bones are driven regardless. */
  forceTwistBone?: boolean;
  /** VRM avatar: when synthesizing twist bones, keep their weight off loose
   *  sleeve/cuff geometry (twist kept only on mesh reachable from the hand
   *  through connected twist-weighted vertices). */
  excludeSleeves?: boolean;
  /** VRM avatar: per-source tracking influence (Tracking Mix). Absent
   *  weights are 1. Replaced `poseSource` (migration 044). */
  trackingMix?: import('@vspark/shared').TrackingMix;
}

export interface StageObject {
  id: string;
  rootSceneNodeId: string;
  projectId: string;
  parentId: string | null;
  boneAttachment?: string | null;
  name: string;
  kind: string;
  filePath?: string | null;
  components: Record<string, unknown>;
  properties?: NodeProperties;
  hidden?: boolean;
}

export type AssetKind =
  | 'model'
  | 'animation'
  | 'image'
  | 'video'
  | 'audio'
  | 'live2d';

export interface AssetFile {
  id: string;
  projectId: string;
  name: string;
  storedPath: string;
  url: string;
  mimeType: string;
  kind: AssetKind;
  /** VRM/GLB metadata pre-extracted at upload time (bones, materials, morph
   *  targets, expressions). Null for non-model files. Used to populate UI
   *  lists without loading the model in the viewport. */
  metadata: import('@vspark/shared').VrmAssetMetadata | null;
}

export interface BehaviorRecord {
  id: string;
  nodeId: string;
  kind: string;
  enabled: boolean;
  config: Record<string, unknown>;
}

export interface CameraEffectRecord {
  id: string;
  nodeId: string;
  kind: string;
  enabled: boolean;
  config: Record<string, unknown>;
}

export type ComposeLayerKind =
  | 'image'
  | 'video'
  | 'audio'
  | 'browser'
  | 'group'
  | 'compose_scene'
  | 'scene_include'
  | 'camera_view'
  | 'text'
  | 'feed'
  | 'frame';
export type ComposeAnchorH = 'left' | 'center' | 'right';
export type ComposeAnchorV = 'top' | 'center' | 'bottom';

export interface ComposeLayerRecord {
  id: string;
  projectId: string;
  rootComposeSceneId: string | null;
  cameraNodeId: string | null;
  parentId: string | null;
  name: string;
  kind: ComposeLayerKind;
  assetId: string | null;
  config: Record<string, unknown>;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  anchorH: ComposeAnchorH;
  anchorV: ComposeAnchorV;
  /** Sibling order: string fractional key, ascending = back→front, tie-broken
   *  by id. Scoped to (rootComposeSceneId, parentId). */
  orderKey: string;
  visible: boolean;
}

// ─── Track clips ─────────────────────────────────────────────────────────────

export type TrackClipMode = 'override' | 'relative';
export type TrackClipTargetKind = 'scene_node' | 'compose_layer';
export type TrackClipEasing = 'linear' | 'step' | 'bezier';

export interface TrackClipKeyframeRecord {
  id: string;
  t: number;
  value: number;
  easing: TrackClipEasing;
  /** Bezier handle offsets as fractions of the adjoining segment.
   *  Resolved to absolute (Δt, Δv) at use time using neighbouring keyframes. */
  inHandleTFraction: number | null;
  inHandleVFraction: number | null;
  outHandleTFraction: number | null;
  outHandleVFraction: number | null;
}

export interface TrackClipLaneRecord {
  id: string;
  clipId: string;
  targetKind: TrackClipTargetKind;
  targetId: string;
  paramPath: string;
  defaultValue: number;
  keyframes: TrackClipKeyframeRecord[];
}

export interface TrackClipEventRecord {
  id: string;
  t: number;
  action: string;
  targetKind: TrackClipTargetKind;
  targetId: string;
  payload: Record<string, unknown> | null;
}

export interface TrackClipRecord {
  id: string;
  /** Owner is exactly one of these (the other is null). */
  ownerNodeId: string | null;
  ownerLayerId: string | null;
  name: string;
  duration: number;
  loop: boolean;
  mode: TrackClipMode;
  autoplay: boolean;
  lanes: TrackClipLaneRecord[];
  events: TrackClipEventRecord[];
}

// Projects
export const getProjects = () =>
  request<Record<string, unknown>[]>('/projects').then((rows) =>
    rows.map(mapProject)
  );

export const createProject = (name: string, description?: string) =>
  request<Record<string, unknown>>('/projects', {
    method: 'POST',
    body: JSON.stringify({ name, description }),
  }).then(mapProject);

export const deleteProject = (id: string) =>
  request<void>(`/projects/${id}`, { method: 'DELETE' });

export const updateProject = (id: string, name: string, description?: string) =>
  request<void>(`/projects/${id}`, {
    method: 'PUT',
    body: JSON.stringify({ name, description }),
  });

export function mapBehavior(r: Record<string, unknown>): BehaviorRecord {
  return {
    id: r.id as string,
    nodeId: (r.node_id ?? r.nodeId ?? '') as string,
    kind: r.kind as string,
    enabled: Boolean(r.enabled),
    config:
      typeof r.config === 'string' ? JSON.parse(r.config) : (r.config ?? {}),
  };
}

function mapCameraEffect(r: Record<string, unknown>): CameraEffectRecord {
  return {
    id: r.id as string,
    nodeId: (r.node_id ?? r.nodeId ?? '') as string,
    kind: r.kind as string,
    enabled: Boolean(r.enabled),
    config:
      typeof r.config === 'string' ? JSON.parse(r.config) : (r.config ?? {}),
  };
}

function pickFractional(
  r: Record<string, unknown>,
  snake: string,
  camel: string
): number | null {
  if (r[snake] != null) return Number(r[snake]);
  if (r[camel] != null) return Number(r[camel]);
  return null;
}

export function mapTrackClipKeyframe(
  r: Record<string, unknown>
): TrackClipKeyframeRecord {
  return {
    id: r.id as string,
    t: Number(r.t ?? 0),
    value: Number(r.value ?? 0),
    easing: (r.easing ?? 'linear') as TrackClipEasing,
    inHandleTFraction: pickFractional(
      r,
      'in_handle_t_fraction',
      'inHandleTFraction'
    ),
    inHandleVFraction: pickFractional(
      r,
      'in_handle_v_fraction',
      'inHandleVFraction'
    ),
    outHandleTFraction: pickFractional(
      r,
      'out_handle_t_fraction',
      'outHandleTFraction'
    ),
    outHandleVFraction: pickFractional(
      r,
      'out_handle_v_fraction',
      'outHandleVFraction'
    ),
  };
}

export function mapTrackClipLane(
  r: Record<string, unknown>
): TrackClipLaneRecord {
  const rawKfs = itemsOf(
    r.keyframes as IdMap<Record<string, unknown>> | undefined
  ).sort((a, b) => Number(a.t ?? 0) - Number(b.t ?? 0));
  return {
    id: r.id as string,
    clipId: (r.clip_id ?? r.clipId ?? '') as string,
    targetKind: (r.target_kind ?? r.targetKind) as TrackClipTargetKind,
    targetId: (r.target_id ?? r.targetId) as string,
    paramPath: (r.param_path ?? r.paramPath) as string,
    defaultValue: Number(r.default_value ?? r.defaultValue ?? 0),
    keyframes: rawKfs.map(mapTrackClipKeyframe),
  };
}

export function mapTrackClipEvent(
  r: Record<string, unknown>
): TrackClipEventRecord {
  return {
    id: r.id as string,
    t: Number(r.t ?? 0),
    action: (r.action ?? 'play') as string,
    targetKind: (r.target_kind ??
      r.targetKind ??
      'scene_node') as TrackClipTargetKind,
    targetId: (r.target_id ?? r.targetId ?? '') as string,
    payload: (r.payload ?? null) as Record<string, unknown> | null,
  };
}

export function mapTrackClip(r: Record<string, unknown>): TrackClipRecord {
  // The document keys its children by id so each is its own mesh path; the UI
  // wants them ordered — keyframes and events by `t`, lanes by target so a
  // node's x/y/z stay adjacent. This mapper IS that boundary: everything above
  // it works with the keyed document, everything below with ordered lists.
  const laneKey = (l: Record<string, unknown>) =>
    `${l.target_kind ?? l.targetKind}\u0000${l.target_id ?? l.targetId}\u0000${
      l.param_path ?? l.paramPath
    }`;
  const rawLanes = itemsOf(
    r.lanes as IdMap<Record<string, unknown>> | undefined
  ).sort((a, b) => laneKey(a).localeCompare(laneKey(b)));
  const rawEvents = itemsOf(
    r.events as IdMap<Record<string, unknown>> | undefined
  ).sort((a, b) => Number(a.t ?? 0) - Number(b.t ?? 0));
  return {
    id: r.id as string,
    ownerNodeId: (r.owner_node_id ?? r.ownerNodeId ?? null) as string | null,
    ownerLayerId: (r.owner_layer_id ?? r.ownerLayerId ?? null) as string | null,
    name: r.name as string,
    duration: Number(r.duration ?? 2),
    loop: r.loop === undefined ? false : Boolean(r.loop),
    mode: (r.mode ?? 'override') as TrackClipMode,
    autoplay: r.autoplay === undefined ? false : Boolean(r.autoplay),
    lanes: rawLanes.map(mapTrackClipLane),
    events: rawEvents.map(mapTrackClipEvent),
  };
}

export function mapComposeLayer(
  r: Record<string, unknown>
): ComposeLayerRecord {
  return {
    id: r.id as string,
    projectId: (r.project_id ?? r.projectId ?? '') as string,
    rootComposeSceneId: (r.root_compose_scene_id ??
      r.rootComposeSceneId ??
      null) as string | null,
    cameraNodeId: (r.camera_node_id ?? r.cameraNodeId ?? null) as string | null,
    parentId: (r.parent_id ?? r.parentId ?? null) as string | null,
    name: r.name as string,
    kind: r.kind as ComposeLayerKind,
    assetId: (r.asset_id ?? r.assetId ?? null) as string | null,
    config:
      typeof r.config === 'string'
        ? JSON.parse(r.config)
        : ((r.config ?? {}) as Record<string, unknown>),
    x: Number(r.x ?? 0),
    y: Number(r.y ?? 0),
    width: Number(r.width ?? 320),
    height: Number(r.height ?? 180),
    rotation: Number(r.rotation ?? 0),
    anchorH: (r.anchor_h ?? r.anchorH ?? 'left') as ComposeAnchorH,
    anchorV: (r.anchor_v ?? r.anchorV ?? 'top') as ComposeAnchorV,
    orderKey: String(r.order_key ?? r.orderKey ?? ''),
    visible: r.visible === undefined ? true : Boolean(r.visible),
  };
}

// Scenes — backend returns { scenes, nodes, behaviors, cameraEffects, composeLayers, trackClips }
export const getScenes = (projectId: string) =>
  request<{
    scenes: Record<string, unknown>[];
    nodes: Record<string, unknown>[];
    behaviors?: Record<string, unknown>[];
    cameraEffects?: Record<string, unknown>[];
    composeLayers?: Record<string, unknown>[];
    trackClips?: Record<string, unknown>[];
  }>(`/projects/${projectId}/scenes`).then(
    ({
      scenes,
      nodes,
      behaviors,
      cameraEffects,
      composeLayers,
      trackClips,
    }) => ({
      scenes: scenes.map(mapScene),
      nodes: nodes.map((n) => mapNode(n)),
      behaviors: (behaviors ?? []).map(mapBehavior),
      cameraEffects: (cameraEffects ?? []).map(mapCameraEffect),
      composeLayers: (composeLayers ?? []).map(mapComposeLayer),
      trackClips: (trackClips ?? []).map(mapTrackClip),
    })
  );

/**
 * Create a scene. Empty by default — pass `populate: true` to seed it with a
 * camera and key/fill lights, which is first-run onboarding rather than
 * something scene creation should do on its own.
 */
export const createScene = (
  projectId: string,
  name: string,
  opts?: { populate?: boolean }
) =>
  request<Record<string, unknown>>(`/projects/${projectId}/scenes`, {
    method: 'POST',
    body: JSON.stringify({ name, populate: opts?.populate === true }),
  }).then(mapScene);

export const updateScene = (
  sceneId: string,
  patch: { name?: string; runtimeSettings?: SceneRuntimeSettings }
) =>
  request<Record<string, unknown>>(`/scenes/${sceneId}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });

export const deleteScene = (sceneId: string) =>
  request<Record<string, unknown>>(`/scenes/${sceneId}`, {
    method: 'DELETE',
  });

// Nodes
export const getNodes = (sceneId: string) =>
  request<Record<string, unknown>[]>(`/scenes/${sceneId}/nodes`).then((rows) =>
    rows.map((r) => mapNode(r, sceneId))
  );

/** Phase 6: a registered hook that diverts edits of a *writable remote* node to
 *  its owner over the mesh instead of this server's REST API. Returns true if it
 *  handled the op (REST is then skipped). Keeps api/client decoupled from the
 *  stores + mesh modules; set at startup, null when remote-edit isn't active. */
export type RemoteWriteRouter = (
  op: 'update' | 'delete',
  id: string,
  data?: Partial<Omit<StageObject, 'id' | 'rootSceneNodeId' | 'projectId'>>
) => boolean;
let remoteWriteRouter: RemoteWriteRouter | null = null;
export function setRemoteWriteRouter(r: RemoteWriteRouter | null): void {
  remoteWriteRouter = r;
}

export const createNode = (
  sceneId: string,
  data: Omit<StageObject, 'id' | 'rootSceneNodeId' | 'projectId'>
) =>
  request<Record<string, unknown>>(`/scenes/${sceneId}/nodes`, {
    method: 'POST',
    body: JSON.stringify({
      name: data.name,
      kind: data.kind,
      parentId: data.parentId,
      boneAttachment: data.boneAttachment,
      filePath: data.filePath,
      components: data.components,
      properties: data.properties,
    }),
  }).then((r) => mapNode(r, sceneId));

export const updateNode = (
  id: string,
  data: Partial<Omit<StageObject, 'id' | 'rootSceneNodeId' | 'projectId'>>
) => {
  if (remoteWriteRouter?.('update', id, data)) return Promise.resolve();
  const body: Record<string, unknown> = {};
  if (data.name !== undefined) body.name = data.name;
  if (data.parentId !== undefined) body.parentId = data.parentId;
  if (data.kind !== undefined) body.kind = data.kind;
  if (data.filePath !== undefined) body.filePath = data.filePath;
  if (data.components !== undefined) body.components = data.components;
  if (data.properties !== undefined) body.properties = data.properties;
  // boneAttachment must be sent explicitly even when null (to support detach)
  if ('boneAttachment' in data)
    body.boneAttachment = data.boneAttachment ?? null;
  if ('hidden' in data) body.hidden = data.hidden ?? false;
  return request<void>(`/scene-nodes/${id}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
};

export const deleteNode = (id: string) =>
  remoteWriteRouter?.('delete', id)
    ? Promise.resolve()
    : request<void>(`/scene-nodes/${id}`, { method: 'DELETE' });

// Assets
export const getAssets = (projectId: string) =>
  request<Record<string, unknown>[]>(`/projects/${projectId}/assets`).then(
    (rows) => rows.map(mapAsset)
  );

export const uploadAsset = (projectId: string, file: File) =>
  new Promise<AssetFile>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async () => {
      const base64 = (reader.result as string).split(',')[1];
      try {
        const row = await request<Record<string, unknown>>(
          `/projects/${projectId}/assets`,
          {
            method: 'POST',
            body: JSON.stringify({
              name: file.name,
              mimeType: file.type,
              data: base64,
            }),
          }
        );
        resolve(mapAsset(row));
      } catch (e) {
        reject(e);
      }
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

/** One file within a multi-file bundle upload, with its path inside the bundle. */
export interface BundleFileInput {
  relPath: string;
  file: File;
}

/** Result of a bundle upload the backend accepted. `missingOptional` is
 *  non-empty when the model renders but some enhancement it references
 *  (motions, expressions, physics) had no file in the upload. */
export interface Live2dUploadResult {
  asset: AssetFile;
  missingOptional: Live2dFileRef[];
}

/** Upload a Live2D model bundle (manifest + moc3 + textures + physics …),
 *  preserving each file's relative path.
 *
 *  Rejects with an `ApiError` whose `code` is `LIVE2D_BUNDLE_INCOMPLETE` and
 *  whose `details` is a `Live2dBundleReport` when the manifest references files
 *  the upload doesn't contain — see `live2dBundleReport()` for narrowing it. */
export const uploadLive2dBundle = (
  projectId: string,
  rootName: string,
  files: BundleFileInput[]
): Promise<Live2dUploadResult> =>
  Promise.all(
    files.map(
      (f) =>
        new Promise<{ relPath: string; data: string }>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () =>
            resolve({
              relPath: f.relPath,
              data: (reader.result as string).split(',')[1],
            });
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(f.file);
        })
    )
  ).then((encoded) =>
    request<Record<string, unknown>>(`/projects/${projectId}/assets/bundle`, {
      method: 'POST',
      body: JSON.stringify({ rootName, kind: 'live2d', files: encoded }),
    }).then((row) => ({
      asset: mapAsset(row),
      missingOptional: (row.missingOptional ?? []) as Live2dFileRef[],
    }))
  );

/** Narrow a thrown error to a Live2D bundle report, or null if it isn't one.
 *  Keeps the `code`-plus-shape check in one place instead of at every catch. */
export function live2dBundleReport(e: unknown): Live2dBundleReport | null {
  if (!(e instanceof ApiError) || e.code !== 'LIVE2D_BUNDLE_INCOMPLETE')
    return null;
  const d = e.details as Live2dBundleReport | undefined;
  return d && Array.isArray(d.missingRequired) ? d : null;
}

export const deleteAsset = (id: string) =>
  request<void>(`/assets/${id}`, { method: 'DELETE' });

// Node Components
export const createBehavior = (
  nodeId: string,
  comp: Omit<BehaviorRecord, 'nodeId'>
) =>
  request<Record<string, unknown>>(`/scene-nodes/${nodeId}/behaviors`, {
    method: 'POST',
    body: JSON.stringify({
      id: comp.id,
      kind: comp.kind,
      enabled: comp.enabled,
      config: comp.config,
    }),
  }).then(mapBehavior);

export const updateBehavior = (
  id: string,
  patch: { enabled?: boolean; config?: Record<string, unknown> }
) =>
  request<void>(`/behaviors/${id}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });

export const deleteBehavior = (id: string) =>
  request<void>(`/behaviors/${id}`, { method: 'DELETE' });

// Camera Effects
export const createCameraEffect = (
  nodeId: string,
  effect: Omit<CameraEffectRecord, 'nodeId'>
) =>
  request<Record<string, unknown>>(`/scene-nodes/${nodeId}/effects`, {
    method: 'POST',
    body: JSON.stringify({
      id: effect.id,
      kind: effect.kind,
      enabled: effect.enabled,
      config: effect.config,
    }),
  }).then(mapCameraEffect);

export const updateCameraEffect = (
  id: string,
  patch: { enabled?: boolean; config?: Record<string, unknown> }
) =>
  request<void>(`/camera-effects/${id}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });

export const deleteCameraEffect = (id: string) =>
  request<void>(`/camera-effects/${id}`, { method: 'DELETE' });

// Compose Layers
export const updateComposeLayer = (
  id: string,
  patch: Partial<
    Omit<ComposeLayerRecord, 'id' | 'projectId' | 'rootComposeSceneId' | 'kind'>
  >
) =>
  request<Record<string, unknown>>(`/compose-layers/${id}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  }).then(mapComposeLayer);

export const deleteComposeLayer = (id: string) =>
  request<{ id: string }>(`/compose-layers/${id}`, { method: 'DELETE' });

// Compose Scenes
export const getComposeScenes = (projectId: string) =>
  request<Record<string, unknown>[]>(
    `/projects/${projectId}/compose-scenes`
  ).then((rows) => rows.map(mapComposeLayer));

export const createComposeScene = (
  projectId: string,
  body: { name: string; [key: string]: unknown }
) =>
  request<Record<string, unknown>>(`/projects/${projectId}/compose-scenes`, {
    method: 'POST',
    body: JSON.stringify(body),
  }).then(mapComposeLayer);

export const getComposeSceneLayers = (composeSceneId: string) =>
  request<Record<string, unknown>[]>(
    `/compose-scenes/${composeSceneId}/layers`
  ).then((rows) => rows.map(mapComposeLayer));

export const createComposeSceneLayer = (
  composeSceneId: string,
  layer: Partial<ComposeLayerRecord> & { name: string; kind: ComposeLayerKind }
) =>
  request<Record<string, unknown>>(`/compose-scenes/${composeSceneId}/layers`, {
    method: 'POST',
    body: JSON.stringify(layer),
  }).then(mapComposeLayer);

// Track clips
type CreateTrackClipBody = {
  name: string;
  duration?: number;
  loop?: boolean;
  mode?: TrackClipMode;
  autoplay?: boolean;
};

/** Create a clip owned by a scene node (scene roots included). */
/** Fetch the full list of track clips owned by a scene node, each with its
 *  lanes + keyframes hydrated. Useful when a bulk paste did many inserts
 *  via lane / keyframe endpoints and the caller needs a consistent local
 *  snapshot rather than reconstructing from WS broadcasts. */
export const getTrackClipsForNode = (nodeId: string) =>
  request<Record<string, unknown>[]>(`/scene-nodes/${nodeId}/track-clips`).then(
    (rows) => rows.map(mapTrackClip)
  );

export const getTrackClipsForLayer = (layerId: string) =>
  request<Record<string, unknown>[]>(
    `/compose-layers/${layerId}/track-clips`
  ).then((rows) => rows.map(mapTrackClip));

export const createTrackClipForNode = (
  nodeId: string,
  body: CreateTrackClipBody
) =>
  request<Record<string, unknown>>(`/scene-nodes/${nodeId}/track-clips`, {
    method: 'POST',
    body: JSON.stringify(body),
  }).then(mapTrackClip);

/** Create a clip owned by a compose layer. */
export const createTrackClipForLayer = (
  layerId: string,
  body: CreateTrackClipBody
) =>
  request<Record<string, unknown>>(`/compose-layers/${layerId}/track-clips`, {
    method: 'POST',
    body: JSON.stringify(body),
  }).then(mapTrackClip);

export const updateTrackClip = (
  id: string,
  patch: {
    name?: string;
    duration?: number;
    loop?: boolean;
    mode?: TrackClipMode;
    autoplay?: boolean;
  }
) =>
  request<Record<string, unknown>>(`/track-clips/${id}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  }).then(mapTrackClip);

export const deleteTrackClip = (id: string) =>
  request<void>(`/track-clips/${id}`, { method: 'DELETE' });

export const createTrackClipLane = (
  clipId: string,
  body: {
    targetKind: TrackClipTargetKind;
    targetId: string;
    paramPath: string;
    defaultValue?: number;
  }
) =>
  request<Record<string, unknown>>(`/track-clips/${clipId}/lanes`, {
    method: 'POST',
    body: JSON.stringify(body),
  }).then(mapTrackClipLane);

export const updateTrackClipLane = (
  id: string,
  patch: {
    targetKind?: TrackClipTargetKind;
    targetId?: string;
    paramPath?: string;
    defaultValue?: number;
  }
) =>
  request<Record<string, unknown>>(`/track-clip-lanes/${id}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  }).then(mapTrackClipLane);

export const deleteTrackClipLane = (id: string) =>
  request<void>(`/track-clip-lanes/${id}`, { method: 'DELETE' });

export const replaceTrackClipKeyframes = (
  laneId: string,
  keyframes: Array<
    Partial<TrackClipKeyframeRecord> & { t: number; value: number }
  >
) =>
  request<{ laneId: string; keyframes: Record<string, unknown>[] }>(
    `/track-clip-lanes/${laneId}/keyframes`,
    {
      method: 'PUT',
      body: JSON.stringify({ keyframes }),
    }
  ).then((r) => ({
    laneId: r.laneId,
    keyframes: r.keyframes.map(mapTrackClipKeyframe),
  }));

export const replaceTrackClipEvents = (
  clipId: string,
  events: Array<
    Partial<TrackClipEventRecord> & {
      t: number;
      action: string;
      targetId: string;
    }
  >
) =>
  request<{ clipId: string; events: Record<string, unknown>[] }>(
    `/track-clips/${clipId}/events`,
    {
      method: 'PUT',
      body: JSON.stringify({ events }),
    }
  ).then((r) => ({
    clipId: r.clipId,
    events: r.events.map(mapTrackClipEvent),
  }));

export const triggerTrackClip = (id: string) =>
  request<void>(`/track-clips/${id}/trigger`, { method: 'POST' });

export const stopTrackClip = (id: string) =>
  request<void>(`/track-clips/${id}/stop`, { method: 'POST' });

export const pauseTrackClip = (id: string) =>
  request<void>(`/track-clips/${id}/pause`, { method: 'POST' });

export const resumeTrackClip = (id: string) =>
  request<void>(`/track-clips/${id}/resume`, { method: 'POST' });

export const seekTrackClip = (id: string, t: number) =>
  request<void>(`/track-clips/${id}/seek`, {
    method: 'POST',
    body: JSON.stringify({ t }),
  });

// System
export const getLocalIps = () =>
  request<{ ips: string[] }>('/system/local-ips').then((d) => d.ips);

/** Cameras the Learned Tracking runtime can open. Slow on the very first call
 *  (the backend has uv install the runtime). */
export const getLearnedTrackerCameras = () =>
  request<{
    cameras: Array<{ index: number; name: string; id?: string | null }>;
  }>('/learned-tracker/cameras').then((d) => d.cameras);

/** Where the Learned Tracking runtime comes from (backend routes/learned-tracker.ts). */
export interface LearnedRuntimeInfo {
  /** The motiontracker release this vspark pins. */
  version: string;
  /** Its download size. */
  bytes: number;
  source: 'env' | 'config' | 'download' | 'checkout' | 'missing';
  dir: string;
  downloaded: boolean;
  download: {
    state: 'idle' | 'downloading' | 'error';
    progress?: number;
    message?: string;
  };
}

export const getLearnedRuntime = () =>
  request<LearnedRuntimeInfo>('/learned-tracker/runtime');

/** Stops a Learned Tracking behavior's runtime and starts it again (e.g. after
 *  the camera stopped sending frames). */
export const restartLearnedRuntime = (behaviorId: string) =>
  request<{ restarting: boolean }>(`/learned-tracker/${behaviorId}/restart`, {
    method: 'POST',
  });

/** Starts the download of the pinned runtime in the background; poll getLearnedRuntime. */
export const downloadLearnedRuntime = () =>
  request<LearnedRuntimeInfo>('/learned-tracker/runtime/download', {
    method: 'POST',
  });

/** Returns the uncalibrated NormalizedPose at the body_calibration node's
 *  input for this component.  Bone keys are VRMBoneNames. */
export const getBodyCalibState = (behaviorId: string) =>
  request<{ bones: Record<string, [number, number, number, number]> }>(
    `/behaviors/${behaviorId}/body-calib-state`
  ).then((d) => d.bones);

export const getSignalGraphs = () =>
  request<import('@vspark/shared/signal').GraphDescriptor[]>('/signal/graphs');

export const getSignalNodeKinds = () =>
  request<import('@vspark/shared/signal').NodeKindMeta[]>('/signal/node-kinds');

export interface BehaviorKindMeta {
  kind: string;
  label: string;
  icon: string;
  description: string;
  applicableTo: string[];
  defaultConfig: Record<string, unknown>;
  /** The kind runs a stored, editable signal graph (all but api_controller). */
  hasGraph?: boolean;
}

export const getBehaviorKinds = () =>
  request<BehaviorKindMeta[]>('/behavior-kinds');

/** The template a behavior's graph is generated from, for its current config
 *  (backend behaviors/templates.ts). */
export interface BehaviorTemplate {
  /** Id the behavior's graph document is created under. */
  graphId: string;
  label: string;
  /** Document form (nodes/edges keyed by id), ready to write. */
  descriptor: import('@vspark/shared/signal').GraphDescriptorDoc;
  fingerprint: string;
  /** Config paths that change the template's structure (none today). */
  shapeFields: string[];
}

export const getBehaviorTemplate = (behaviorId: string) =>
  request<BehaviorTemplate>(
    `/behaviors/${encodeURIComponent(behaviorId)}/template`
  );

// Update / config
export const getUpdateStatus = () =>
  request<import('@vspark/shared').UpdateStatus>('/update-status');

export const startUpdateDownload = () =>
  request<{ started: boolean }>('/update/download', { method: 'POST' });

export const applyUpdate = () =>
  request<{ ok: boolean }>('/update/apply', { method: 'POST' });

export const getConfig = () =>
  request<import('@vspark/shared').AppConfig>('/config');

/**
 * Patch one or more app-config fields. PATCH, not PUT: nothing ever writes the
 * whole config at once, and a partial PUT would be a lie about the semantics.
 * Unknown keys and empty bodies are rejected server-side (400).
 */
export const patchConfig = (cfg: Partial<import('@vspark/shared').AppConfig>) =>
  request<import('@vspark/shared').AppConfig>('/config', {
    method: 'PATCH',
    body: JSON.stringify(cfg),
  });

export const getSignalGraphStates = (graphId: string) =>
  request<import('@vspark/shared/signal').GraphStateSnapshot>(
    `/signal/graphs/${encodeURIComponent(graphId)}/node-states`
  );

export const fireSignalEvent = (
  graphId: string,
  nodeId: string,
  port: string
) =>
  request<void>(`/signal/graphs/${encodeURIComponent(graphId)}/fire`, {
    method: 'POST',
    body: JSON.stringify({ nodeId, port }),
  });

// ─── Project graphs ──────────────────────────────────────────────────────────

export const getProjectLogic = (projectId: string) =>
  request<RawLogic[]>(`/projects/${projectId}/logic`).then((rs) =>
    rs.map(mapLogic)
  );

export const createProjectLogic = (projectId: string, name: string) =>
  request<RawLogic>(`/projects/${projectId}/logic`, {
    method: 'POST',
    body: JSON.stringify({ name }),
  }).then(mapLogic);

/** A scene-node- or compose-layer-scoped graph, tagged with its owner's
 *  display name for listing in the Graphs panel's Scoped section. */
export interface ScopedLogicRecord extends LogicRecord {
  ownerName: string;
  ownerNodeKind?: string;
}

export const getProjectScopedLogic = (projectId: string) =>
  request<(RawLogic & { ownerName: string; ownerNodeKind?: string })[]>(
    `/projects/${projectId}/scoped-logic`
  ).then((rs) =>
    rs.map((r) => ({
      ...mapLogic(r),
      ownerName: r.ownerName,
      ownerNodeKind: r.ownerNodeKind,
    }))
  );

// ─── Overlive: app credentials ───────────────────────────────────────────────

export interface OverliveAppCredentialRecord {
  id: string;
  projectId: string;
  label: string;
  clientId: string;
  /** The client secret itself never leaves the backend. */
  hasClientSecret: boolean;
  redirectUri: string;
  createdAt?: string;
  updatedAt?: string;
}

export const getOverliveAppCredentials = (projectId: string) =>
  request<OverliveAppCredentialRecord[]>(
    `/projects/${projectId}/overlive-app-credentials`
  );

export const createOverliveAppCredential = (
  projectId: string,
  body: {
    label: string;
    clientId: string;
    clientSecret: string;
    redirectUri: string;
  }
) =>
  request<OverliveAppCredentialRecord>(
    `/projects/${projectId}/overlive-app-credentials`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    }
  );

export const updateOverliveAppCredential = (
  id: string,
  patch: Partial<{
    label: string;
    clientId: string;
    clientSecret: string;
    redirectUri: string;
  }>
) =>
  request<OverliveAppCredentialRecord>(`/overlive-app-credentials/${id}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });

export const deleteOverliveAppCredential = (id: string) =>
  request<Record<string, never>>(`/overlive-app-credentials/${id}`, {
    method: 'DELETE',
  });

export const copyOverliveAppCredentialsFromProject = (
  projectId: string,
  sourceProjectId: string
) =>
  request<OverliveAppCredentialRecord[]>(
    `/projects/${projectId}/overlive-app-credentials/copy-from/${sourceProjectId}`,
    { method: 'POST' }
  );

// ─── Overlive: login accounts ────────────────────────────────────────────────

export type OverlivePlatform = 'twitch' | 'streamelements';
export type OverliveAccountStatus =
  | 'connected'
  | 'connecting'
  | 'disconnected'
  | 'reconnecting'
  | 'error'
  | 'needs_reauth';

export interface OverliveAccountRecord {
  id: string;
  projectId: string;
  platform: OverlivePlatform;
  label: string;
  appCredentialId: string | null;
  credentials: Record<string, unknown>;
  broadcasterId: string | null;
  broadcasterLogin: string | null;
  status: OverliveAccountStatus;
  statusReason: string | null;
  statusMessage: string | null;
  /** Exactly one account per project is the default. Overlive signal nodes
   *  with an empty `account` config fall back to this. */
  isDefault?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export const getOverliveAccounts = (projectId: string) =>
  request<OverliveAccountRecord[]>(`/projects/${projectId}/overlive-accounts`);

export const createOverliveAccount = (
  projectId: string,
  body: {
    platform: OverlivePlatform;
    label: string;
    appCredentialId?: string | null;
    credentials?: Record<string, unknown>;
    broadcasterId?: string;
    broadcasterLogin?: string;
  }
) =>
  request<OverliveAccountRecord>(`/projects/${projectId}/overlive-accounts`, {
    method: 'POST',
    body: JSON.stringify(body),
  });

export const updateOverliveAccount = (
  id: string,
  patch: Partial<{
    label: string;
    credentials: Record<string, unknown>;
    broadcasterId: string | null;
    broadcasterLogin: string | null;
    status: OverliveAccountStatus;
    statusReason: string | null;
    statusMessage: string | null;
  }>
) =>
  request<OverliveAccountRecord>(`/overlive-accounts/${id}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });

export const deleteOverliveAccount = (id: string) =>
  request<Record<string, never>>(`/overlive-accounts/${id}`, {
    method: 'DELETE',
  });

/** Mark this account as the project's default. Clears the flag on every
 *  other account in the same project atomically. */
export const setDefaultOverliveAccount = (id: string) =>
  request<OverliveAccountRecord>(`/overlive-accounts/${id}/set-default`, {
    method: 'POST',
  });

// ── OBS connections (obs-websocket power tier) ───────────────────────────────

export type ObsConnectionStatus =
  | 'connected'
  | 'connecting'
  | 'reconnecting'
  | 'disconnected'
  | 'error';

export interface ObsConnectionRecord {
  id: string;
  projectId: string;
  label: string;
  host: string;
  port: number;
  /** The password itself never leaves the backend. */
  hasPassword: boolean;
  enabled: boolean;
  status: ObsConnectionStatus;
  statusReason: string | null;
  statusMessage: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export const getObsConnections = (projectId: string) =>
  request<ObsConnectionRecord[]>(`/projects/${projectId}/obs-connections`);

export const createObsConnection = (
  projectId: string,
  body: Partial<{
    label: string;
    host: string;
    port: number;
    password: string;
    enabled: boolean;
  }>
) =>
  request<ObsConnectionRecord>(`/projects/${projectId}/obs-connections`, {
    method: 'POST',
    body: JSON.stringify(body),
  });

export const updateObsConnection = (
  id: string,
  patch: Partial<{
    label: string;
    host: string;
    port: number;
    password: string;
    enabled: boolean;
  }>
) =>
  request<ObsConnectionRecord>(`/obs-connections/${id}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });

export const deleteObsConnection = (id: string) =>
  request<Record<string, never>>(`/obs-connections/${id}`, {
    method: 'DELETE',
  });

/** Trigger a reconnect and return the resulting status. */
export const testObsConnection = (id: string) =>
  request<{ status: ObsConnectionStatus }>(`/obs-connections/${id}/test`, {
    method: 'POST',
  });

/** OBS input names for the node-editor picker (empty when disconnected). */
export const getObsInputs = (projectId: string) =>
  request<Array<{ name: string; kind: string }>>(
    `/projects/${projectId}/obs/inputs`
  );

// ─── Overlive: OAuth (Twitch) ────────────────────────────────────────────────

/**
 * Fetch the Twitch authorize URL the user's browser should navigate to.
 * The caller is expected to open the URL in a popup; the OAuth callback
 * server-side renders an HTML page that posts a message back to
 * `window.opener` and closes the popup.
 *
 * Pass `accountId` to enter the reconnect flow (updates an existing row
 * in place instead of inserting). Otherwise a new account row is created.
 */
export const startTwitchOAuth = (params: {
  projectId: string;
  appCredentialId: string;
  accountId?: string;
}) => {
  const qs = new URLSearchParams({
    projectId: params.projectId,
    appCredentialId: params.appCredentialId,
    ...(params.accountId ? { accountId: params.accountId } : {}),
  });
  return request<{ authorizeUrl: string }>(
    `/auth/twitch/start?${qs.toString()}`
  );
};

// ─── Presets ─────────────────────────────────────────────────────────────────

export interface PresetSummary {
  id: string;
  projectId: string;
  name: string;
  description: string;
  rootKind: 'scene_node' | 'compose_layer';
  thumbnailPath: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PresetRecord extends PresetSummary {
  payload: unknown;
}

export interface LogicRecord {
  id: string;
  ownerKind: string;
  ownerId: string;
  name: string;
  enabled: boolean;
  /** The RUNTIME shape (nodes/edges as lists) — what the canvas renders and the
   *  engine instantiates. The document keys them by id so each element is its
   *  own mesh path; `mapLogic` is the boundary. */
  descriptor: import('@vspark/shared/signal').GraphDescriptor;
  createdAt?: string;
  updatedAt?: string;
}

/** A graph as it arrives: the document form, children keyed by id. */
export type RawLogic = Omit<LogicRecord, 'descriptor'> & {
  descriptor: import('@vspark/shared/signal').GraphDescriptorDoc;
};

/** Document → record. The only place the two descriptor shapes meet on the
 *  frontend; everything above it works in lists. */
export function mapLogic(r: RawLogic): LogicRecord {
  return { ...r, descriptor: toGraphDescriptor(r.descriptor) };
}

export const getPresets = (projectId: string) =>
  request<PresetSummary[]>(`/projects/${projectId}/presets`);

export const createPreset = (
  projectId: string,
  body: {
    name: string;
    description?: string;
    rootKind: string;
    rootId: string;
    embedAssets?: boolean;
  }
) =>
  request<PresetRecord>(`/projects/${projectId}/presets`, {
    method: 'POST',
    body: JSON.stringify(body),
  });

export const getPreset = (id: string) =>
  request<PresetRecord>(`/presets/${id}`);

export interface BuiltinPresetSummary {
  id: string;
  name: string;
  description: string;
  rootKind: 'scene_node' | 'compose_layer';
  builtin: true;
}

export const getBuiltinPresets = () =>
  request<BuiltinPresetSummary[]>(`/presets/builtin`);

export const getBuiltinPreset = (id: string) =>
  request<BuiltinPresetSummary & { payload: unknown }>(
    `/presets/builtin/${id}`
  );

export const deletePreset = (id: string) =>
  request<void>(`/presets/${id}`, { method: 'DELETE' });

export const serializePreset = (
  rootKind: string,
  rootId: string,
  embedAssets?: boolean
) =>
  request<unknown>(`/presets/serialize`, {
    method: 'POST',
    body: JSON.stringify({ rootKind, rootId, embedAssets }),
  });

/** Duplicate a compose scene (layers, logic, clips) in its project. */
export const duplicateComposeScene = (id: string, name?: string) =>
  request<{ rootId: string; idMap: Record<string, string> }>(
    `/compose-scenes/${id}/duplicate`,
    { method: 'POST', body: JSON.stringify({ name }) }
  );

export const instantiatePreset = (
  payload: unknown,
  projectId: string,
  rootSceneNodeId: string,
  rootComposeSceneId?: string | null,
  parentId?: string | null,
  /** Optional: when set and rootKind = 'scene_node', the inserted root gets
   *  bone_attachment = this bone name. Used by the editor's "paste node
   *  onto bone" path. */
  boneAttachment?: string | null
) =>
  request<{
    rootId: string;
    idMap: Record<string, string>;
    missingAssets: string[];
  }>(`/presets/instantiate`, {
    method: 'POST',
    body: JSON.stringify({
      payload,
      projectId,
      rootSceneNodeId,
      rootComposeSceneId,
      parentId,
      boneAttachment,
    }),
  });

// ─── Graphs (node/layer scoped) ─────────────────────────────────────────────

/** Generic graph fetch by id — works for any owner kind. Used by the canvas
 *  so it can open a graph without first knowing its scope. */
export const getLogic = (id: string) =>
  request<RawLogic>(`/logic/${id}`).then(mapLogic);

export const getNodeLogic = (nodeId: string) =>
  request<RawLogic[]>(`/scene-nodes/${nodeId}/logic`).then((rs) =>
    rs.map(mapLogic)
  );

export const createNodeLogic = (nodeId: string, name: string) =>
  request<RawLogic>(`/scene-nodes/${nodeId}/logic`, {
    method: 'POST',
    body: JSON.stringify({ name }),
  }).then(mapLogic);

export const getLayerLogic = (layerId: string) =>
  request<RawLogic[]>(`/compose-layers/${layerId}/logic`).then((rs) =>
    rs.map(mapLogic)
  );

export const createLayerLogic = (layerId: string, name: string) =>
  request<RawLogic>(`/compose-layers/${layerId}/logic`, {
    method: 'POST',
    body: JSON.stringify({ name }),
  }).then(mapLogic);

export const updateLogic = (
  id: string,
  patch: Partial<{
    name: string;
    enabled: boolean;
    descriptor: import('@vspark/shared/signal').GraphDescriptor;
  }>
) =>
  request<RawLogic>(`/logic/${id}`, {
    method: 'PUT',
    // The route accepts either shape; sending the runtime one keeps the
    // conversion in one place (mapLogic on the way back).
    body: JSON.stringify(patch),
  }).then(mapLogic);

export const deleteLogic = (id: string) =>
  request<Record<string, never>>(`/logic/${id}`, { method: 'DELETE' });

export const api = {
  getUpdateStatus,
  startUpdateDownload,
  applyUpdate,
  getConfig,
  patchConfig,
  getProjects,
  createProject,
  deleteProject,
  updateProject,
  getScenes,
  createScene,
  updateScene,
  deleteScene,
  getNodes,
  createNode,
  updateNode,
  deleteNode,
  getAssets,
  uploadAsset,
  uploadLive2dBundle,
  live2dBundleReport,
  deleteAsset,
  createBehavior,
  updateBehavior,
  deleteBehavior,
  createCameraEffect,
  updateCameraEffect,
  deleteCameraEffect,
  updateComposeLayer,
  deleteComposeLayer,
  getComposeScenes,
  createComposeScene,
  getComposeSceneLayers,
  createComposeSceneLayer,
  getTrackClipsForNode,
  getTrackClipsForLayer,
  createTrackClipForNode,
  createTrackClipForLayer,
  updateTrackClip,
  deleteTrackClip,
  createTrackClipLane,
  updateTrackClipLane,
  deleteTrackClipLane,
  replaceTrackClipKeyframes,
  replaceTrackClipEvents,
  triggerTrackClip,
  stopTrackClip,
  pauseTrackClip,
  resumeTrackClip,
  seekTrackClip,
  getLocalIps,
  getLearnedTrackerCameras,
  getLearnedRuntime,
  downloadLearnedRuntime,
  restartLearnedRuntime,
  getBodyCalibState,
  getSignalGraphs,
  getSignalNodeKinds,
  getSignalGraphStates,
  fireSignalEvent,
  getBehaviorKinds,
  getProjectLogic,
  createProjectLogic,
  getProjectScopedLogic,
  getOverliveAppCredentials,
  createOverliveAppCredential,
  updateOverliveAppCredential,
  deleteOverliveAppCredential,
  copyOverliveAppCredentialsFromProject,
  getOverliveAccounts,
  createOverliveAccount,
  updateOverliveAccount,
  deleteOverliveAccount,
  setDefaultOverliveAccount,
  startTwitchOAuth,
  getObsConnections,
  createObsConnection,
  updateObsConnection,
  deleteObsConnection,
  testObsConnection,
  getObsInputs,
  getPresets,
  createPreset,
  getPreset,
  getBuiltinPresets,
  getBuiltinPreset,
  deletePreset,
  serializePreset,
  duplicateComposeScene,
  instantiatePreset,
  getLogic,
  getNodeLogic,
  createNodeLogic,
  getLayerLogic,
  createLayerLogic,
  updateLogic,
  deleteLogic,
};

// --- Multiplayer / connections (Phase 5) -----------------------------------

export interface ConnectionIdentity {
  peerId: string;
  publicKey: string;
}
export interface ConnectionStatus {
  enabled: boolean;
  status: 'idle' | 'connecting' | 'ready' | 'closed';
  peerId: string | null;
  connected: string[];
}
export interface ConnectionPeer {
  peerId: string;
  publicKey: string;
  displayName: string;
  pairedAt: string;
  lastSeen: string | null;
  blocked: boolean;
  sessionGranted: boolean;
  connected: boolean;
}

export const getConnectionIdentity = () =>
  request<ConnectionIdentity>('/connections/identity');
export const getConnectionStatus = () =>
  request<ConnectionStatus>('/connections/status');
export const getConnectionPeers = () =>
  request<ConnectionPeer[]>('/connections/peers');
export const pairCreate = () =>
  request<{ code: string }>('/connections/pair/create', { method: 'POST' });
export const pairJoin = (code: string) =>
  request<ConnectionPeer>('/connections/pair/join', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
export const peerConnect = (peerId: string) =>
  request<{ peerId: string }>(`/connections/peers/${peerId}/connect`, {
    method: 'POST',
  });
export const peerDisconnect = (peerId: string) =>
  request<{ peerId: string }>(`/connections/peers/${peerId}/disconnect`, {
    method: 'POST',
  });
export const peerAccept = (peerId: string) =>
  request<{ peerId: string }>(`/connections/peers/${peerId}/accept`, {
    method: 'POST',
  });
export const peerReject = (peerId: string) =>
  request<{ peerId: string }>(`/connections/peers/${peerId}/reject`, {
    method: 'POST',
  });
export const peerUpdate = (
  peerId: string,
  patch: { displayName?: string; blocked?: boolean }
) =>
  request<ConnectionPeer>(`/connections/peers/${peerId}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
export const peerRemove = (peerId: string) =>
  request<{ peerId: string }>(`/connections/peers/${peerId}`, {
    method: 'DELETE',
  });

export const getConnectionDisplayName = (projectId: string) =>
  request<{ displayName: string }>(`/connections/display-name/${projectId}`);
export const setConnectionDisplayName = (projectId: string, name: string) =>
  request<{ displayName: string }>(`/connections/display-name/${projectId}`, {
    method: 'PUT',
    body: JSON.stringify({ name }),
  });

// --- object sharing --------------------------------------------------------

/** Peer ids (and maybe '*') an object is currently shared with. */
export const getObjectGrantees = (objectId: string) =>
  request<string[]>(`/connections/objects/${objectId}/grantees`);
/** Grant a peer ('*' = everyone) access to one of my objects. */
export const shareObject = (
  objectId: string,
  granteePeerId: string,
  shareKind: 'object' | 'scene' = 'object',
  canWrite = false
) =>
  request<{ grantees: string[] }>(`/connections/objects/${objectId}/share`, {
    method: 'POST',
    body: JSON.stringify({ granteePeerId, shareKind, canWrite }),
  });
/** Revoke a peer's ('*' = everyone) access to one of my objects. */
export const unshareObject = (objectId: string, granteePeerId: string) =>
  request<{ grantees: string[] }>(`/connections/objects/${objectId}/unshare`, {
    method: 'POST',
    body: JSON.stringify({ granteePeerId }),
  });
/** Receiver: subscribe to (place) a peer's shared object. The backend always
 *  arms the mesh document subscription; `streams=false` skips the legacy
 *  stream/asset relay (the tab serves those itself over a direct edge). */
export const peerSubscribe = (
  peerId: string,
  objectId: string,
  streams = true
) =>
  request<{ peerId: string; objectId: string }>(
    `/connections/peers/${peerId}/subscribe`,
    { method: 'POST', body: JSON.stringify({ objectId, streams }) }
  );
/** Receiver: unsubscribe from (remove) a peer's shared object. */
export const peerUnsubscribe = (peerId: string, objectId: string) =>
  request<{ peerId: string; objectId: string }>(
    `/connections/peers/${peerId}/unsubscribe`,
    { method: 'POST', body: JSON.stringify({ objectId }) }
  );

// --- collaborative scene sharing (peer-to-peer, persisted on both) ---------

/** Owner: offer a scene for collaborative editing (both peers persist + edit). */
export const shareCollabScene = (sceneId: string, granteePeerId: string) =>
  request<{ sceneId: string; granteePeerId: string }>(
    `/connections/scenes/${sceneId}/share-collab`,
    { method: 'POST', body: JSON.stringify({ granteePeerId }) }
  );
/** Owner: everything this server currently shares with others. */
export interface SharedByMe {
  objectId: string;
  name: string;
  shareKind: 'object' | 'scene';
  grantees: string[];
  /** Scene shares: the grantees that hear this project's sounds. */
  soundsFor?: string[];
}
export const getSharedByMe = () => request<SharedByMe[]>('/connections/shares');
/** Owner: whether this project's sounds also play for one peer that mounts
 *  the shared scene. */
export const setCollabShareSounds = (
  sceneId: string,
  peerId: string,
  on: boolean
) =>
  request<{ sceneId: string; peerId: string; on: boolean }>(
    `/connections/collab/${sceneId}/peers/${peerId}/sounds`,
    { method: 'PUT', body: JSON.stringify({ on }) }
  );
/** Owner: stop sharing an object/scene with everyone. */
export const unshareAllObject = (objectId: string) =>
  request<{ objectId: string }>(
    `/connections/objects/${objectId}/unshare-all`,
    { method: 'POST' }
  );
/** Collab-scene links (sceneId + peer + author/mounted role) for the chain badge. */
export interface CollabSceneLink {
  sceneId: string;
  peerId: string;
  role: 'author' | 'mounted';
  /** The project of OURS the scene lives in (a mounted scene's documents keep
   *  their author's projectId). */
  projectId: string;
}
export const getCollabScenes = () =>
  request<CollabSceneLink[]>('/connections/collab-scenes');

/** Receiver: mount an offered collaborative scene into a local project. */
export const mountCollabScene = (
  ownerPeerId: string,
  sceneId: string,
  projectId: string
) =>
  request<{ ownerPeerId: string; sceneId: string; projectId: string }>(
    `/connections/collab/mount`,
    {
      method: 'POST',
      body: JSON.stringify({ ownerPeerId, sceneId, projectId }),
    }
  );

/**
 * Behavior managers: the singletons, and re-syncing them from the DB.
 *
 * Extracted from routes/shared.ts so the mesh persistence tap can call
 * `refreshAllBehaviorManagers` without importing a routes module — which would
 * cycle, since routes reach back into the mesh for their collections.
 *
 * Why the tap and not the routes: attaching or detaching a behavior is what
 * instantiates or tears down its signal graph, and a behavior authored on the
 * mesh (by a tab, an undo, or a collab peer) never passes through a route. The
 * side effect belongs where the state actually changes.
 *
 * Each refresher re-reads its kind's rows and hands the manager the full set,
 * so it is idempotent and order-independent — the tap can call it after any
 * committed change without knowing what changed.
 */
import { getDb } from '../db/index.js';
import { guestBehaviors } from '../mesh/activation.js';
import { ACTIVE_PROJECT_NODES } from '../projects/activeSql.js';
import type { VmcManager } from './vmc_receiver/manager.js';
import type { IFacialMocapManager } from './ifacialmocap_receiver/manager.js';
import type { BreathingManager } from './breathing/manager.js';
import type { ManualCalibrationManager } from './manual_calibration/manager.js';
import type { PoseStylizerManager } from './pose_stylizer/manager.js';
import type { BlendshapeLimiterManager } from './blendshape_limiter/manager.js';
import type { EmotionDetectionManager } from './emotion_detection/manager.js';
import type { LipsyncManager } from './lipsync/manager.js';
import type { TrackingManager } from './mediapipe_tracker/manager.js';
import type { ApiControllerManager } from './api_controller/manager.js';

// --- Manager singletons + setters ---

export let _vmc: VmcManager | null = null;
export function setVmcManager(m: VmcManager) {
  _vmc = m;
}

export let _ifacialMocap: IFacialMocapManager | null = null;
export function setIFacialMocapManager(m: IFacialMocapManager) {
  _ifacialMocap = m;
}

export let _breathing: BreathingManager | null = null;
export function setBreathingManager(m: BreathingManager) {
  _breathing = m;
}

export let _manualCalibration: ManualCalibrationManager | null = null;
export function setManualCalibrationManager(m: ManualCalibrationManager) {
  _manualCalibration = m;
}

export let _poseStylizer: PoseStylizerManager | null = null;
export function setPoseStylizerManager(m: PoseStylizerManager) {
  _poseStylizer = m;
}

export let _blendshapeLimiter: BlendshapeLimiterManager | null = null;
export function setBlendshapeLimiterManager(m: BlendshapeLimiterManager) {
  _blendshapeLimiter = m;
}

export let _emotionDetection: EmotionDetectionManager | null = null;
export function setEmotionDetectionManager(m: EmotionDetectionManager) {
  _emotionDetection = m;
}

export let _lipsync: LipsyncManager | null = null;
export function setLipsyncManager(m: LipsyncManager) {
  _lipsync = m;
}

export let _tracking: TrackingManager | null = null;
export function setTrackingManager(m: TrackingManager) {
  _tracking = m;
}

export let _apiController: ApiControllerManager | null = null;
export function setApiControllerManager(m: ApiControllerManager) {
  _apiController = m;
}

/** Relay a user-initiated clip playback control to collab peers. Injected by the
 *  entrypoint (avoids a routes→multiplayer import cycle); only the playback routes
 *  call it, so collab-applied playback can't echo back. */
// --- Component row mapping + refresh helpers ---

export function _mapBehaviorRow(r: Record<string, unknown>) {
  return {
    id: r.id as string,
    nodeId: r.node_id as string,
    kind: r.kind as string,
    enabled: (r.enabled as number) === 1,
    config: JSON.parse((r.config as string) || '{}'),
  };
}

/** The behaviors of `kinds` this server has to run: its own (rows), and those
 *  in mounted scenes that are switched on here (../mesh/activation.ts). */
const behaviorsOf = (...kinds: string[]) => [
  ...(
    getDb()
      .prepare(
        `SELECT * FROM behaviors WHERE node_id IN (${ACTIVE_PROJECT_NODES})
         AND kind IN (${kinds.map(() => '?').join(', ')})`
      )
      .all(...kinds) as Record<string, unknown>[]
  ).map(_mapBehaviorRow),
  ...guestBehaviors(kinds),
];

/** Every kind VmcManager runs (3D and 2D receiver, Learned Tracking):
 *  syncBehaviors stops every receiver missing from the set it is handed. */
export function refreshVmc() {
  _vmc?.syncBehaviors(
    behaviorsOf('vmc_receiver', 'vmc_receiver_2d', 'learned_tracker')
  );
}

export function refreshIFacialMocap() {
  _ifacialMocap?.syncBehaviors(behaviorsOf('ifacialmocap_receiver'));
}

export function refreshBreathing() {
  _breathing?.syncBehaviors(behaviorsOf('breathing'));
}

export function refreshManualCalibration() {
  _manualCalibration?.syncBehaviors(behaviorsOf('manual_calibration'));
}

export function refreshPoseStylizer() {
  _poseStylizer?.syncBehaviors(behaviorsOf('pose_stylizer'));
}

export function refreshBlendshapeLimiter() {
  _blendshapeLimiter?.syncBehaviors(behaviorsOf('blendshape_limiter'));
}

export function refreshEmotionDetection() {
  _emotionDetection?.syncBehaviors(behaviorsOf('emotion_detection'));
}

export function refreshLipsync() {
  _lipsync?.syncBehaviors(behaviorsOf('lipsync_processor'));
}

export function refreshTracking() {
  _tracking?.syncBehaviors(behaviorsOf('mediapipe_tracker'));
}

export function refreshApiController() {
  _apiController?.syncBehaviors(behaviorsOf('api_controller'));
}

export function refreshAllBehaviorManagers() {
  refreshVmc();
  refreshIFacialMocap();
  refreshBreathing();
  refreshManualCalibration();
  refreshPoseStylizer();
  refreshBlendshapeLimiter();
  refreshEmotionDetection();
  refreshLipsync();
  refreshTracking();
  refreshApiController();
}

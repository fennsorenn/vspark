/**
 * Project video output: how output pages render.
 *
 * First setting (decided by the user, 2026-12-14): compose scenes that are not
 * on air can render at a low frame rate, or not at all, while staying loaded
 * so OBS switches to them at once. Optional and per project (Settings → Video).
 *
 * The backend works out which pages are off air from their presence
 * documents and what OBS has on air — obs-websocket first, else an OBS
 * browser source's own event, the same chain as the audio output
 * ({@link onAirOf}) — and publishes them ({@link VideoRouteDoc}). A page whose
 * on-air state is unknown renders normally.
 */
import {
  onAirOf,
  type OnAirScenes,
  type ViewerPresenceDoc,
} from './audioOutput.js';

/** Default frame rate of an off-air scene. */
export const DEFAULT_OFF_AIR_FPS = 2;
/** Highest off-air frame rate the setting accepts. */
export const MAX_OFF_AIR_FPS = 30;

/** A project's video settings (Settings → Video). */
export interface VideoSettingsDoc {
  /** `vs:<projectId>` */
  id: string;
  projectId: string;
  /** Slow down compose scenes that are not on air. */
  offAirThrottle: boolean;
  /** Their frame rate while off air; 0 stops rendering. */
  offAirFps: number;
}

export const videoSettingsId = (projectId: string): string => `vs:${projectId}`;

export function defaultVideoSettings(projectId: string): VideoSettingsDoc {
  return {
    id: videoSettingsId(projectId),
    projectId,
    offAirThrottle: false,
    offAirFps: DEFAULT_OFF_AIR_FPS,
  };
}

/** The off-air rate as stored: a number from 0 to {@link MAX_OFF_AIR_FPS}. */
export function clampOffAirFps(v: unknown): number {
  const n =
    typeof v === 'number' && Number.isFinite(v) ? v : DEFAULT_OFF_AIR_FPS;
  return Math.min(MAX_OFF_AIR_FPS, Math.max(0, n));
}

/** Which pages render slowly right now (written by the backend). */
export interface VideoRouteDoc {
  /** `vr:<projectId>` */
  id: string;
  projectId: string;
  /** Presence ids of compose-scene pages known to be off air. */
  offAir: string[];
  /** Their frame rate; 0 = not at all. */
  fps: number;
}

export const videoRouteId = (projectId: string): string => `vr:${projectId}`;

/**
 * The route for a project. Only compose-scene viewers are slowed: camera
 * viewers and the audio page have no on-air scene of their own. Nothing is
 * slowed while the setting is off.
 */
export function routeVideo(
  settings: VideoSettingsDoc,
  presences: readonly ViewerPresenceDoc[],
  onAir: OnAirScenes
): VideoRouteDoc {
  const offAir = settings.offAirThrottle
    ? presences
        .filter((p) => p.page === 'compose' && onAirOf(p, onAir) === false)
        .map((p) => p.id)
        .sort()
    : [];
  return {
    id: videoRouteId(settings.projectId),
    projectId: settings.projectId,
    offAir,
    fps: clampOffAirFps(settings.offAirFps),
  };
}

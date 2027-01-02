/**
 * Shared playback of video and audio entities (`media_playback` documents).
 *
 * Every video/audio entity (a scene node's video or audio, a compose layer's
 * video or audio) has at most one playback document: playing / paused /
 * stopped, anchored to a wall-clock `startEpoch`. Nothing streams the position:
 * each peer derives it from the document and its own clock (the mesh
 * translates `startEpoch` onto it), so every viewer and the audio output play
 * the same frame. Like `clip_playback` (./clipPlayback.ts), and for the same
 * reason the arithmetic lives here, once, for the backend (which writes the
 * documents) and the players (which follow them).
 *
 * Writers are the backend's media commands (graph Media Control node, clip
 * event lanes, plugins) and its autoplay anchor; see
 * dev-notes/plans/setup-session-fixes.md, workstream D.
 */
import type { MediaCommand, MediaTargetKind } from './types.js';

/** An entity's playback state; its parent is the entity. */
export interface MediaPlaybackDoc {
  id: string;
  /** The entity's kind; on a spawned copy, that of the entity copied. */
  targetKind: MediaTargetKind;
  state: 'playing' | 'paused' | 'stopped';
  /** Wall-clock ms at which position 0 played (a clock field: each peer
   *  receives it on its own clock). Set while playing. */
  startEpoch: number | null;
  /** Position (s) while paused. */
  pausedAtT: number | null;
  /** A collection video played instead of the entity's own (a `play` /
   *  `restart` carrying `assetId`) until it ends or a `stop`. */
  sourceAssetId: string | null;
  /** Volume 0..1 set by a command; null = the entity's own setting. */
  volume: number | null;
  /** Mute set by a command; null = the entity's own setting. */
  muted: boolean | null;
  /** What started it: a command, or the autoplay anchor (layer shown). */
  origin: 'command' | 'autoplay';
}

/** The playback document's id for an entity. Derived, not minted, so two
 *  writers starting the same entity race on one document (see playbackDocId
 *  in ./clipPlayback.ts for the same choice). */
export const mediaPlaybackDocId = (targetId: string): string =>
  `mp:${targetId}`;

/** A stopped document for an entity: the starting point of every write. */
export function emptyMediaPlayback(
  targetKind: MediaTargetKind,
  targetId: string
): MediaPlaybackDoc {
  return {
    id: mediaPlaybackDocId(targetId),
    targetKind,
    state: 'stopped',
    startEpoch: null,
    pausedAtT: null,
    sourceAssetId: null,
    volume: null,
    muted: null,
    origin: 'command',
  };
}

/** Raw position (s, not wrapped by the media's duration) at `now`, or null
 *  when stopped. */
export function mediaPositionAt(
  doc: MediaPlaybackDoc,
  now: number
): number | null {
  if (doc.state === 'stopped') return null;
  if (doc.state === 'paused') return doc.pausedAtT ?? 0;
  if (doc.startEpoch == null) return 0;
  return (now - doc.startEpoch) / 1000;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/**
 * The document after a media command at wall time `now` (ms, the writer's
 * clock). Pure: returns `cur` itself when the command changes nothing (a play
 * while playing), so callers can skip the write.
 */
export function applyMediaCommand(
  cur: MediaPlaybackDoc,
  cmd: MediaCommand,
  now: number
): MediaPlaybackDoc {
  const playFrom = (
    t: number,
    sourceAssetId: string | null
  ): MediaPlaybackDoc => ({
    ...cur,
    state: 'playing',
    startEpoch: Math.round(now - t * 1000),
    pausedAtT: null,
    sourceAssetId,
    origin: 'command',
  });
  switch (cmd.action) {
    case 'play':
      if (cmd.assetId) return playFrom(0, cmd.assetId);
      if (cur.state === 'playing') return cur;
      if (cur.state === 'paused')
        return playFrom(cur.pausedAtT ?? 0, cur.sourceAssetId);
      return playFrom(0, null);
    case 'restart':
      return playFrom(0, cmd.assetId ?? cur.sourceAssetId);
    case 'pause': {
      if (cur.state !== 'playing') return cur;
      return {
        ...cur,
        state: 'paused',
        pausedAtT: mediaPositionAt(cur, now) ?? 0,
        startEpoch: null,
      };
    }
    case 'stop':
      if (cur.state === 'stopped' && cur.sourceAssetId === null) return cur;
      return {
        ...cur,
        state: 'stopped',
        startEpoch: null,
        pausedAtT: null,
        sourceAssetId: null,
        origin: 'command',
      };
    case 'seek': {
      const t = Math.max(0, cmd.t ?? 0);
      if (cur.state === 'playing') return playFrom(t, cur.sourceAssetId);
      // A seek while stopped or paused shows that frame, paused.
      return { ...cur, state: 'paused', pausedAtT: t, startEpoch: null };
    }
    case 'setVolume':
      return { ...cur, volume: clamp01(cmd.volume ?? 1) };
    case 'mute':
      return cur.muted === true ? cur : { ...cur, muted: true };
    case 'unmute':
      return cur.muted === false ? cur : { ...cur, muted: false };
  }
  return cur;
}

/** The document an autoplay anchor writes: playing the entity's own media
 *  from `now`, keeping command-set volume and mute. */
export function autoplayFrom(
  cur: MediaPlaybackDoc,
  now: number
): MediaPlaybackDoc {
  return {
    ...cur,
    state: 'playing',
    startEpoch: Math.round(now),
    pausedAtT: null,
    sourceAssetId: null,
    origin: 'autoplay',
  };
}

/** Where a player should be: `t` (s, within the media), whether it should be
 *  running, and whether a non-looping media has reached its end. */
export interface MediaTarget {
  t: number;
  playing: boolean;
  ended: boolean;
  stopped: boolean;
}

/**
 * The target for a player of a media `duration` s long (NaN / 0 while
 * unknown), looping or not. Null without a document: the player then holds
 * its first frame until a command or the autoplay anchor writes one.
 */
export function mediaTargetAt(
  doc: MediaPlaybackDoc | undefined,
  now: number,
  duration: number,
  loop: boolean
): MediaTarget | null {
  if (!doc) return null;
  if (doc.state === 'stopped')
    return { t: 0, playing: false, ended: false, stopped: true };
  const raw = Math.max(0, mediaPositionAt(doc, now) ?? 0);
  const known = Number.isFinite(duration) && duration > 0;
  // A swapped-in collection video plays once, never looping.
  const loops = loop && doc.sourceAssetId === null;
  if (known && loops) {
    return {
      t: raw % duration,
      playing: doc.state === 'playing',
      ended: false,
      stopped: false,
    };
  }
  if (known && raw >= duration)
    return { t: duration, playing: false, ended: true, stopped: false };
  return {
    t: raw,
    playing: doc.state === 'playing',
    ended: false,
    stopped: false,
  };
}

/** Above this much drift (s) a player seeks; below it, it nudges its rate. */
export const MEDIA_SEEK_THRESHOLD = 0.1;
/** Below this much drift (s) a player runs at normal speed. */
export const MEDIA_DRIFT_DEADBAND = 0.02;
/** Largest playback-rate nudge (±) while catching up. */
export const MEDIA_MAX_NUDGE = 0.05;

/**
 * How a running player catches up with `target` from `current` (both s):
 * seek when far off, otherwise a small playback-rate nudge (inaudible, no
 * stutter). With `loop`, drift is measured the short way round the loop.
 */
export function driftCorrection(
  current: number,
  target: number,
  duration: number,
  loop: boolean
): { seek: number | null; rate: number } {
  let diff = target - current;
  if (loop && Number.isFinite(duration) && duration > 0) {
    diff =
      ((((diff + duration / 2) % duration) + duration) % duration) -
      duration / 2;
  }
  if (Math.abs(diff) > MEDIA_SEEK_THRESHOLD) return { seek: target, rate: 1 };
  if (Math.abs(diff) < MEDIA_DRIFT_DEADBAND) return { seek: null, rate: 1 };
  const nudge = Math.max(
    -MEDIA_MAX_NUDGE,
    Math.min(MEDIA_MAX_NUDGE, diff * 0.5)
  );
  return { seek: null, rate: 1 + nudge };
}

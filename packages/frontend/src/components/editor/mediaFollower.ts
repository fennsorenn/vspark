/**
 * Players follow the shared playback state of their video/audio entity.
 *
 * Every <video>/<audio> of a media entity (compose video and audio layers, a
 * scene node's video) runs {@link followStep} a few times a second: it works
 * out where the entity should be right now from its `media_playback` document
 * (@vspark/shared/mediaPlayback) and brings the element there — seeking when
 * far off, nudging the playback rate when close, so every viewer, the editor
 * and the audio output play the same frame. The document is written by the
 * backend (commands, clip event lanes, autoplay); players never write it.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { useMeshSelector } from '@fennsorenn/mesh-react';
import { useCollection } from '../../mesh/useCollection';
import {
  driftCorrection,
  mediaPlaybackDocId,
  mediaTargetAt,
  type MediaPlaybackDoc,
  type MediaTarget,
} from '@vspark/shared/mediaPlayback';

/** The entity's playback document, live. */
export function useMediaPlayback(
  targetId: string
): MediaPlaybackDoc | undefined {
  const id = mediaPlaybackDocId(targetId);
  return useMeshSelector(
    useCollection<MediaPlaybackDoc>('media_playback'),
    id,
    (c) => c.get(id)
  );
}

/** What {@link followStep} needs of a media element (an HTMLMediaElement). */
export interface Followable {
  currentTime: number;
  duration: number;
  paused: boolean;
  playbackRate: number;
  play(): Promise<void> | void;
  pause(): void;
}

/** How far a paused element may sit from its target before it is moved. */
const PAUSED_TOLERANCE = 0.05;

/**
 * One follow step at wall time `now`: bring `el` to where `doc` says the
 * entity is. Returns the target (null without a document: the element then
 * holds where it is, paused — until a command or the autoplay anchor).
 */
export function followStep(
  el: Followable,
  doc: MediaPlaybackDoc | undefined,
  loop: boolean,
  now: number
): MediaTarget | null {
  const target = mediaTargetAt(doc, now, el.duration, loop);
  if (!target) {
    if (!el.paused) el.pause();
    return null;
  }
  if (!target.playing) {
    if (!el.paused) el.pause();
    if (el.playbackRate !== 1) el.playbackRate = 1;
    if (Math.abs(el.currentTime - target.t) > PAUSED_TOLERANCE)
      el.currentTime = target.t;
    return target;
  }
  if (el.paused) {
    el.currentTime = target.t;
    el.playbackRate = 1;
    const p = el.play();
    if (p && typeof (p as Promise<void>).catch === 'function')
      (p as Promise<void>).catch(() => {
        /* autoplay blocked until a user gesture: the next step retries */
      });
    return target;
  }
  const fix = driftCorrection(el.currentTime, target.t, el.duration, loop);
  if (fix.seek !== null) el.currentTime = fix.seek;
  if (el.playbackRate !== fix.rate) el.playbackRate = fix.rate;
  return target;
}

/** How often a player re-checks its position (ms). */
export const FOLLOW_INTERVAL_MS = 100;

/** The parts of a target a player renders from (end / stop state). */
export interface FollowState {
  stopped: boolean;
  ended: boolean;
}

/**
 * Keep the element in `ref` following `doc`. Re-checks on every document
 * change, when the element has loaded its media, and every
 * {@link FOLLOW_INTERVAL_MS}. Returns whether the entity is stopped or has
 * ended (a video may hide then).
 */
export function useMediaFollower(
  ref: RefObject<HTMLMediaElement | null>,
  doc: MediaPlaybackDoc | undefined,
  loop: boolean,
  /** Changes when the element's source changes (re-follow once loaded). */
  src: string | null
): FollowState {
  const [state, setState] = useState<FollowState>({
    stopped: false,
    ended: false,
  });
  const docRef = useRef(doc);
  docRef.current = doc;
  const loopRef = useRef(loop);
  loopRef.current = loop;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const step = () => {
      const t = followStep(el, docRef.current, loopRef.current, Date.now());
      const next = { stopped: !!t?.stopped, ended: !!t?.ended };
      setState((cur) =>
        cur.stopped === next.stopped && cur.ended === next.ended ? cur : next
      );
    };
    step();
    el.addEventListener('loadedmetadata', step);
    const timer = setInterval(step, FOLLOW_INTERVAL_MS);
    return () => {
      el.removeEventListener('loadedmetadata', step);
      clearInterval(timer);
    };
  }, [ref, doc, loop, src]);

  return state;
}

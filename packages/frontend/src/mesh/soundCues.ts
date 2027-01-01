/**
 * One-shot sounds (`sound_cue` messages in the project's mailbox): a graph's
 * Play Sound node — or an Action's "Play sound" response — plays a collection
 * sound in every tab of the project that may play audio, with no entity in the
 * scene. Like media commands these are events, not state: nothing
 * keeps them, so a tab that connects later never replays an old sound.
 *
 * Mounted by the viewer page and the audio page (audible where the project's
 * audio route plays sounds — one page, see audio/output.ts) and the editor
 * (audible only with audio preview on).
 *
 * A cue plays a collection asset (`assetId`) or generated audio (`audio`, a
 * mesh blob — e.g. a plugin's text-to-speech), whose bytes this tab fetches
 * over the mesh from whoever sent it the cue.
 * A `stop` cue stops the earlier cue with that `cueId` if it is still playing.
 */
import { useEffect, useRef } from 'react';
import { participantServer } from '@fennsorenn/mesh';
import { useMesh } from '@fennsorenn/mesh-react';
import { soundCueId } from '@vspark/shared';
import type { BlobRefValue, SoundCue } from '@vspark/shared/types';
import { useMediaStore } from '../store/mediaStore';
import { applySink } from '../audio/output';
import { assetNow } from './assets';

/** The URL of a collection asset, or null when this tab doesn't know it. */
export function assetUrl(assetId: string): string | null {
  return assetNow(assetId)?.url ?? null;
}

/** Cues still playing in this tab, by cue id (so a `stop` cue can find them). */
const playing = new Map<string, HTMLAudioElement>();
/** Per element: release what it holds (its object URL). */
const releases = new WeakMap<HTMLAudioElement, () => void>();

/** Fetches a mesh blob's bytes (the tab's `peer.blobs.fetch`). */
export type BlobFetcher = (
  ref: BlobRefValue
) => Promise<{ bytes: Uint8Array; mime: string }>;

const isBlobRef = (v: unknown): v is BlobRefValue =>
  !!v &&
  typeof v === 'object' &&
  typeof (v as BlobRefValue).$blob === 'string' &&
  typeof (v as BlobRefValue).mime === 'string';

/** Play one cue (exported for tests). Generated audio starts once its bytes
 *  arrived; a `stop` before then cancels it. */
export function playSoundCue(
  cue: SoundCue,
  fetchBlob?: BlobFetcher
): HTMLAudioElement | null {
  const assetSrc = cue.assetId ? assetUrl(cue.assetId) : null;
  const ref = !cue.assetId && isBlobRef(cue.audio) ? cue.audio : null;
  if (!assetSrc && !(ref && fetchBlob)) return null;
  const el = new Audio();
  // An output window plays to the device the audio settings chose.
  const sinkId = useMediaStore.getState().outputAudio.sinkId;
  if (sinkId !== null) applySink(el, sinkId);
  el.volume =
    typeof cue.volume === 'number' ? Math.max(0, Math.min(1, cue.volume)) : 1;
  playing.set(cue.cueId, el);
  let objectUrl: string | null = null;
  const done = () => {
    if (playing.get(cue.cueId) === el) playing.delete(cue.cueId);
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  };
  releases.set(el, done);
  el.addEventListener('ended', done);
  el.addEventListener('error', done);
  const start = (src: string) => {
    el.src = src;
    void el.play().catch(() => {
      /* autoplay may be blocked until a user gesture; nothing to retry */
      done();
    });
  };
  if (assetSrc) start(assetSrc);
  else
    fetchBlob!(ref!).then(
      (blob) => {
        if (playing.get(cue.cueId) !== el) return; // stopped meanwhile
        objectUrl = URL.createObjectURL(
          new Blob([blob.bytes as Uint8Array<ArrayBuffer>], {
            type: blob.mime || ref!.mime,
          })
        );
        start(objectUrl);
      },
      () => done()
    );
  return el;
}

/** Stop a playing cue in this tab (exported for tests). */
export function stopSoundCue(cueId: string): void {
  const el = playing.get(cueId);
  if (!el) return;
  playing.delete(cueId);
  el.pause();
  el.removeAttribute('src');
  el.load();
  releases.get(el)?.();
}

/** Apply one cue: play, or stop (exported for tests). */
export function applySoundCue(
  cue: SoundCue,
  audible: boolean,
  fetchBlob?: BlobFetcher
): void {
  if (cue.action === 'stop') stopSoundCue(cue.cueId);
  else if (audible) playSoundCue(cue, fetchBlob);
}

/** Play the project's sound cues while `audible`. */
export function useSoundCues(
  projectId: string | null | undefined,
  audible: boolean
): void {
  const peer = useMesh();
  const audibleRef = useRef(audible);
  audibleRef.current = audible;
  useEffect(() => {
    if (!projectId) return;
    const since = Date.now();
    const sub = peer.mailboxes
      .open('sound_cue', soundCueId(projectId), {
        home: participantServer(peer.id),
      })
      .subscribe(({ at, data }) => {
        // The mailbox keeps a cue for a few seconds: one from before this page
        // listened isn't for it.
        if (at < since) return;
        applySoundCue(data as unknown as SoundCue, audibleRef.current, (ref) =>
          peer.blobs.fetch(ref)
        );
      });
    return () => sub.unsubscribe();
  }, [peer, projectId]);
}

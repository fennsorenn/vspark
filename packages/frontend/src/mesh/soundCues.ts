/**
 * One-shot sounds (`sound_cue` documents on the `control` channel): a graph's
 * Play Sound node — or an Action's "Play sound" response — plays a collection
 * sound in every tab of the project that may play audio, with no entity in the
 * scene. Like media commands these are events, not state: the collection keeps
 * nothing, so a tab that connects later never replays an old sound.
 *
 * Mounted by the viewer page (always audible) and the editor (audible only with
 * audio preview on) — the same audibility gate as video and audio entities.
 *
 * A cue plays a collection asset (`assetId`) or generated audio (`audio`, a
 * mesh blob — e.g. a plugin's text-to-speech), whose bytes this tab fetches
 * over the mesh from whoever sent it the cue.
 * A `stop` cue stops the earlier cue with that `cueId` if it is still playing.
 */
import { useEffect, useRef } from 'react';
import { useMesh } from '@vspark/mesh-react';
import type { BlobRefValue, SoundCue } from '@vspark/shared/types';
import { useEditorStore } from '../store/editorStore';
import { useConnectionsStore } from '../store/connectionsStore';
import { getCollabScenes } from '../api/client';

/** The URL of a collection asset, or null when this tab doesn't know it. */
export function assetUrl(assetId: string): string | null {
  return (
    useEditorStore.getState().assets.find((a) => a.id === assetId)?.url ?? null
  );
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

/** Is this cue for a tab of `projectId`? A project's own cue is; so is an
 *  author's copy for a shared scene (`sceneId`) that this project mounts.
 *  The author's own tabs skip that copy: they play the project cue. */
export function cueIsFor(cue: SoundCue, projectId: string): boolean {
  if (!cue.sceneId) return cue.projectId === projectId;
  const link = useConnectionsStore.getState().collabScenes[cue.sceneId];
  return link?.role === 'mounted' && link.projectId === projectId;
}

/** Apply one cue document: play, or stop (exported for tests). */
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
  // Which shared scenes this project mounts (for collaborators' cues). The
  // editor loads these for its scene tree; a viewer page would not otherwise.
  useEffect(() => {
    if (!projectId) return;
    void getCollabScenes()
      .then((l) => useConnectionsStore.getState().setCollabScenes(l))
      .catch(() => {});
  }, [projectId]);
  useEffect(() => {
    if (!projectId) return;
    return peer.collection<SoundCue>('sound_cue').observe('**', (c) => {
      if (c.op === 'remove' || !c.doc || !cueIsFor(c.doc, projectId)) return;
      applySoundCue(c.doc, audibleRef.current, (ref) => peer.blobs.fetch(ref));
    });
  }, [peer, projectId]);
}

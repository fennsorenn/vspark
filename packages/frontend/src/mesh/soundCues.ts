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
 * A cue plays a collection asset (`assetId`) or transient audio by `url`
 * (generated audio the backend holds briefly, e.g. a plugin's text-to-speech).
 * A `stop` cue stops the earlier cue with that `cueId` if it is still playing.
 */
import { useEffect, useRef } from 'react';
import { useMesh } from '@vspark/mesh-react';
import type { SoundCue } from '@vspark/shared/types';
import { useEditorStore } from '../store/editorStore';

/** The URL of a collection asset, or null when this tab doesn't know it. */
export function assetUrl(assetId: string): string | null {
  return (
    useEditorStore.getState().assets.find((a) => a.id === assetId)?.url ?? null
  );
}

/** Cues still playing in this tab, by cue id (so a `stop` cue can find them). */
const playing = new Map<string, HTMLAudioElement>();

/** Where a cue's audio comes from, or null when this tab can't resolve it.
 *  Only same-origin transient URLs are accepted. */
function cueUrl(cue: SoundCue): string | null {
  if (cue.assetId) return assetUrl(cue.assetId);
  if (
    typeof cue.url === 'string' &&
    cue.url.startsWith('/api/media/transient/')
  )
    return cue.url;
  return null;
}

/** Play one cue (exported for tests). */
export function playSoundCue(cue: SoundCue): HTMLAudioElement | null {
  const url = cueUrl(cue);
  if (!url) return null;
  const el = new Audio(url);
  el.volume =
    typeof cue.volume === 'number' ? Math.max(0, Math.min(1, cue.volume)) : 1;
  playing.set(cue.cueId, el);
  const done = () => {
    if (playing.get(cue.cueId) === el) playing.delete(cue.cueId);
  };
  el.addEventListener('ended', done);
  el.addEventListener('error', done);
  void el.play().catch(() => {
    /* autoplay may be blocked until a user gesture; nothing to retry */
    done();
  });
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
}

/** Apply one cue document: play, or stop (exported for tests). */
export function applySoundCue(cue: SoundCue, audible: boolean): void {
  if (cue.action === 'stop') stopSoundCue(cue.cueId);
  else if (audible) playSoundCue(cue);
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
    return peer.collection<SoundCue>('sound_cue').observe('**', (c) => {
      if (c.op === 'remove' || !c.doc || c.doc.projectId !== projectId) return;
      applySoundCue(c.doc, audibleRef.current);
    });
  }, [peer, projectId]);
}

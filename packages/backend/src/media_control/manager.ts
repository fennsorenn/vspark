/**
 * Media-control bus.
 *
 * A fire-and-forget command channel parallel to the runtime-override and
 * data-channel buses. Where those carry *state* (held scalar values re-applied
 * each frame), this carries *commands* — play / pause / stop / restart / seek /
 * setVolume / mute — which the scalar buses can't express. Signal-graph nodes
 * (and the track-clip event lane, client-side) dispatch through here; the
 * frontend media registry applies the command to the live <video>/<audio>
 * element.
 *
 * Stateless by design: no snapshot on connect (a late joiner shouldn't replay
 * past one-shots) and no SQLite. That is why commands ride the mesh CONTROL
 * channel — reliable but unstamped and UNRETAINED — rather than the retained
 * `runtime` channel the override and data-field buses use. See mesh/runtime.ts.
 *
 * It used to broadcast on `/ws` and be relayed a second time to collab peers
 * through `runtime_control`. One publish now reaches both: the command is
 * parented to its target, so it rides the same subtree grants everything else
 * on that entity does.
 *
 * See dev-notes/modules/media.md.
 */
import { randomUUID } from 'node:crypto';
import {
  CONTROL_CHANNEL,
  mediaControlCollection,
  soundCueCollection,
} from '../mesh/runtime.js';
import type { MediaCommand, MediaTargetKind } from '@vspark/shared';
import { transientAudio, transientUrl } from './transient.js';

export class MediaControlManager {
  /** Dispatch a media command to every peer holding the target. No-op without
   *  a target, or before the mesh is up. */
  dispatch(
    targetKind: MediaTargetKind,
    targetId: string,
    command: MediaCommand
  ): void {
    if (!targetId) return;
    mediaControlCollection()?.set(
      targetId,
      '',
      { id: targetId, targetKind, targetId, command },
      { channel: CONTROL_CHANNEL }
    );
  }

  /** Play a collection sound once in every tab of the project that may play
   *  audio — no entity needed. No-op without a project or asset, or before the
   *  mesh is up. */
  playSound(projectId: string, assetId: string, volume?: number): void {
    if (!projectId || !assetId) return;
    soundCueCollection()?.set(
      projectId,
      '',
      {
        id: projectId,
        projectId,
        assetId,
        ...(typeof volume === 'number' && Number.isFinite(volume)
          ? { volume: Math.max(0, Math.min(1, volume)) }
          : {}),
        cueId: randomUUID(),
      },
      { channel: CONTROL_CHANNEL }
    );
  }

  /** Play generated audio (not a collection asset) once in every tab of the
   *  project that may play audio: the bytes are held as transient audio and
   *  the cue carries their URL. Returns the cue id (for `stopCue`), or null
   *  before the mesh is up / without a project. Throws on invalid audio. */
  playAudio(
    projectId: string,
    data: Buffer,
    mime: string,
    volume?: number
  ): string | null {
    if (!projectId) return null;
    const col = soundCueCollection();
    if (!col) return null;
    const id = transientAudio.put(data, mime);
    const cueId = randomUUID();
    col.set(
      projectId,
      '',
      {
        id: projectId,
        projectId,
        url: transientUrl(id),
        ...(typeof volume === 'number' && Number.isFinite(volume)
          ? { volume: Math.max(0, Math.min(1, volume)) }
          : {}),
        cueId,
      },
      { channel: CONTROL_CHANNEL }
    );
    return cueId;
  }

  /** Stop an earlier cue in every tab still playing it. */
  stopCue(projectId: string, cueId: string): void {
    if (!projectId || !cueId) return;
    soundCueCollection()?.set(
      projectId,
      '',
      { id: projectId, projectId, action: 'stop', cueId },
      { channel: CONTROL_CHANNEL }
    );
  }
}

export const mediaControlManager = new MediaControlManager();

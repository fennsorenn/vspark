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
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CONTROL_CHANNEL,
  mediaControlCollection,
  meshBlobs,
  soundCueCollection,
  type SoundCueDoc,
} from '../mesh/runtime.js';
import type {
  BlobRefValue,
  MediaCommand,
  MediaTargetKind,
} from '@vspark/shared';
import { getDb } from '../db/index.js';
import { soundSharedLinks } from '../multiplayer/collabScene.js';

/** Largest generated sound; bigger audio belongs in the collection. */
export const GENERATED_AUDIO_MAX_BYTES = 50 * 1024 * 1024;
/** How long the mesh holds generated audio for tabs to fetch. */
export const GENERATED_AUDIO_TTL_MS = 10 * 60 * 1000;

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
    const col = soundCueCollection();
    if (!col) return;
    const cue = {
      projectId,
      ...(typeof volume === 'number' && Number.isFinite(volume)
        ? { volume: Math.max(0, Math.min(1, volume)) }
        : {}),
      cueId: randomUUID(),
    };
    col.set(
      projectId,
      '',
      { id: projectId, ...cue, assetId },
      { channel: CONTROL_CHANNEL }
    );
    // Collaborators don't have our asset: their copy carries its bytes.
    this.toCollaborators(projectId, cue, () => {
      const audio = this.assetBlob(assetId);
      return audio ? { audio } : null;
    });
  }

  /** Hold generated audio as a mesh blob for a few minutes, for tabs to
   *  fetch by the returned reference. Null before the mesh is up. Throws on
   *  empty, oversized or non-audio data. */
  holdAudio(data: Buffer, mime: string): BlobRefValue | null {
    const blobs = meshBlobs();
    if (!blobs) return null;
    if (!Buffer.isBuffer(data) || data.length === 0)
      throw new Error('generated audio: empty data');
    if (data.length > GENERATED_AUDIO_MAX_BYTES)
      throw new Error(
        `generated audio: larger than ${GENERATED_AUDIO_MAX_BYTES} bytes`
      );
    if (!/^audio\/[\w.+-]+$/.test(mime))
      throw new Error(`generated audio: not an audio type: ${mime}`);
    const hash = createHash('sha256').update(data).digest('hex');
    return blobs.putHashed(hash, new Uint8Array(data), mime, {
      ttlMs: GENERATED_AUDIO_TTL_MS,
    });
  }

  /** Play generated audio (not a collection asset) once in every tab of the
   *  project that may play audio: the bytes are held as a mesh blob and the
   *  cue carries its reference, which the tabs fetch over the mesh. Returns
   *  the cue id (for `stopCue`), or null before the mesh is up / without a
   *  project. Throws on invalid audio. */
  playAudio(
    projectId: string,
    data: Buffer,
    mime: string,
    volume?: number
  ): string | null {
    if (!projectId) return null;
    const col = soundCueCollection();
    if (!col) return null;
    const audio = this.holdAudio(data, mime);
    if (!audio) return null;
    const cueId = randomUUID();
    col.set(
      projectId,
      '',
      {
        id: projectId,
        projectId,
        audio,
        ...(typeof volume === 'number' && Number.isFinite(volume)
          ? { volume: Math.max(0, Math.min(1, volume)) }
          : {}),
        cueId,
      },
      { channel: CONTROL_CHANNEL }
    );
    this.toCollaborators(
      projectId,
      {
        projectId,
        ...(typeof volume === 'number' && Number.isFinite(volume)
          ? { volume: Math.max(0, Math.min(1, volume)) }
          : {}),
        cueId,
      },
      () => ({ audio })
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
    this.toCollaborators(
      projectId,
      { projectId, action: 'stop', cueId },
      () => ({})
    );
  }

  /** The copy of a cue for the peers that mount one of this project's shared
   *  scenes, where the author turned that on for the link. Addressed to that
   *  peer alone (`to`): the scene's collab grant covers every peer that mounts
   *  it, so an unaddressed copy would reach the ones that have it off too. The
   *  mounting server passes it on to its own tabs (relayCollaboratorCues).
   *  `extra` adds what the copy plays; null skips it (nothing to send). */
  private toCollaborators(
    projectId: string,
    cue: Omit<SoundCueDoc, 'id'>,
    extra: () => Partial<SoundCueDoc> | null
  ): void {
    const col = soundCueCollection();
    if (!col) return;
    let links: { sceneId: string; peerId: string }[];
    try {
      links = soundSharedLinks(projectId);
    } catch {
      return; // no database (yet): nothing is shared
    }
    if (!links.length) return;
    const more = extra();
    if (!more) return;
    for (const { sceneId, peerId } of links) {
      const id = `${sceneId}:sound`;
      col.set(
        id,
        '',
        { ...cue, ...more, id, sceneId },
        { channel: CONTROL_CHANNEL, to: peerId }
      );
    }
  }

  /** A collection sound as a mesh blob (for collaborators), or null when the
   *  asset or its file is gone. */
  private assetBlob(assetId: string): BlobRefValue | null {
    const blobs = meshBlobs();
    const row = getDb()
      .prepare('SELECT stored_path, mime_type FROM asset_files WHERE id = ?')
      .get(assetId) as { stored_path: string; mime_type: string } | undefined;
    if (!blobs || !row?.stored_path) return null;
    try {
      const data = readFileSync(join(process.cwd(), row.stored_path));
      if (data.length === 0 || data.length > GENERATED_AUDIO_MAX_BYTES)
        return null;
      const hash = createHash('sha256').update(data).digest('hex');
      return blobs.putHashed(hash, new Uint8Array(data), row.mime_type, {
        ttlMs: GENERATED_AUDIO_TTL_MS,
      });
    } catch {
      return null;
    }
  }
}

export const mediaControlManager = new MediaControlManager();

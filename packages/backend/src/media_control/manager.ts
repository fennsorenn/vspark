/**
 * Media commands and one-shot sounds.
 *
 * Media commands — play / pause / stop / restart / seek / setVolume / mute —
 * from signal-graph nodes, clip event lanes (track_clips/mediaEvents.ts) and
 * plugins land here and update the entity's shared playback state, the
 * `media_playback` document (@vspark/shared/mediaPlayback). Every player
 * (viewers, the editor, the audio output) follows that document, so they all
 * play the same frame, and a viewer that connects later picks up where the
 * others are. It used to be a fire-and-forget `media_control` event that each
 * tab applied on its own, at its own moment.
 *
 * One-shot sounds (`sound_cue`) have no entity: they are messages.
 *
 * See dev-notes/modules/media.md.
 */
import { isSpawnId } from '@vspark/shared/spawn';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  applyMediaCommand,
  emptyMediaPlayback,
  mediaPlaybackDocId,
  type MediaPlaybackDoc,
} from '@vspark/shared/mediaPlayback';
import { getMeshCollection } from '../mesh/index.js';
import {
  meshBlobs,
  soundCueBox,
  type SoundCueMessage,
} from '../mesh/runtime.js';
import {
  type BlobRefValue,
  type MediaCommand,
  type MediaTargetKind,
} from '@vspark/shared';
import { getDb } from '../db/index.js';
import { soundSharedScenes } from '../multiplayer/collabScene.js';
import { putDoc } from '../mesh/stored.js';

/** Largest generated sound; bigger audio belongs in the collection. */
export const GENERATED_AUDIO_MAX_BYTES = 50 * 1024 * 1024;
/** How long the mesh holds generated audio for tabs to fetch. */
export const GENERATED_AUDIO_TTL_MS = 10 * 60 * 1000;

const playbackCol = () => getMeshCollection('media_playback');

/** An entity's playback document, if it has one. */
export function mediaPlaybackOf(
  targetId: string
): MediaPlaybackDoc | undefined {
  return playbackCol()?.get(mediaPlaybackDocId(targetId)) as
    | MediaPlaybackDoc
    | undefined;
}

/** Write an entity's playback document. Playback is a view action, not a
 *  document edit: never undoable (like clip transport). */
export function putMediaPlayback(
  targetId: string,
  doc: MediaPlaybackDoc
): void {
  const col = playbackCol();
  if (col)
    putDoc(col, doc, {
      undo: false,
      // (A spawned copy's hangs off the spawn document.)
      parent: {
        rtype: isSpawnId(targetId) ? 'spawn' : doc.targetKind,
        id: targetId,
      },
    });
}

const volumeOf = (volume: number | undefined): { volume?: number } =>
  typeof volume === 'number' && Number.isFinite(volume)
    ? { volume: Math.max(0, Math.min(1, volume)) }
    : {};

export class MediaControlManager {
  /** Apply a media command to the target's shared playback state, as of
   *  `now` (ms; a clip event lane passes the moment its marker was crossed).
   *  No-op without a target, before the mesh is up, or when the command
   *  changes nothing. */
  dispatch(
    targetKind: MediaTargetKind,
    targetId: string,
    command: MediaCommand,
    now = Date.now()
  ): void {
    if (!targetId) return;
    const cur =
      mediaPlaybackOf(targetId) ?? emptyMediaPlayback(targetKind, targetId);
    const next = applyMediaCommand(cur, command, now);
    if (next !== cur || !mediaPlaybackOf(targetId))
      putMediaPlayback(targetId, next);
  }

  /** Play a collection sound once in every tab of the project that may play
   *  audio — no entity needed. No-op without a project or asset, or before the
   *  mesh is up. */
  playSound(projectId: string, assetId: string, volume?: number): void {
    if (!projectId || !assetId) return;
    const cue = { projectId, ...volumeOf(volume), cueId: randomUUID() };
    if (!this.toTabs({ ...cue, assetId })) return;
    // Collaborators don't have our asset: their copy carries its bytes.
    this.toCollaborators(cue, () => {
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
    const audio = this.holdAudio(data, mime);
    if (!audio) return null;
    const cue = { projectId, audio, ...volumeOf(volume), cueId: randomUUID() };
    if (!this.toTabs(cue)) return null;
    this.toCollaborators(cue);
    return cue.cueId;
  }

  /** Stop an earlier cue in every tab still playing it. */
  stopCue(projectId: string, cueId: string): void {
    if (!projectId || !cueId) return;
    const cue = { projectId, action: 'stop' as const, cueId };
    if (this.toTabs(cue)) this.toCollaborators(cue);
  }

  /** Send a cue to the project's tabs. False before the mesh is up. */
  private toTabs(cue: SoundCueMessage): boolean {
    const box = soundCueBox({ rtype: 'project', id: cue.projectId });
    box?.send({ ...cue }, { quiet: true });
    return !!box;
  }

  /** The copy of a cue for the servers that mount one of this project's shared
   *  scenes, in that scene's mailbox. Only the peers for which the author
   *  turned sounds on may read it (mesh/collab.ts); each passes it on to its
   *  own tabs (relayCollaboratorCues). `extra` adds what only the copy needs;
   *  null skips it (nothing to send). */
  private toCollaborators(
    cue: SoundCueMessage,
    extra: () => Partial<SoundCueMessage> | null = () => ({})
  ): void {
    let scenes: string[];
    try {
      scenes = soundSharedScenes(cue.projectId);
    } catch {
      return; // no database (yet): nothing is shared
    }
    if (!scenes.length) return;
    const more = extra();
    if (!more) return;
    for (const id of scenes)
      soundCueBox({ rtype: 'scene_node', id })?.send(
        { ...cue, ...more },
        { quiet: true }
      );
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

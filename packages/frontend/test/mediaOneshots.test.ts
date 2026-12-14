/**
 * Media one-shots on the client: a sound cue plays the collection asset on a
 * transient audio element. (A play command carrying an asset now swaps the
 * video through the entity's shared playback: mediaFollower.test.ts.)
 */
import { seedEditor } from './helpers/mesh';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useEditorStore } from '../src/store/editorStore';
import {
  applySoundCue,
  playSoundCue,
  stopSoundCue,
} from '../src/mesh/soundCues';
import type { AssetFile } from '../src/api/client';

const asset = (id: string, kind: AssetFile['kind']): AssetFile => ({
  id,
  projectId: 'p1',
  name: id,
  storedPath: id,
  url: `/assets/${id}`,
  mimeType: kind === 'audio' ? 'audio/mpeg' : 'video/mp4',
  kind,
  metadata: null,
});

beforeEach(() => {
  seedEditor({
    projectId: 'p1',
    assets: [asset('ding', 'audio'), asset('clip', 'video')],
  });
});

describe('sound cues', () => {
  it('plays the asset at the cue volume', () => {
    const play = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockResolvedValue(undefined);
    const el = playSoundCue({
      id: 'p1',
      projectId: 'p1',
      assetId: 'ding',
      volume: 0.4,
      cueId: 'c1',
    });
    expect(el?.src).toContain('/assets/ding');
    expect(el?.volume).toBeCloseTo(0.4);
    expect(play).toHaveBeenCalled();
    play.mockRestore();
  });

  it('ignores an asset this tab does not know', () => {
    expect(
      playSoundCue({ id: 'p1', projectId: 'p1', assetId: 'nope', cueId: 'c' })
    ).toBeNull();
  });

  it('plays generated audio fetched as a mesh blob', async () => {
    const play = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockResolvedValue(undefined);
    const create = vi.fn(() => 'blob:tts-1');
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const ref = { $blob: 'a'.repeat(64), mime: 'audio/wav', size: 3 };
    const fetchBlob = vi.fn(async () => ({
      bytes: new Uint8Array([1, 2, 3]),
      mime: 'audio/wav',
    }));
    const el = playSoundCue(
      { id: 'p1', projectId: 'p1', audio: ref, cueId: 't1' },
      fetchBlob
    );
    expect(fetchBlob).toHaveBeenCalledWith(ref);
    await Promise.resolve();
    await Promise.resolve();
    expect(el?.src).toBe('blob:tts-1');
    expect(play).toHaveBeenCalled();
    stopSoundCue('t1');
    expect(revoke).toHaveBeenCalledWith('blob:tts-1');
    // Without a way to fetch blobs (or without audio) there is nothing to play.
    expect(
      playSoundCue({ id: 'p1', projectId: 'p1', audio: ref, cueId: 't2' })
    ).toBeNull();
    play.mockRestore();
  });

  it('a stop before the bytes arrive cancels the sound', async () => {
    const play = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockResolvedValue(undefined);
    let release!: (b: { bytes: Uint8Array; mime: string }) => void;
    const fetchBlob = () =>
      new Promise<{ bytes: Uint8Array; mime: string }>((r) => (release = r));
    const ref = { $blob: 'b'.repeat(64), mime: 'audio/wav', size: 1 };
    playSoundCue(
      { id: 'p1', projectId: 'p1', audio: ref, cueId: 't3' },
      fetchBlob
    );
    stopSoundCue('t3');
    release({ bytes: new Uint8Array([1]), mime: 'audio/wav' });
    await Promise.resolve();
    await Promise.resolve();
    expect(play).not.toHaveBeenCalled();
    play.mockRestore();
  });

  it('a stop cue stops the playing cue, whether or not this tab is audible', () => {
    const play = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockResolvedValue(undefined);
    const pause = vi
      .spyOn(HTMLMediaElement.prototype, 'pause')
      .mockImplementation(() => {});
    const load = vi
      .spyOn(HTMLMediaElement.prototype, 'load')
      .mockImplementation(() => {});
    applySoundCue(
      { id: 'p1', projectId: 'p1', assetId: 'ding', cueId: 's1' },
      true
    );
    expect(play).toHaveBeenCalledTimes(1);
    applySoundCue(
      { id: 'p1', projectId: 'p1', action: 'stop', cueId: 's1' },
      false
    );
    expect(pause).toHaveBeenCalledTimes(1);
    // Already stopped: a second stop does nothing.
    applySoundCue(
      { id: 'p1', projectId: 'p1', action: 'stop', cueId: 's1' },
      true
    );
    expect(pause).toHaveBeenCalledTimes(1);
    // Not audible: a play cue does not play.
    applySoundCue(
      { id: 'p1', projectId: 'p1', assetId: 'ding', cueId: 's2' },
      false
    );
    expect(play).toHaveBeenCalledTimes(1);
    play.mockRestore();
    pause.mockRestore();
    load.mockRestore();
  });
});

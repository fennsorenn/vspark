/**
 * Media one-shots on the client: a sound cue plays the collection asset on a
 * transient audio element; a play command carrying an asset swaps that video
 * into the target's player (playSource) instead of plain play.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useEditorStore } from '../src/store/editorStore';
import {
  applySoundCue,
  cueIsFor,
  playSoundCue,
  stopSoundCue,
} from '../src/mesh/soundCues';
import {
  dispatchMediaCommand,
  registerMedia,
  type MediaHandle,
} from '../src/components/editor/mediaRegistry';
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
  useEditorStore.setState({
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

describe('video swap', () => {
  const handle = (): MediaHandle & {
    playSource: ReturnType<typeof vi.fn>;
  } => ({
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    restart: vi.fn(),
    seek: vi.fn(),
    setVolume: vi.fn(),
    mute: vi.fn(),
    unmute: vi.fn(),
    playSource: vi.fn(),
  });

  it('a play with an asset plays that video instead', () => {
    const h = handle();
    const off = registerMedia('v1', h);
    dispatchMediaCommand('v1', { action: 'play', assetId: 'clip' });
    expect(h.playSource).toHaveBeenCalledWith('/assets/clip');
    expect(h.play).not.toHaveBeenCalled();
    off();
  });

  it('an unknown asset falls back to the plain action', () => {
    const h = handle();
    const off = registerMedia('v1', h);
    dispatchMediaCommand('v1', { action: 'restart', assetId: 'nope' });
    expect(h.restart).toHaveBeenCalled();
    expect(h.playSource).not.toHaveBeenCalled();
    off();
  });
});

describe('cueIsFor', () => {
  it('plays a project cue in its project, and a scene copy where the scene is mounted', async () => {
    const { useConnectionsStore } =
      await import('../src/store/connectionsStore');
    useConnectionsStore.getState().setCollabScenes([
      { sceneId: 'mine', peerId: 'B', role: 'author', projectId: 'pA' },
      { sceneId: 'theirs', peerId: 'A', role: 'mounted', projectId: 'pB' },
    ]);
    const cue = { id: 'x', projectId: 'pA', cueId: 'c' };
    expect(cueIsFor(cue, 'pA')).toBe(true);
    expect(cueIsFor(cue, 'pB')).toBe(false);
    // The author's own copy for collaborators: its own tabs skip it.
    expect(cueIsFor({ ...cue, sceneId: 'mine' }, 'pA')).toBe(false);
    // A copy for a scene this project mounts plays here, whatever project sent it.
    expect(
      cueIsFor({ ...cue, projectId: 'other', sceneId: 'theirs' }, 'pB')
    ).toBe(true);
    expect(
      cueIsFor({ ...cue, projectId: 'other', sceneId: 'theirs' }, 'pA')
    ).toBe(false);
    expect(cueIsFor({ ...cue, sceneId: 'unknown' }, 'pA')).toBe(false);
  });
});

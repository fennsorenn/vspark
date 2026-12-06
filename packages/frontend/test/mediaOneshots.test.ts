/**
 * Media one-shots on the client: a sound cue plays the collection asset on a
 * transient audio element; a play command carrying an asset swaps that video
 * into the target's player (playSource) instead of plain play.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useEditorStore } from '../src/store/editorStore';
import {
  applySoundCue,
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

  it('plays transient audio by URL; only same-origin transient URLs', () => {
    const play = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockResolvedValue(undefined);
    const el = playSoundCue({
      id: 'p1',
      projectId: 'p1',
      url: '/api/media/transient/abc',
      cueId: 't1',
    });
    expect(el?.src).toContain('/api/media/transient/abc');
    expect(
      playSoundCue({
        id: 'p1',
        projectId: 'p1',
        url: 'https://evil.test/x.mp3',
        cueId: 't2',
      })
    ).toBeNull();
    stopSoundCue('t1');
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

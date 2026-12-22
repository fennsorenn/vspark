/** Plugins' picture sources (user decision 2026-12-22): registered under the
 *  plugin's id, announced to listeners, gone with the plugin. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PICTURE_SOURCES,
  onPictureSourcesChange,
  pictureSourcesSnapshot,
  registerPictureSource,
  unregisterCompositeContributions,
} from '../src/composites';

afterEach(() => unregisterCompositeContributions('demo'));

const song = {
  id: 'demo_song',
  name: 'pictureSource.song',
  picture: (f: Record<string, unknown>) =>
    (f.song as { cover?: string } | undefined)?.cover,
};

describe('picture sources', () => {
  it('registers, tells listeners, and goes with its plugin', () => {
    const seen = vi.fn();
    const off = onPictureSourcesChange(seen);
    const v = pictureSourcesSnapshot();
    registerPictureSource('demo', song);
    expect(PICTURE_SOURCES.demo_song?.plugin).toBe('demo');
    expect(
      PICTURE_SOURCES.demo_song!.picture({ song: { cover: 'x.png' } })
    ).toBe('x.png');
    expect(pictureSourcesSnapshot()).not.toBe(v);
    unregisterCompositeContributions('demo');
    expect(PICTURE_SOURCES.demo_song).toBeUndefined();
    expect(seen).toHaveBeenCalledTimes(2);
    off();
  });
  it('ids start with the plugin’s; no duplicates', () => {
    expect(() =>
      registerPictureSource('demo', { ...song, id: 'other_song' })
    ).toThrow(/must start with/);
    registerPictureSource('demo', song);
    expect(() => registerPictureSource('demo', song)).toThrow(/already/);
  });
});

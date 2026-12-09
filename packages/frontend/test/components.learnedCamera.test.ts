import { describe, expect, it } from 'vitest';
import {
  cameraConfigOf,
  configuredCamera,
  storedByDevice,
} from '../src/components/editor/learnedCamera';

const web = { index: 4, name: 'Web Camera', id: 'usb-web' };
const other = { index: 3, name: 'Other Cam', id: 'usb-other' };
const plain = { index: 6, name: 'Other Cam', id: null };
const cameras = [other, web, plain];

describe('learned tracker camera choice', () => {
  it('finds an index-only config by its index', () => {
    expect(storedByDevice({ camera: 4 })).toBe(false);
    expect(configuredCamera({ camera: 4 }, cameras)).toBe(web);
    expect(configuredCamera({}, cameras)).toBeUndefined();
    expect(configuredCamera({ camera: 0 }, [{ index: 0, name: 'a' }])).toEqual({
      index: 0,
      name: 'a',
    });
  });

  it('finds a camera by id wherever its index moved', () => {
    const cfg = { camera: 0, cameraId: 'usb-web', cameraName: 'Web Camera' };
    expect(storedByDevice(cfg)).toBe(true);
    expect(configuredCamera(cfg, cameras)).toBe(web);
    // The stale index is not used, even when another camera sits there now.
    expect(
      configuredCamera(
        { camera: 3, cameraId: 'usb-gone', cameraName: 'Gone' },
        cameras
      )
    ).toBeUndefined();
  });

  it('falls back to the name when the id is not connected', () => {
    expect(
      configuredCamera(
        { cameraId: 'usb-gone', cameraName: 'Other Cam' },
        cameras
      )
    ).toBe(other);
    expect(configuredCamera({ cameraName: 'Web Camera' }, cameras)).toBe(web);
  });

  it('stores id, name and the current index', () => {
    expect(cameraConfigOf(web)).toEqual({
      camera: 4,
      cameraId: 'usb-web',
      cameraName: 'Web Camera',
    });
    expect(cameraConfigOf({ index: 1, name: 'camera 1' })).toEqual({
      camera: 1,
      cameraId: null,
      cameraName: 'camera 1',
    });
  });
});

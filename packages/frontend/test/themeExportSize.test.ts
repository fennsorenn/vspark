/**
 * Exporting a large theme file asks first (user decision 2026-12-17: warn
 * only when the file is large); the server's packed size decides, before
 * the file is fetched.
 */
import { describe, it, expect, vi } from 'vitest';
import type { Theme } from '@vspark/shared/looks';
import { exportTheme, LARGE_THEME_BYTES } from '../src/mesh/themeFiles';
import { seedEditor, testPeer } from './helpers/mesh';

let packedSize = 0;
vi.mock('../src/mesh/docs', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/mesh/docs')>();
  return {
    ...real,
    collectionOf: (rtype: string) =>
      rtype === 'theme_file'
        ? {
            request: async () => ({
              status: 'replied',
              data: {
                ok: true,
                file: { $blob: 'b', mime: 'application/zip', size: packedSize },
                filename: 'T.vstheme',
              },
            }),
          }
        : real.collectionOf(rtype as never),
  };
});

const theme: Theme = {
  id: 't',
  projectId: 'p',
  name: 'T',
  sourceId: '',
  version: '',
  order: 'a0',
  own: false,
  vars: {},
  defaults: {},
};

describe('exportTheme size warning', () => {
  it('a large file is fetched only if confirmed', async () => {
    seedEditor({ projectId: 'p', themes: [theme] });
    const ensure = vi
      .spyOn(testPeer().blobs, 'ensure')
      .mockRejectedValue(new Error('fetched'));
    packedSize = LARGE_THEME_BYTES + 1;
    const confirm = vi.fn(async () => false);
    expect(await exportTheme('t', confirm)).toEqual({
      ok: false,
      error: 'cancelled',
    });
    expect(confirm).toHaveBeenCalledWith(LARGE_THEME_BYTES + 1);
    expect(ensure).not.toHaveBeenCalled();

    confirm.mockResolvedValue(true);
    await expect(exportTheme('t', confirm)).rejects.toThrow('fetched');
  });

  it('a small file is not asked about', async () => {
    seedEditor({ projectId: 'p', themes: [theme] });
    vi.spyOn(testPeer().blobs, 'ensure').mockRejectedValue(
      new Error('fetched')
    );
    packedSize = 1000;
    const confirm = vi.fn(async () => false);
    await expect(exportTheme('t', confirm)).rejects.toThrow('fetched');
    expect(confirm).not.toHaveBeenCalled();
  });
});

/**
 * Several files at once (plan: dev-notes/plans/multi-select.md): moving them
 * is one undo step; copying them is one too — undo asks the server to delete
 * the copies, redo copies again under the same ids (user decision
 * 2026-12-17).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Theme } from '@vspark/shared/looks';
import type { LibraryCommand } from '@vspark/shared/types';
import { copyAssets, deleteAssets, moveAssets } from '../src/mesh/themeAssets';
import { seedEditor, testPeer } from './helpers/mesh';

const sent: LibraryCommand[] = [];
vi.mock('../src/mesh/docs', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/mesh/docs')>();
  return {
    ...real,
    collectionOf: (rtype: string) =>
      rtype === 'library_command'
        ? {
            request: async (
              _id: string,
              { id: _drop, ...cmd }: LibraryCommand & { id: string }
            ) => {
              sent.push(cmd as LibraryCommand);
              return {
                status: 'replied',
                data:
                  cmd.action === 'copy_assets'
                    ? { ok: true, newIds: cmd.copies.map((c) => c.id) }
                    : { ok: true },
              };
            },
          }
        : real.collectionOf(rtype as never),
  };
});

const theme = (id: string, assets: Theme['assets'] = {}): Theme => ({
  id,
  projectId: 'p',
  name: id,
  sourceId: '',
  version: '',
  order: id,
  own: false,
  vars: {},
  defaults: {},
  assets,
});

const assetsOf = (id: string) =>
  testPeer().collection<Theme>('theme').get(id)!.assets ?? {};

describe('files in a batch', () => {
  beforeEach(() => {
    sent.length = 0;
  });

  it('moving several files is one undo step', () => {
    seedEditor({
      projectId: 'p',
      themes: [theme('a', { x: true }), theme('b')],
    });
    moveAssets(['x', 'y'], 'b');
    expect(assetsOf('a').x).toBeNull();
    expect(assetsOf('b')).toEqual({ x: true, y: true });
    expect(testPeer().undo()).toBe(true);
    expect(assetsOf('a').x).toBe(true);
    expect(assetsOf('b').x ?? null).toBeNull();
    expect(assetsOf('b').y ?? null).toBeNull();
    expect(testPeer().undoStatus().canUndo).toBe(false);
  });

  it('copying several files is one undo step that deletes and re-makes the copies', async () => {
    seedEditor({ projectId: 'p', themes: [theme('a')] });
    const ids = await copyAssets(['x', 'y'], 'a');
    expect(ids).toHaveLength(2);
    expect(sent).toEqual([
      {
        action: 'copy_assets',
        projectId: 'p',
        copies: [
          { from: 'x', id: ids[0] },
          { from: 'y', id: ids[1] },
        ],
      },
    ]);
    expect(assetsOf('a')).toEqual({ [ids[0]]: true, [ids[1]]: true });

    expect(testPeer().undo()).toBe(true);
    expect(sent[1]).toEqual({
      action: 'delete_assets',
      projectId: 'p',
      assetIds: ids,
    });
    expect(assetsOf('a')[ids[0]] ?? null).toBeNull();
    expect(testPeer().undoStatus().canUndo).toBe(false);

    expect(testPeer().redo()).toBe(true);
    await Promise.resolve();
    expect(sent[2]).toEqual(sent[0]);
    expect(assetsOf('a')[ids[1]]).toBe(true);
  });

  it('deleting sends one command for all files', async () => {
    seedEditor({ projectId: 'p' });
    await deleteAssets(['x', 'y']);
    expect(sent).toEqual([
      { action: 'delete_assets', projectId: 'p', assetIds: ['x', 'y'] },
    ]);
  });
});

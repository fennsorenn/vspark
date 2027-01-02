/**
 * The project's files come from the replica (mesh/assets.ts): a file added
 * after the page opened shows up at once — the audio page used to load the
 * list once and never played an alert sound uploaded later.
 */
import { describe, expect, it } from 'vitest';
import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { MeshProvider } from '@fennsorenn/mesh-react';
import { useAssetUrl, useAssets, assetNow } from '../src/mesh/assets';
import { seedEditor, testPeer } from './helpers/mesh';
import { typedCollection } from '@vspark/shared/models';
import { loadDoc } from './helpers/mesh';

const doc = (id: string, projectId: string, createdAt: string) => ({
  id,
  projectId,
  originalName: `${id}.ogg`,
  storedPath: `/uploads/${projectId}/audio/${id}.ogg`,
  mimeType: 'audio/ogg',
  size: 1,
  hash: '',
  isDeduplicated: false,
  createdAt,
  metadata: null,
});

const wrapper = ({ children }: { children: ReactNode }) => (
  <MeshProvider peer={testPeer()}>{children}</MeshProvider>
);

describe('project files from the mesh', () => {
  it('lists the open project’s files, newest first, and follows changes', () => {
    seedEditor({ projectId: 'p1' });
    const col = typedCollection<{ id: string }>(testPeer(), 'asset_file');
    let t = 0;
    const put = (d: { id: string }) =>
      loadDoc(col, d, { v: { t: ++t, c: 0, n: 'srv' } });
    put(doc('old', 'p1', '2026-01-01T00:00:00Z'));
    put(doc('other', 'p2', '2026-01-03T00:00:00Z'));
    const { result } = renderHook(() => useAssets(), { wrapper });
    expect(result.current.map((a) => a.id)).toEqual(['old']);
    expect(result.current[0]).toMatchObject({
      name: 'old.ogg',
      url: '/uploads/p1/audio/old.ogg',
      kind: 'audio',
    });

    act(() => put(doc('beep', 'p1', '2026-01-02T00:00:00Z')));
    expect(result.current.map((a) => a.id)).toEqual(['beep', 'old']);
    expect(assetNow('beep')?.url).toBe('/uploads/p1/audio/beep.ogg');
    expect(assetNow('beep')?.missing).toBe(false);

    // Deleted from the uploads folder by hand: the entry stays, marked.
    act(() =>
      put({ ...doc('beep', 'p1', '2026-01-02T00:00:00Z'), missing: true } as {
        id: string;
      })
    );
    expect(result.current.find((a) => a.id === 'beep')?.missing).toBe(true);
  });

  it('gives a file’s URL once it arrives', () => {
    seedEditor({ projectId: 'p1' });
    const { result } = renderHook(() => useAssetUrl('late'), { wrapper });
    expect(result.current).toBeNull();
    act(() =>
      loadDoc(
        typedCollection<{ id: string }>(testPeer(), 'asset_file'),
        doc('late', 'p1', '2026-01-01T00:00:00Z'),
        {
          v: { t: 99, c: 0, n: 'srv' },
        }
      )
    );
    expect(result.current).toBe('/uploads/p1/audio/late.ogg');
  });
});

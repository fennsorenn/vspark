/**
 * Renaming a logic graph from its row menu: every graph the user owns on its
 * own (a node's, a layer's or the project's) offers Rename…, not only the
 * project-level ones (U77).
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { MeshProvider } from '@fennsorenn/mesh-react';
import { I18nextProvider } from 'react-i18next';
import { act, renderHook, waitFor, i18n } from './helpers/render';
import { testPeer } from './helpers/mesh';

const promptMock = vi.hoisted(() => vi.fn());
vi.mock('../src/components/DialogProvider', () => ({
  useConfirm: () => vi.fn().mockResolvedValue(false),
  usePrompt: () => promptMock,
}));

import { useLogicSelection } from '../src/hooks/useLogicSelection';
import type { ContextMenuItem } from '../src/components/editor/ContextMenu';

let clock = 0;
function seedGraph(id: string, ownerKind: string, name: string) {
  testPeer()
    .collection<{ id: string }>('logic')
    .put(
      {
        id,
        ownerKind,
        ownerId: 'owner-1',
        name,
        enabled: true,
        descriptor: { id, label: name, readonly: false, nodes: {}, edges: {} },
      } as { id: string },
      { v: { t: ++clock, c: 0, n: 'seed' } }
    );
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <MeshProvider peer={testPeer()}>
    <I18nextProvider i18n={i18n}>{children}</I18nextProvider>
  </MeshProvider>
);

const renameItem = (items: ContextMenuItem[]) =>
  items.find(
    (i): i is Extract<ContextMenuItem, { kind: 'item' }> =>
      i.kind === 'item' && i.label === 'Rename…'
  );

beforeEach(() => promptMock.mockReset());

describe('logic graph rename', () => {
  it.each(['scene_node', 'compose_layer', 'project'])(
    'a %s graph can be renamed from its menu',
    async (ownerKind) => {
      seedGraph('g1', ownerKind, 'Untitled Logic');
      promptMock.mockResolvedValueOnce('  Raid alert ');
      const { result } = renderHook(() => useLogicSelection(['g1']), {
        wrapper,
      });
      const item = renameItem(result.current.menuFor('g1'));
      expect(item).toBeTruthy();
      act(() => item!.onClick());
      await waitFor(() =>
        expect(
          testPeer().collection<{ id: string; name: string }>('logic').get('g1')
            ?.name
        ).toBe('Raid alert')
      );
      expect(promptMock).toHaveBeenCalledWith(
        expect.objectContaining({ defaultValue: 'Untitled Logic' })
      );
    }
  );

  it('a cancelled prompt leaves the name alone', async () => {
    seedGraph('g2', 'scene_node', 'Keep');
    promptMock.mockResolvedValueOnce(null);
    const { result } = renderHook(() => useLogicSelection(['g2']), {
      wrapper,
    });
    act(() => renameItem(result.current.menuFor('g2'))!.onClick());
    await waitFor(() => expect(promptMock).toHaveBeenCalled());
    expect(
      testPeer().collection<{ id: string; name: string }>('logic').get('g2')
        ?.name
    ).toBe('Keep');
  });
});

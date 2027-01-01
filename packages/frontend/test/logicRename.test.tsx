/**
 * Renaming a logic graph: every graph the user owns on its own (a node's, a
 * layer's or the project's) offers Rename… in its row menu (U77), which edits
 * the name in the row; so does a click on the name of the open graph.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MeshProvider } from '@fennsorenn/mesh-react';
import { I18nextProvider } from 'react-i18next';
import { act, renderHook, waitFor, i18n } from './helpers/render';
import { testPeer } from './helpers/mesh';

vi.mock('../src/components/DialogProvider', () => ({
  useConfirm: () => vi.fn().mockResolvedValue(false),
}));

import { useLogicSelection } from '../src/hooks/useLogicSelection';
import type { ContextMenuItem } from '../src/components/editor/ContextMenu';
import { LogicRowName } from '../src/components/editor/RowNames';
import { renameKey, useRenameStore } from '../src/store/renameStore';
import { typedCollection } from '@vspark/shared/models';
import { loadDoc } from './helpers/mesh';

let clock = 0;
function seedGraph(id: string, ownerKind: string, name: string) {
  loadDoc(
    typedCollection<{ id: string }>(testPeer(), 'logic'),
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

beforeEach(() => useRenameStore.getState().stop());

const nameOf = (id: string) =>
  typedCollection<{ id: string; name: string }>(testPeer(), 'logic').get(id)
    ?.name;

const renderName = (id: string, name: string, open: boolean) =>
  render(<LogicRowName id={id} name={name} open={open} />, { wrapper });

describe('logic graph rename', () => {
  it.each(['scene_node', 'compose_layer', 'project'])(
    'a %s graph offers Rename…, which edits the name in its row',
    (ownerKind) => {
      seedGraph('g1', ownerKind, 'Untitled Logic');
      const { result } = renderHook(() => useLogicSelection(['g1']), {
        wrapper,
      });
      const item = renameItem(result.current.menuFor('g1'));
      expect(item).toBeTruthy();
      act(() => item!.onClick());
      expect(useRenameStore.getState().target).toBe(renameKey.logic('g1'));
    }
  );

  it('the row field saves the trimmed name on Enter', async () => {
    seedGraph('g2', 'scene_node', 'Untitled Logic');
    renderName('g2', 'Untitled Logic', true);
    act(() => useRenameStore.getState().start(renameKey.logic('g2')));
    const field = screen.getByLabelText('Logic graph name') as HTMLInputElement;
    expect(field.value).toBe('Untitled Logic');
    fireEvent.change(field, { target: { value: '  Raid alert ' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(nameOf('g2')).toBe('Raid alert'));
    expect(useRenameStore.getState().target).toBeNull();
  });

  it('Escape keeps the old name', () => {
    seedGraph('g3', 'scene_node', 'Keep');
    renderName('g3', 'Keep', true);
    act(() => useRenameStore.getState().start(renameKey.logic('g3')));
    const field = screen.getByLabelText('Logic graph name');
    fireEvent.change(field, { target: { value: 'Gone' } });
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(nameOf('g3')).toBe('Keep');
    expect(screen.queryByLabelText('Logic graph name')).toBeNull();
  });

  it('a click on the open graph’s name starts editing; on another it does not', () => {
    seedGraph('g4', 'project', 'Open one');
    const { rerender } = renderName('g4', 'Open one', false);
    fireEvent.click(screen.getByText('Open one'), { detail: 1 });
    expect(useRenameStore.getState().target).toBeNull();
    rerender(<LogicRowName id="g4" name="Open one" open />);
    // The second click of a double click is not a rename.
    fireEvent.click(screen.getByText('Open one'), { detail: 2 });
    expect(useRenameStore.getState().target).toBeNull();
    fireEvent.click(screen.getByText('Open one'), { detail: 1 });
    expect(useRenameStore.getState().target).toBe(renameKey.logic('g4'));
  });
});

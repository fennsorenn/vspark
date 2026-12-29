/**
 * Theme sections (theme assets): a header collapses its section (remembered
 * in the store), and an item's context menu moves or copies it.
 */
import { describe, it, expect, vi } from 'vitest';
import type { Theme } from '@vspark/shared/looks';
import { ThemeSections } from '../src/components/editor/ThemeSections';
import { useLayoutStore } from '../src/store/layoutStore';
import { fireEvent, renderWithProviders, screen } from './helpers/render';
import { seedEditor } from './helpers/mesh';

const theme = (id: string, order: string): Theme => ({
  id,
  projectId: 'p',
  name: id.toUpperCase(),
  sourceId: '',
  version: '',
  order,
  own: false,
  vars: {},
  defaults: {},
});

function setup(
  extra: Partial<Parameters<typeof ThemeSections<string>>[0]> = {}
) {
  const themes = [theme('a', 'a0'), theme('b', 'a1')];
  seedEditor({ projectId: 'p', themes, collapsedSections: [] });
  const onPlace = vi.fn();
  renderWithProviders(
    <ThemeSections<string>
      sections={[
        { theme: themes[0]!, items: ['x'] },
        { theme: null, items: ['y'] },
      ]}
      renderItem={(it) => <div>{`item ${it}`}</div>}
      itemKey={(it) => it}
      accepts={() => true}
      onDrop={() => {}}
      onPlace={onPlace}
      labels={{
        theme: (n) => `Theme: ${n}`,
        project: 'Project',
        emptyTheme: '',
        help: '',
      }}
      {...extra}
    />
  );
  return onPlace;
}

describe('ThemeSections', () => {
  it('a header collapses and expands its section', () => {
    setup();
    expect(screen.getByText('item x')).toBeTruthy();
    fireEvent.click(screen.getByText('Theme: A'));
    expect(screen.queryByText('item x')).toBeNull();
    expect(screen.getByText('(1)')).toBeTruthy();
    expect(useLayoutStore.getState().collapsedSections).toEqual(['a']);
    expect(screen.getByText('item y')).toBeTruthy();
    fireEvent.click(screen.getByText('Theme: A'));
    expect(screen.getByText('item x')).toBeTruthy();
    expect(useLayoutStore.getState().collapsedSections).toEqual([]);
  });

  it('the context menu moves to another place, or copies anywhere', () => {
    const onPlace = setup();
    fireEvent.contextMenu(screen.getByText('item x'));
    fireEvent.mouseEnter(screen.getByText('Move to'));
    // Moving offers the project and the other theme, not its own.
    expect(screen.queryAllByText('A')).toHaveLength(0);
    fireEvent.click(screen.getByText('B'));
    expect(onPlace).toHaveBeenCalledWith('x', 'b', false);

    fireEvent.contextMenu(screen.getByText('item y'));
    fireEvent.mouseEnter(screen.getByText('Copy to'));
    fireEvent.click(screen.getByText('A'));
    expect(onPlace).toHaveBeenLastCalledWith('y', 'a', true);
  });

  it('the menu says how many items it covers and adds extra entries', () => {
    const onItemMenu = vi.fn();
    const remove = vi.fn();
    setup({
      onItemMenu,
      menuCount: () => 3,
      extraMenuItems: () => [
        { kind: 'item', label: 'Delete 3 files', onClick: remove },
      ],
    });
    fireEvent.contextMenu(screen.getByText('item x'));
    expect(onItemMenu).toHaveBeenCalledWith('x');
    expect(screen.getByText('Move 3 items to')).toBeTruthy();
    expect(screen.getByText('Copy 3 items to')).toBeTruthy();
    fireEvent.click(screen.getByText('Delete 3 files'));
    expect(remove).toHaveBeenCalled();
  });

  it('renderItem gets the item menu: lead entries, Move/Copy, then extras', () => {
    let menuOf:
      | (() => import('../src/components/editor/ContextMenu').ContextMenuItem[])
      | null = null;
    const onItemMenu = vi.fn();
    setup({
      renderItem: (it, menu) => {
        if (it === 'x') menuOf = menu;
        return <div>{`item ${it}`}</div>;
      },
      onItemMenu,
      leadMenuItems: () => [
        { kind: 'item', label: 'Apply', onClick: () => {} },
      ],
      extraMenuItems: () => [
        { kind: 'divider' },
        { kind: 'item', label: 'Delete', onClick: () => {} },
      ],
    });
    const items = menuOf!();
    expect(onItemMenu).toHaveBeenCalledWith('x');
    expect(
      items.map((i) => (i.kind === 'divider' ? '-' : String(i.label)))
    ).toEqual(['Apply', '-', 'Move to', 'Copy to', '-', 'Delete']);
  });

  it('without themes the menu is the lead entries and the extras alone', () => {
    seedEditor({ projectId: 'p', themes: [], collapsedSections: [] });
    let menuOf:
      | (() => import('../src/components/editor/ContextMenu').ContextMenuItem[])
      | null = null;
    renderWithProviders(
      <ThemeSections<string>
        sections={[{ theme: null, items: ['y'] }]}
        renderItem={(it, menu) => {
          menuOf = menu;
          return <div>{`item ${it}`}</div>;
        }}
        itemKey={(it) => it}
        accepts={() => true}
        onDrop={() => {}}
        onPlace={() => {}}
        leadMenuItems={() => [
          { kind: 'item', label: 'Apply', onClick: () => {} },
        ]}
        extraMenuItems={() => [
          { kind: 'divider' },
          { kind: 'item', label: 'Delete', onClick: () => {} },
        ]}
        labels={{
          theme: (n) => n,
          project: 'Project',
          emptyTheme: '',
          help: '',
        }}
      />
    );
    expect(
      menuOf!().map((i) => (i.kind === 'divider' ? '-' : String(i.label)))
    ).toEqual(['Apply', '-', 'Delete']);
  });
});

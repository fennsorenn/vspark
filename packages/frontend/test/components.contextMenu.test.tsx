/**
 * Generic ContextMenu keyboard behaviour (U183): focus on open, arrows +
 * Enter, Escape, submenus from the keyboard, shortcut hints, keepOpen items.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent } from '@testing-library/react';
import { renderWithProviders, screen } from './helpers/render';
import {
  ContextMenu,
  type ContextMenuItem,
} from '../src/components/editor/ContextMenu';

afterEach(() => cleanup());

function setup(items: ContextMenuItem[]) {
  const onClose = vi.fn();
  renderWithProviders(
    <ContextMenu x={10} y={10} items={items} onClose={onClose} />
  );
  const menu = screen.getAllByRole('menu')[0]!;
  return { menu, onClose };
}

const key = (el: Element, k: string) => fireEvent.keyDown(el, { key: k });

describe('ContextMenu keyboard', () => {
  it('takes focus on open and closes on Escape', () => {
    const { menu, onClose } = setup([
      { kind: 'item', label: 'One', onClick: () => {} },
    ]);
    expect(document.activeElement).toBe(menu);
    key(menu, 'Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('arrows skip dividers and disabled items; Enter runs the item', () => {
    const a = vi.fn();
    const b = vi.fn();
    const c = vi.fn();
    const { menu, onClose } = setup([
      { kind: 'item', label: 'A', onClick: a },
      { kind: 'divider' },
      { kind: 'item', label: 'B', onClick: b, disabled: true },
      { kind: 'item', label: 'C', onClick: c },
    ]);
    key(menu, 'ArrowDown'); // A
    key(menu, 'ArrowDown'); // C (divider and disabled B skipped)
    key(menu, 'Enter');
    expect(c).toHaveBeenCalledTimes(1);
    expect(a).not.toHaveBeenCalled();
    expect(b).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('ArrowUp from nothing wraps to the last item', () => {
    const a = vi.fn();
    const z = vi.fn();
    const { menu } = setup([
      { kind: 'item', label: 'A', onClick: a },
      { kind: 'item', label: 'Z', onClick: z },
    ]);
    key(menu, 'ArrowUp');
    key(menu, 'Enter');
    expect(z).toHaveBeenCalled();
  });

  it('opens a submenu with ArrowRight, Escape there closes only the submenu', () => {
    const inner = vi.fn();
    const { menu, onClose } = setup([
      {
        kind: 'submenu',
        label: 'More',
        items: [{ kind: 'item', label: 'Inner', onClick: inner }],
      },
    ]);
    key(menu, 'ArrowDown');
    key(menu, 'ArrowRight');
    const sub = screen.getAllByRole('menu')[1]!;
    expect(document.activeElement).toBe(sub);
    key(sub, 'Escape');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getAllByRole('menu')).toHaveLength(1);
    expect(document.activeElement).toBe(menu);

    key(menu, 'Enter');
    const sub2 = screen.getAllByRole('menu')[1]!;
    key(sub2, 'Enter'); // first item is highlighted when opened by key
    expect(inner).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps keys from reaching the elements behind it', () => {
    const behind = vi.fn();
    const onClose = vi.fn();
    renderWithProviders(
      <div onKeyDown={behind}>
        <ContextMenu
          x={0}
          y={0}
          onClose={onClose}
          items={[{ kind: 'item', label: 'A', onClick: () => {} }]}
        />
      </div>
    );
    key(screen.getByRole('menu'), 'Delete');
    expect(behind).not.toHaveBeenCalled();
  });

  it('shows a shortcut hint and keeps open for keepOpen items', () => {
    const toggle = vi.fn();
    const { menu, onClose } = setup([
      {
        kind: 'item',
        label: 'Copy',
        shortcut: 'Ctrl+C',
        onClick: toggle,
        keepOpen: true,
      },
    ]);
    expect(screen.getByText('Ctrl+C')).toBeTruthy();
    // The hint is not part of the item's accessible name.
    expect(screen.getByRole('menuitem', { name: 'Copy' })).toBeTruthy();
    key(menu, 'ArrowDown');
    key(menu, 'Enter');
    expect(toggle).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('gives focus back to where it was on close', () => {
    function Host({ open }: { open: boolean }) {
      return (
        <>
          <button>before</button>
          {open && (
            <ContextMenu
              x={0}
              y={0}
              onClose={() => {}}
              items={[{ kind: 'item', label: 'A', onClick: () => {} }]}
            />
          )}
        </>
      );
    }
    const r = renderWithProviders(<Host open={false} />);
    const btn = screen.getByText('before');
    btn.focus();
    r.rerender(<Host open />);
    expect(document.activeElement).toBe(screen.getByRole('menu'));
    r.rerender(<Host open={false} />);
    expect(document.activeElement).toBe(btn);
  });
});

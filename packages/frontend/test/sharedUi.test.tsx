/** Shared building blocks (UX B1): Switch, FoldHeader / FoldSection,
 *  MenuButton, and the ContextMenu re-export at its old path. */
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Switch } from '../src/components/Switch';
import { FoldHeader, FoldSection } from '../src/components/FoldHeader';
import { MenuButton } from '../src/components/MenuButton';
import * as moved from '../src/components/ContextMenu';
import * as old from '../src/components/editor/ContextMenu';
import { resetFoldsForTests } from '../src/lib/folds';

beforeEach(() => {
  localStorage.clear();
  resetFoldsForTests();
});
afterEach(() => cleanup());

function ControlledSwitch(props: { onChange?: (v: boolean) => void }) {
  const [on, setOn] = useState(false);
  return (
    <Switch
      checked={on}
      aria-label="Enable"
      className="vs-test-switch"
      onChange={(v) => {
        setOn(v);
        props.onChange?.(v);
      }}
    />
  );
}

describe('Switch', () => {
  it('is a native checkbox with role switch that toggles on click', () => {
    const onChange = vi.fn();
    render(<ControlledSwitch onChange={onChange} />);
    const sw = screen.getByRole('switch', { name: 'Enable' });
    expect(sw).toBeInstanceOf(HTMLInputElement);
    expect((sw as HTMLInputElement).type).toBe('checkbox');
    expect(sw.className).toContain('vs-test-switch');
    expect((sw as HTMLInputElement).checked).toBe(false);
    fireEvent.click(sw);
    expect(onChange).toHaveBeenLastCalledWith(true);
    expect((sw as HTMLInputElement).checked).toBe(true);
    expect(sw.getAttribute('aria-checked')).toBe('true');
  });

  it('a click on the switch does not reach the row around it', () => {
    const row = vi.fn();
    render(
      <div onClick={row}>
        <Switch checked={false} onChange={() => {}} label="Active" />
      </div>
    );
    fireEvent.click(screen.getByRole('switch', { name: 'Active' }));
    fireEvent.click(screen.getByText('Active'));
    expect(row).not.toHaveBeenCalled();
  });

  it('a visible label names it, and disabled does not toggle', () => {
    const onChange = vi.fn();
    render(
      <Switch checked={false} onChange={onChange} label="Active" disabled />
    );
    const sw = screen.getByRole('switch', { name: 'Active' });
    expect((sw as HTMLInputElement).disabled).toBe(true);
    // (jsdom still dispatches clicks on disabled inputs; browsers don't.)
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('FoldHeader', () => {
  it('is a button with aria-expanded; help and action do not toggle', () => {
    const onToggle = vi.fn();
    const help = vi.fn();
    render(
      <FoldHeader
        title="Calibration"
        count={3}
        open={false}
        onToggle={onToggle}
        help={<button onClick={help}>?</button>}
        action={<button>Add</button>}
      />
    );
    const btn = screen.getByRole('button', { name: /Calibration/ });
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(btn.textContent).toContain('(3)');
    fireEvent.click(screen.getByRole('button', { name: '?' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(help).toHaveBeenCalled();
    expect(onToggle).not.toHaveBeenCalled();
    fireEvent.click(btn);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('FoldSection shows its body when open and remembers the state', () => {
    const { unmount } = render(
      <FoldSection fold="test" title="Gaze">
        <p>body</p>
      </FoldSection>
    );
    const btn = screen.getByRole('button', { name: /Gaze/ });
    expect(screen.queryByText('body')).toBeNull();
    // Keyboard: a native button, so Enter / Space arrive as a click.
    fireEvent.click(btn);
    expect(screen.getByText('body')).toBeTruthy();
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    const bodyId = btn.getAttribute('aria-controls');
    expect(bodyId && document.getElementById(bodyId)?.textContent).toBe('body');
    unmount();

    // Same key as PropertiesPanel's CollapsibleSection, so states carry over.
    expect(JSON.parse(localStorage.getItem('vspark.folds')!)).toEqual({
      'section:test': true,
    });
    resetFoldsForTests(); // as after a reload
    render(
      <FoldSection fold="test" title="Gaze">
        <p>body</p>
      </FoldSection>
    );
    expect(screen.getByText('body')).toBeTruthy();
  });

  it('shows the summary only while closed; group is the lighter variant', () => {
    render(
      <FoldSection
        fold="sum"
        title="Code"
        summary="CSS · template"
        variant="group"
        className="vs-test-fold"
      >
        <p>body</p>
      </FoldSection>
    );
    const btn = screen.getByRole('button', { name: /Code/ });
    expect(btn.textContent).toContain('CSS · template');
    expect(btn.closest('.ui-fold')!.classList).toContain('ui-fold-group');
    fireEvent.click(btn);
    expect(btn.textContent).not.toContain('CSS · template');
  });
});

describe('MenuButton', () => {
  const items = (run = vi.fn()) => [
    { kind: 'item' as const, label: 'Rename', onClick: run },
    { kind: 'item' as const, label: 'Delete', onClick: () => {}, danger: true },
  ];

  it('opens a menu below itself and toggles closed on a second click', () => {
    render(<MenuButton label="More actions" items={items()} />);
    const btn = screen.getByRole('button', { name: 'More actions' });
    expect(btn.getAttribute('aria-haspopup')).toBe('menu');
    expect(btn.textContent).toBe('⋯');
    fireEvent.click(btn);
    expect(screen.getByRole('menu')).toBeTruthy();
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    // A real click is mousedown then click; the mousedown must not close it
    // first (else the click would reopen it).
    fireEvent.mouseDown(btn);
    fireEvent.click(btn);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('runs an item, closes, and returns focus to the button', () => {
    const run = vi.fn();
    render(<MenuButton label="More actions" items={items(run)} />);
    const btn = screen.getByRole('button', { name: 'More actions' });
    btn.focus();
    fireEvent.click(btn);
    expect(document.activeElement).toBe(screen.getByRole('menu'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(btn);
  });

  it('ArrowDown opens it, Escape closes it; a click outside closes it', () => {
    render(
      <>
        <MenuButton label="More actions" items={items()} />
        <span>outside</span>
      </>
    );
    const btn = screen.getByRole('button', { name: 'More actions' });
    fireEvent.keyDown(btn, { key: 'ArrowDown' });
    const menu = screen.getByRole('menu');
    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(btn);
    fireEvent.mouseDown(screen.getByText('outside'));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('builds items when it opens, and its clicks and keys stay off the row', () => {
    const row = vi.fn();
    const rowKey = vi.fn();
    const build = vi.fn(() => items());
    render(
      <div onClick={row} onKeyDown={rowKey}>
        <MenuButton label="More actions" items={build} />
      </div>
    );
    expect(build).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(build).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
    expect(row).not.toHaveBeenCalled();
    expect(rowKey).not.toHaveBeenCalled();
  });
});

describe('ContextMenu move', () => {
  it('the old editor path re-exports the same component', () => {
    expect(old.ContextMenu).toBe(moved.ContextMenu);
  });
});

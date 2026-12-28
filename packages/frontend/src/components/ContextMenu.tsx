import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, ReactNode, RefObject } from 'react';
import { useEscapeKey } from '../hooks/useEscapeKey';

/** A single line in a context menu. `divider` renders a hairline separator;
 *  `submenu` opens a nested menu on hover (or ArrowRight / Enter). Regular
 *  items run `onClick` (and the parent menu auto-closes). `danger` colours
 *  the label red; `shortcut` shows the matching key hint on the right. */
export type ContextMenuItem =
  | { kind: 'divider' }
  | {
      kind: 'item';
      label: ReactNode;
      onClick: () => void;
      danger?: boolean;
      disabled?: boolean;
      /** Key hint shown on the right, e.g. "Ctrl+C" or "Del". */
      shortcut?: string;
      /** Run `onClick` without closing the menu (toggles, multi-pick). */
      keepOpen?: boolean;
      /** Extra class for the row (e.g. a `vs-` test handle). */
      className?: string;
      /** Tooltip for the row (e.g. why a disabled item can't run yet). */
      title?: string;
    }
  | {
      kind: 'submenu';
      label: ReactNode;
      items: ContextMenuItem[];
      /** Optional: when set, the submenu is hidden when this returns false.
       *  Use for "Paste foo here" submenus that only make sense for
       *  matching clipboard contents. */
      visible?: boolean;
      className?: string;
    };

interface Props {
  /** Viewport-space anchor. Usually (e.clientX, e.clientY) from the
   *  triggering contextmenu event. */
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
  /** Optional override for the menu's min width; defaults to 180px. */
  minWidth?: number;
  /** Extra class for the menu root (e.g. a `vs-` test handle). */
  className?: string;
}

const menuStyle = (x: number, y: number, minWidth: number): CSSProperties => ({
  position: 'fixed',
  top: y,
  left: x,
  background: '#1e1e1e',
  border: '1px solid #3a3a3a',
  borderRadius: 6,
  zIndex: 9999,
  minWidth,
  boxShadow: '0 4px 20px rgba(0,0,0,0.6)',
  fontFamily: 'system-ui, sans-serif',
  overflow: 'visible',
  outline: 'none',
});

const itemStyle: CSSProperties = {
  padding: '7px 14px',
  fontSize: 13,
  color: '#e0e0e0',
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
  userSelect: 'none',
  position: 'relative',
};

const dividerStyle: CSSProperties = {
  height: 1,
  background: '#2a2a2a',
  margin: '3px 0',
};

const shortcutStyle: CSSProperties = {
  color: '#777',
  fontSize: 11,
  marginLeft: 16,
  whiteSpace: 'nowrap',
};

/** Rows the keyboard can land on: not dividers, disabled items or hidden
 *  submenus. */
function navigable(it: ContextMenuItem): boolean {
  if (it.kind === 'divider') return false;
  if (it.kind === 'item') return !it.disabled;
  return it.visible !== false;
}

/** Generic right-click context menu. Renders a flat or nested item list,
 *  auto-closes on outside click or Escape, and is keyboard-operable: it takes
 *  focus when it opens, ArrowUp/Down (Home/End) move the highlight, Enter or
 *  Space runs the item, ArrowRight/Left open and close a submenu, Tab closes.
 *  Focus goes back to where it was when the menu closes. */
export function ContextMenu({
  x,
  y,
  items,
  onClose,
  minWidth = 180,
  className,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    // mousedown rather than click so the menu closes before the
    // following click can fire on something underneath.
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [onClose]);

  // Escape while focus is somewhere else (the menu handles it itself when
  // focused). Joining the overlay stack also keeps Escape from closing a
  // window this menu was opened in.
  useEscapeKey(onClose);

  // Take focus on open; hand it back on close. Layout-effect cleanup runs
  // before an item's follow-up (an autofocused rename field, a dialog) takes
  // focus, so that one wins.
  useLayoutEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus({ preventScroll: true });
    const el = ref.current;
    return () => {
      if (el && el.contains(document.activeElement) && prev?.isConnected) {
        prev.focus({ preventScroll: true });
      }
    };
  }, []);

  // Keep the menu inside the window: near the right or bottom edge it opens
  // to the left of / above the anchor instead of running off-screen.
  const [pos, setPos] = useState({ x, y });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const nx = Math.max(4, Math.min(x, window.innerWidth - r.width - 4));
    const ny =
      y + r.height > window.innerHeight - 4
        ? Math.max(4, window.innerHeight - r.height - 4)
        : y;
    setPos({ x: nx, y: ny });
  }, [x, y, items.length]);

  return (
    <MenuList
      listRef={ref}
      items={items}
      onClose={onClose}
      style={menuStyle(pos.x, pos.y, minWidth)}
      className={className}
    />
  );
}

/** One level of the menu: the root or an open submenu. Owns its highlight
 *  and which of its submenus is open. */
function MenuList({
  items,
  onClose,
  onBack,
  style,
  className,
  listRef,
  startActive = -1,
}: {
  items: ContextMenuItem[];
  onClose: () => void;
  /** Set on submenus: close this level and return focus to the parent. */
  onBack?: () => void;
  style: CSSProperties;
  className?: string;
  listRef: RefObject<HTMLDivElement>;
  startActive?: number;
}) {
  const [active, setActive] = useState(startActive);
  // Open submenu index; `kbd` = opened from the keyboard, so it takes focus
  // and stays open when the pointer leaves the row.
  const [open, setOpen] = useState<{ i: number; kbd: boolean } | null>(null);

  const step = (from: number, dir: 1 | -1): number => {
    const n = items.length;
    for (let k = 1; k <= n; k++) {
      const i = (((from + dir * k) % n) + n) % n;
      if (navigable(items[i])) return i;
    }
    return -1;
  };

  const activate = (i: number, kbd: boolean) => {
    const it = items[i];
    if (!it || !navigable(it)) return;
    if (it.kind === 'submenu') {
      setOpen({ i, kbd });
      return;
    }
    if (it.kind === 'item') {
      it.onClick();
      if (!it.keepOpen) onClose();
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // Keys never reach the tree or the editor beneath an open menu (Delete
    // there would act on the selection the menu was opened for).
    e.stopPropagation();
    // A submenu's keys bubble here through the DOM; it handled them already.
    if (e.target !== e.currentTarget) return;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setActive((a) => step(a < 0 ? -1 : a, 1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setActive((a) => step(a < 0 ? items.length : a, -1));
        break;
      case 'Home':
        e.preventDefault();
        setActive(step(-1, 1));
        break;
      case 'End':
        e.preventDefault();
        setActive(step(items.length, -1));
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        activate(active, true);
        break;
      case 'ArrowRight':
        if (items[active]?.kind === 'submenu') {
          e.preventDefault();
          activate(active, true);
        }
        break;
      case 'ArrowLeft':
        if (onBack) {
          e.preventDefault();
          onBack();
        }
        break;
      case 'Escape':
        e.preventDefault();
        if (onBack) onBack();
        else onClose();
        break;
      case 'Tab':
        e.preventDefault();
        onClose();
        break;
    }
  };

  return (
    <div
      ref={listRef}
      role="menu"
      tabIndex={-1}
      className={className}
      style={style}
      onKeyDown={onKeyDown}
    >
      {items.map((it, i) => {
        if (it.kind === 'divider') return <div key={i} style={dividerStyle} />;
        if (it.kind === 'submenu' && it.visible === false) return null;
        const hot = active === i;
        if (it.kind === 'submenu') {
          return (
            <div
              key={i}
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={open?.i === i}
              className={it.className}
              style={{
                ...itemStyle,
                background: hot ? '#2a2a2a' : 'transparent',
              }}
              onMouseEnter={() => {
                setActive(i);
                setOpen({ i, kbd: false });
              }}
              onMouseLeave={() => {
                setOpen((o) => (o && o.i === i && !o.kbd ? null : o));
              }}
              onClick={() => setOpen({ i, kbd: false })}
            >
              <span>{it.label}</span>
              <span style={{ color: '#666' }}>▶</span>
              {open?.i === i && (
                <SubMenu
                  items={it.items}
                  onClose={onClose}
                  focus={open.kbd}
                  onBack={() => {
                    setOpen(null);
                    listRef.current?.focus({ preventScroll: true });
                  }}
                />
              )}
            </div>
          );
        }
        return (
          <div
            key={i}
            role="menuitem"
            aria-disabled={it.disabled || undefined}
            aria-keyshortcuts={it.shortcut}
            className={it.className}
            title={it.title}
            style={{
              ...itemStyle,
              color: it.disabled ? '#555' : it.danger ? '#e05555' : '#e0e0e0',
              cursor: it.disabled ? 'default' : 'pointer',
              background: hot && !it.disabled ? '#2a2a2a' : 'transparent',
            }}
            onMouseEnter={() => {
              setActive(i);
              setOpen(null);
            }}
            onMouseLeave={() => setActive((a) => (a === i ? -1 : a))}
            onClick={() => activate(i, false)}
          >
            {it.shortcut ? (
              <>
                <span>{it.label}</span>
                {/* Not part of the item's name: screen readers get it as
                    aria-keyshortcuts, and "Delete" stays "Delete". */}
                <span aria-hidden style={shortcutStyle}>
                  {it.shortcut}
                </span>
              </>
            ) : (
              it.label
            )}
          </div>
        );
      })}
    </div>
  );
}

/** A nested menu beside its parent row. Opens to the right, or to the left
 *  when that would leave the window, and moves up to stay above the bottom
 *  edge. */
function SubMenu({
  items,
  onClose,
  onBack,
  focus,
}: {
  items: ContextMenuItem[];
  onClose: () => void;
  onBack: () => void;
  focus: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [flip, setFlip] = useState({ left: false, dy: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const left = r.right > window.innerWidth - 4;
    const dy = Math.min(0, window.innerHeight - 4 - r.bottom);
    setFlip({ left, dy: Math.max(dy, 4 - r.top) });
    if (focus) el.focus({ preventScroll: true });
  }, [focus]);
  return (
    <MenuList
      listRef={ref}
      items={items}
      onClose={onClose}
      onBack={onBack}
      startActive={focus ? items.findIndex(navigable) : -1}
      style={{
        position: 'absolute',
        ...(flip.left ? { right: '100%' } : { left: '100%' }),
        top: flip.dy,
        background: '#1e1e1e',
        border: '1px solid #3a3a3a',
        borderRadius: 6,
        minWidth: 180,
        maxHeight: 320,
        overflowY: 'auto',
        boxShadow: '0 4px 20px rgba(0,0,0,0.6)',
        outline: 'none',
        cursor: 'default',
      }}
    />
  );
}

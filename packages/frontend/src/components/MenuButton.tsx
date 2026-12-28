import { useRef, useState } from 'react';
import type { CSSProperties, ReactNode, SyntheticEvent } from 'react';
import { ContextMenu, type ContextMenuItem } from './ContextMenu';
import './ui.css';

interface MenuButtonProps {
  /** The menu's items; a function is called each time the menu opens. */
  items: ContextMenuItem[] | (() => ContextMenuItem[]);
  /** Accessible name of the button, also its tooltip (e.g. "More actions"). */
  label: string;
  /** Button content; defaults to "⋯". */
  children?: ReactNode;
  disabled?: boolean;
  /** Class for the button (e.g. a `vs-` test handle). */
  className?: string;
  /** Class for the opened menu. */
  menuClassName?: string;
  style?: CSSProperties;
  minWidth?: number;
}

const stop = (e: SyntheticEvent) => e.stopPropagation();

/** A button that opens a ContextMenu below itself. Click, Enter, Space or
 *  ArrowDown opens it; a second click, Escape or a click elsewhere closes it,
 *  and focus comes back to the button. */
export function MenuButton({
  items,
  label,
  children = '⋯',
  disabled,
  className,
  menuClassName,
  style,
  minWidth,
}: MenuButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{
    x: number;
    y: number;
    items: ContextMenuItem[];
  } | null>(null);

  const openMenu = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setAt({
      x: r.left,
      y: r.bottom + 2,
      items: typeof items === 'function' ? items() : items,
    });
  };

  return (
    <>
      <button
        ref={ref}
        type="button"
        className={`ui-menu-btn${className ? ` ${className}` : ''}`}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={at != null}
        disabled={disabled}
        style={style}
        // The open menu closes on any mousedown outside it, which would
        // include this button; keep that from happening so the click below
        // can close it instead of closing and reopening it.
        onMouseDown={(e) => {
          if (at) e.stopPropagation();
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (at) setAt(null);
          else openMenu();
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !at) {
            e.preventDefault();
            openMenu();
          }
        }}
      >
        {children}
      </button>
      {at && (
        // The menu sits inside whatever row holds the button; keep its
        // clicks and keys from reaching that row's own handlers.
        <div
          style={{ display: 'contents' }}
          onClick={stop}
          onMouseDown={stop}
          onDoubleClick={stop}
          onContextMenu={stop}
          onKeyDown={stop}
        >
          <ContextMenu
            x={at.x}
            y={at.y}
            items={at.items}
            onClose={() => setAt(null)}
            minWidth={minWidth}
            className={menuClassName}
          />
        </div>
      )}
    </>
  );
}

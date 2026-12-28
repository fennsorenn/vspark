import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useEscapeKey } from '../../hooks/useEscapeKey';

/** Class on every compose toolbar popover's root. */
const POPOVER_CLASS = 'compose-tb-popover';

/** Blur the focused control if it is inside a compose toolbar popover, so a
 *  field that commits on blur (the scene name, the resolution) commits before
 *  the popover unmounts: an input removed while focused gets no blur event,
 *  and its draft would be lost. Call it before closing a popover. */
export function blurPopoverFocus(): void {
  const a = document.activeElement;
  if (a instanceof HTMLElement && a.closest(`.${POPOVER_CLASS}`)) a.blur();
}

/** A panel that opens under a compose toolbar button (decision 33: scene
 *  settings and Add to OBS open in a popover, so the layer selection stays).
 *  Closes on Escape, on a press outside it and its button, and on a second
 *  click of the button (the caller toggles, calling {@link blurPopoverFocus}
 *  first). A press inside another dialog (a colour picker's popover, the help
 *  window) leaves it open. Closing commits the field being edited. */
export function ComposeToolbarPopover({
  anchor,
  label,
  className,
  onClose,
  children,
}: {
  /** The button it opens under. */
  anchor: HTMLElement;
  /** Accessible name of the panel. */
  label: string;
  className?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const close = () => {
    blurPopoverFocus();
    closeRef.current();
  };
  const closeFnRef = useRef(close);
  closeFnRef.current = close;
  useEscapeKey(close);

  // A pointerdown in the capture phase: the compose canvas cancels its
  // pointerdown (layer drags, pans), and a cancelled pointerdown sends no
  // mousedown, so a mousedown listener would miss presses on the canvas.
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (!target || !(target instanceof Node)) return;
      if (ref.current?.contains(target) || anchor.contains(target)) return;
      if (target.closest?.('[role="dialog"], [role="menu"]')) return;
      closeFnRef.current();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [anchor]);

  // Under the button, kept inside the window.
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const w = ref.current?.offsetWidth ?? 300;
      setPos({
        left: Math.max(4, Math.min(r.left, window.innerWidth - w - 4)),
        top: r.bottom + 4,
      });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [anchor]);

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={label}
      className={className ? `${POPOVER_CLASS} ${className}` : POPOVER_CLASS}
      style={{
        position: 'fixed',
        left: pos?.left ?? -9999,
        top: pos?.top ?? -9999,
        visibility: pos ? 'visible' : 'hidden',
        width: 300,
        maxHeight: pos ? `calc(100vh - ${pos.top + 8}px)` : undefined,
        overflowY: 'auto',
        zIndex: 9000,
        background: '#1a1a1a',
        border: '1px solid #3a3a3a',
        borderRadius: 6,
        boxShadow: '0 6px 20px rgba(0,0,0,.55)',
        padding: '6px 10px 10px',
        boxSizing: 'border-box',
        fontFamily: 'system-ui, sans-serif',
        color: '#e0e0e0',
      }}
    >
      {children}
    </div>,
    document.body
  );
}

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { HelpButton } from '../help/HelpButton';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { isTypingTarget } from '../lib/keys';
import {
  clampPlace,
  setWindowPlace,
  windowPlace,
  type WindowPlace,
} from '../lib/windowPlaces';
import './ui.css';

/**
 * How Escape closes the window:
 * - `focus`: only while focus is inside it (windows that stay open beside the
 *   work, so the view keeps its own Escape and arrow keys; plan D64),
 * - `global`: whenever it is the topmost overlay, like a modal,
 * - `none`: Escape doesn't close it.
 */
export type WindowEscape = 'focus' | 'global' | 'none';

interface FloatingWindowProps {
  /** Key its place is remembered under (`lib/windowPlaces`). */
  id: string;
  title: ReactNode;
  /** Shown before the title (an icon or a status dot). */
  icon?: ReactNode;
  /** Extra header content before the standard buttons (status badges,
   *  extra actions). */
  headerExtra?: ReactNode;
  /** Shows ✕, and is what Escape calls. */
  onClose?: () => void;
  escape?: WindowEscape;
  /** Hide with CSS while staying mounted (keeps what runs inside alive). */
  hidden?: boolean;
  /** With `onToggleCollapse`, shows the − / + button. */
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  /** Shows ↗. */
  onPopOut?: () => void;
  popOutLabel?: string;
  /** Shows ?. */
  help?: { topic: string; anchor?: string; tip: string };
  /** Where it opens the first time; gets the viewport size. */
  defaultPlace: (vw: number, vh: number) => { x: number; y: number };
  /** Draggable (default) or fixed at `defaultPlace`. */
  movable?: boolean;
  width?: number;
  /** Fixed height (for windows that aren't resizable). */
  height?: number;
  maxHeight?: CSSProperties['maxHeight'];
  /** A corner grip resizes it; its size is remembered with its place. */
  resizable?: {
    minW: number;
    minH: number;
    defaultSize: (vw: number, vh: number) => { w: number; h: number };
  };
  /** Focus the window when it opens, so Escape reaches it (default: when
   *  `escape` is `focus`). Focus stays put if it is in a text field or in
   *  another floating window. */
  focusOnOpen?: boolean;
  zIndex?: number;
  /** Class for the window (e.g. a `vs-` handle). */
  className?: string;
  closeClassName?: string;
  collapseClassName?: string;
  popOutClassName?: string;
  resizeClassName?: string;
  /** Style for the body below the title bar. */
  bodyStyle?: CSSProperties;
  children: ReactNode;
}

const INTERACTIVE = 'button, input, select, textarea, a, label';

const viewport = () => ({ vw: window.innerWidth, vh: window.innerHeight });

/**
 * The shared shell of every floating window: a title bar with the title, an
 * optional header slot, then − / + collapse, ↗ pop-out, ? and ✕ (each only
 * when asked for) in that order. The title bar drags the window, which stays
 * on screen, also when the browser window shrinks; its place (and size,
 * when resizable) is remembered per browser.
 */
export function FloatingWindow({
  id,
  title,
  icon,
  headerExtra,
  onClose,
  escape = 'focus',
  hidden = false,
  collapsed,
  onToggleCollapse,
  onPopOut,
  popOutLabel,
  help,
  defaultPlace,
  movable = true,
  width,
  height,
  maxHeight,
  resizable,
  focusOnOpen,
  zIndex = 9000,
  className,
  closeClassName,
  collapseClassName,
  popOutClassName,
  resizeClassName,
  bodyStyle,
  children,
}: FloatingWindowProps) {
  const { t } = useTranslation('common');
  const rootRef = useRef<HTMLDivElement>(null);

  const initial = (): WindowPlace => {
    const { vw, vh } = viewport();
    const saved = movable ? windowPlace(id) : undefined;
    const size = resizable?.defaultSize(vw, vh);
    const base = { ...defaultPlace(vw, vh), ...(size ?? {}) };
    if (!saved) return base;
    return resizable
      ? { ...base, ...saved, w: saved.w ?? base.w, h: saved.h ?? base.h }
      : { x: saved.x, y: saved.y };
  };
  const [place, setPlaceState] = useState<WindowPlace>(initial);
  // The latest place, also between a move and its render (a drag that ends
  // before React renders must remember where it ended).
  const placeRef = useRef(place);
  const setPlace = useCallback((p: WindowPlace) => {
    placeRef.current = p;
    setPlaceState(p);
  }, []);

  /** `p` kept on screen at the window's current size. */
  const clamped = useCallback(
    (p: WindowPlace): WindowPlace => {
      const el = rootRef.current;
      const { vw, vh } = viewport();
      return clampPlace(
        p,
        el?.offsetWidth ?? 0,
        el?.offsetHeight ?? 0,
        vw,
        vh,
        resizable?.minW,
        resizable?.minH
      );
    },
    [resizable?.minW, resizable?.minH]
  );

  const reclamp = useCallback(() => {
    const next = clamped(placeRef.current);
    const cur = placeRef.current;
    if (
      next.x !== cur.x ||
      next.y !== cur.y ||
      next.w !== cur.w ||
      next.h !== cur.h
    )
      setPlace(next);
  }, [clamped, setPlace]);

  // A remembered place may not fit this screen: pull it back once the
  // window has its size, whenever it is shown, and when the viewport shrinks.
  useLayoutEffect(() => {
    if (!hidden) reclamp();
  }, [hidden, collapsed, reclamp]);
  useEffect(() => {
    window.addEventListener('resize', reclamp);
    return () => window.removeEventListener('resize', reclamp);
  }, [reclamp]);

  const wantsFocus = focusOnOpen ?? escape === 'focus';
  useEffect(() => {
    if (hidden || !wantsFocus) return;
    const root = rootRef.current;
    if (!root) return;
    // A window shown while the user types elsewhere (e.g. one the assistant
    // opens) leaves their focus alone, as does one shown over another window.
    const active = document.activeElement;
    if (active && !root.contains(active)) {
      if (isTypingTarget(active) || active.closest('.ui-win')) return;
    }
    root.focus({ preventScroll: true });
  }, [hidden, wantsFocus]);

  useEscapeKey(
    () => onClose?.(),
    !hidden && !!onClose && escape !== 'none',
    escape === 'focus' ? rootRef : undefined
  );

  const remember = () => {
    if (movable) setWindowPlace(id, placeRef.current);
  };

  const startDrag = (e: React.PointerEvent) => {
    if (!movable || e.button > 0) return;
    if ((e.target as HTMLElement).closest(INTERACTIVE)) return;
    e.preventDefault();
    // Preventing the default keeps the press from focusing the window.
    if (!rootRef.current?.contains(document.activeElement))
      rootRef.current?.focus({ preventScroll: true });
    const dx = e.clientX - placeRef.current.x;
    const dy = e.clientY - placeRef.current.y;
    const onMove = (ev: PointerEvent) =>
      setPlace(
        clamped({ ...placeRef.current, x: ev.clientX - dx, y: ev.clientY - dy })
      );
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      remember();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startResize = (e: React.PointerEvent) => {
    if (!resizable) return;
    e.preventDefault();
    e.stopPropagation();
    const sx = e.clientX;
    const sy = e.clientY;
    const { w: sw = 0, h: sh = 0, x, y } = placeRef.current;
    const onMove = (ev: PointerEvent) => {
      const { vw, vh } = viewport();
      setPlace({
        ...placeRef.current,
        w: Math.max(resizable.minW, Math.min(sw + ev.clientX - sx, vw - x)),
        h: Math.max(resizable.minH, Math.min(sh + ev.clientY - sy, vh - y)),
      });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      remember();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const closeLabel = escape === 'none' ? t('actions.close') : t('window.close');
  const btn = (extra?: string) => `ui-win-btn${extra ? ` ${extra}` : ''}`;

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-label={typeof title === 'string' ? title : undefined}
      tabIndex={-1}
      className={`ui-win${className ? ` ${className}` : ''}`}
      style={{
        left: place.x,
        top: place.y,
        width: resizable ? place.w : width,
        height: resizable ? place.h : height,
        maxHeight,
        zIndex,
        display: hidden ? 'none' : undefined,
      }}
    >
      <div
        className={`ui-win-bar${movable ? ' ui-win-movable' : ''}`}
        onPointerDown={startDrag}
      >
        {icon}
        <span className="ui-win-title">{title}</span>
        {headerExtra}
        {onToggleCollapse && (
          <button
            type="button"
            className={btn(`vs-window-collapse ${collapseClassName ?? ''}`)}
            aria-label={collapsed ? t('window.expand') : t('window.collapse')}
            title={collapsed ? t('window.expand') : t('window.collapse')}
            aria-expanded={!collapsed}
            onClick={onToggleCollapse}
          >
            {collapsed ? '+' : '−'}
          </button>
        )}
        {onPopOut && (
          <button
            type="button"
            className={btn(`vs-window-popout ${popOutClassName ?? ''}`)}
            aria-label={popOutLabel ?? t('window.popOut')}
            title={popOutLabel ?? t('window.popOut')}
            onClick={onPopOut}
          >
            ↗
          </button>
        )}
        {help && (
          <HelpButton
            topic={help.topic}
            anchor={help.anchor}
            tip={help.tip}
            size={13}
          />
        )}
        {onClose && (
          <button
            type="button"
            className={btn(`vs-window-close ${closeClassName ?? ''}`)}
            aria-label={closeLabel}
            title={closeLabel}
            onClick={onClose}
          >
            ✕
          </button>
        )}
      </div>
      <div className="ui-win-body" style={bodyStyle}>
        {children}
      </div>
      {resizable && (
        <div
          className={`ui-win-grip vs-window-resize ${resizeClassName ?? ''}`}
          title={t('window.resize')}
          onPointerDown={startResize}
        />
      )}
    </div>
  );
}

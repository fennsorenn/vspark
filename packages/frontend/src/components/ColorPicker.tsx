import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { HexAlphaColorPicker, HexColorPicker } from 'react-colorful';
import { Pipette } from 'lucide-react';
import { HelpButton } from '../help/HelpButton';

// ── Colour values ───────────────────────────────────────────────────────────

const HEX = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

const byte = (n: number) =>
  Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, '0');

/** A CSS channel (`128`, `50%`) as 0–255; alpha (`0.5`, `50%`) as 0–1. */
function channel(s: string, isAlpha: boolean): number | null {
  const pct = s.endsWith('%');
  const n = parseFloat(pct ? s.slice(0, -1) : s);
  if (!Number.isFinite(n)) return null;
  if (isAlpha) return pct ? n / 100 : n;
  return pct ? (n / 100) * 255 : n;
}

function parseRgbFunction(s: string): string | null {
  const m = /^rgba?\(([^)]*)\)$/i.exec(s);
  if (!m) return null;
  const parts = m[1]
    .replace(/\//g, ' ')
    .split(/[\s,]+/)
    .filter(Boolean);
  if (parts.length !== 3 && parts.length !== 4) return null;
  const [r, g, b] = parts.slice(0, 3).map((p) => channel(p, false));
  const a = parts.length === 4 ? channel(parts[3], true) : 1;
  if (r === null || g === null || b === null || a === null) return null;
  return `#${byte(r)}${byte(g)}${byte(b)}${byte(a * 255)}`;
}

/**
 * Any CSS colour the picker can show, as `#rrggbbaa` (lower case); `null` for
 * an empty or unreadable value. Hex (3/4/6/8 digits, `#` optional), `rgb()` /
 * `rgba()` and `transparent` are read directly; other names (`white`) through
 * the browser's own colour parser where there is one.
 */
export function parseColor(value: string | null | undefined): string | null {
  const s = (value ?? '').trim().toLowerCase();
  if (!s) return null;
  const hex = HEX.exec(s);
  if (hex) {
    let h = hex[1];
    if (h.length <= 4) h = [...h].map((c) => c + c).join('');
    return `#${h.length === 6 ? `${h}ff` : h}`;
  }
  if (s === 'transparent') return '#00000000';
  const rgb = parseRgbFunction(s);
  if (rgb) return rgb;
  if (typeof document === 'undefined' || !document.body) return null;
  // Named colours etc.: let the browser resolve them to rgb().
  const el = document.createElement('div');
  el.style.color = s;
  if (!el.style.color) return null;
  document.body.appendChild(el);
  const resolved = getComputedStyle(el).color;
  el.remove();
  return parseRgbFunction(resolved.trim().toLowerCase());
}

/** `#rrggbbaa` → what the field stores: `#rrggbb` when opaque (or when the
 *  field has no transparency), else `#rrggbbaa`. */
export function formatColor(rgba: string, alpha: boolean): string {
  const rgb = rgba.slice(0, 7);
  const a = rgba.slice(7, 9);
  return !alpha || a === 'ff' || a === '' ? rgb : `${rgb}${a}`;
}

// ── Eyedropper (Chromium / Electron) ────────────────────────────────────────

interface EyeDropperApi {
  open(): Promise<{ sRGBHex: string }>;
}
type EyeDropperCtor = new () => EyeDropperApi;

function eyeDropperCtor(): EyeDropperCtor | undefined {
  return (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper;
}

// ── Component ───────────────────────────────────────────────────────────────

const CHECKER =
  'repeating-conic-gradient(#808080 0% 25%, #c0c0c0 0% 50%) 50% / 8px 8px';

export interface ColorPickerProps {
  /** The stored colour: any CSS colour (normally `#rrggbb` / `#rrggbbaa`);
   *  empty or unreadable shows a "no colour" swatch. */
  value: string | null | undefined;
  /** A settled pick: on releasing the picker, on Enter / leaving the hex
   *  field, on an eyedropper pick and on closing with a drag pending. Never
   *  called per pointer move, so it can write to the server directly. */
  onChange: (value: string) => void;
  /** Optional live preview while dragging (every move), e.g. a local-only
   *  store update; `onChange` still follows on release. */
  onPreview?: (value: string) => void;
  /** Offer transparency (alpha slider, `#rrggbbaa` values). Only for fields
   *  whose consumer reads 8-digit hex (CSS); default off. */
  alpha?: boolean;
  /** Colour the picker starts from when `value` is empty. */
  fallback?: string;
  /** `vs-` handle (and other classes) for the swatch button. */
  className?: string;
  /** Tooltip of the swatch (default: "Choose colour"). */
  title?: string;
  /** Swatch size in px. */
  width?: number;
  height?: number;
}

const MARGIN = 8;

/**
 * The app's colour field: a swatch (over a checkerboard, so transparency
 * shows) that opens a popover with a react-colorful picker — with an alpha
 * slider when `alpha` — a hex field and, where the browser has the EyeDropper
 * API, a "pick from screen" button. Closes on an outside click or Escape.
 */
export function ColorPicker({
  value,
  onChange,
  onPreview,
  alpha = false,
  fallback = '#ffffff',
  className,
  title,
  width = 40,
  height = 24,
}: ColorPickerProps) {
  const { t } = useTranslation('common');
  const parsed = parseColor(value);
  const [open, setOpen] = useState(false);
  // The colour being edited, `#rrggbbaa`; follows `value` while not dirty.
  const [draft, setDraft] = useState<string>(
    parsed ?? parseColor(fallback) ?? '#ffffffff'
  );
  const [hexText, setHexText] = useState('');
  const dirty = useRef(false);
  const swatchRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ left: number; top: number } | null>(
    null
  );

  const out = useCallback(
    (rgba: string) =>
      formatColor(alpha ? rgba : `${rgba.slice(0, 7)}ff`, alpha),
    [alpha]
  );

  // Follow the stored value when nothing is pending.
  useEffect(() => {
    if (dirty.current) return;
    const next = parsed ?? parseColor(fallback) ?? '#ffffffff';
    setDraft(next);
    setHexText(parsed ? out(next) : '');
  }, [parsed, fallback, out]);

  const commit = useCallback(
    (rgba: string) => {
      dirty.current = false;
      setDraft(rgba);
      setHexText(out(rgba));
      onChange(out(rgba));
    },
    [onChange, out]
  );

  const draftRef = useRef(draft);
  draftRef.current = draft;
  /** Write a pending drag (when closing mid-drag). */
  const flush = useCallback(() => {
    if (dirty.current) commit(draftRef.current);
  }, [commit]);

  // Typed into the hex field but not yet confirmed (the field unmounts on
  // close before its blur would fire).
  const hexEdited = useRef(false);
  const commitHexRef = useRef<() => void>(() => {});
  const close = useCallback(() => {
    if (hexEdited.current) commitHexRef.current();
    flush();
    setOpen(false);
    setCoords(null);
  }, [flush]);

  // Outside click / Escape close.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        popRef.current?.contains(target) ||
        swatchRef.current?.contains(target)
      )
        return;
      close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open, close]);

  // Place the popover below the swatch (above if no room), inside the window.
  const place = useCallback(() => {
    const r = swatchRef.current?.getBoundingClientRect();
    const pop = popRef.current;
    if (!r || !pop) return;
    const pw = pop.offsetWidth;
    const ph = pop.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = Math.max(MARGIN, Math.min(r.left, vw - pw - MARGIN));
    let top = r.bottom + 4;
    if (top + ph > vh - MARGIN) top = r.top - ph - 4;
    top = Math.max(MARGIN, Math.min(top, vh - ph - MARGIN));
    if (!Number.isFinite(left)) left = MARGIN;
    setCoords({ left, top });
  }, []);
  useLayoutEffect(() => {
    if (!open) return;
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, place]);

  const onPick = (hex: string) => {
    const rgba = parseColor(hex);
    if (!rgba) return;
    dirty.current = true;
    setDraft(rgba);
    setHexText(out(rgba));
    onPreview?.(out(rgba));
  };

  const commitHexText = () => {
    hexEdited.current = false;
    const rgba = parseColor(hexText);
    if (!rgba) {
      setHexText(parsed ? out(draft) : '');
      return;
    }
    if (rgba !== parsed || !parsed) commit(rgba);
    else setHexText(out(rgba));
  };

  commitHexRef.current = commitHexText;

  const Dropper = eyeDropperCtor();
  const pickFromScreen = async () => {
    if (!Dropper) return;
    try {
      const res = await new Dropper().open();
      const rgba = parseColor(res.sRGBHex);
      if (!rgba) return;
      // The screen colour is opaque; keep the transparency already set.
      const a = alpha && parsed ? draft.slice(7, 9) : 'ff';
      commit(`${rgba.slice(0, 7)}${a}`);
    } catch {
      // Cancelled (Escape) — nothing to do.
    }
  };

  const shown = parsed || dirty.current ? out(draft) : null;
  const Picker = alpha ? HexAlphaColorPicker : HexColorPicker;

  return (
    <>
      <button
        ref={swatchRef}
        type="button"
        className={[className, 'vs-color-picker'].filter(Boolean).join(' ')}
        title={title ?? shown ?? t('colorPicker.none')}
        aria-label={title ?? t('colorPicker.choose')}
        aria-expanded={open}
        data-color={shown ?? ''}
        onClick={() => (open ? close() : setOpen(true))}
        style={{
          position: 'relative',
          width,
          height,
          padding: 0,
          flexShrink: 0,
          border: '1px solid #3a3a3a',
          borderRadius: 4,
          background: CHECKER,
          cursor: 'pointer',
          overflow: 'hidden',
        }}
      >
        <span
          style={{
            position: 'absolute',
            inset: 0,
            background: shown
              ? shown
              : 'linear-gradient(to top right, transparent calc(50% - 1px), #e04848 50%, transparent calc(50% + 1px))',
          }}
        />
      </button>
      {open &&
        createPortal(
          <div
            ref={popRef}
            className="vs-color-picker-popover"
            role="dialog"
            aria-label={t('colorPicker.choose')}
            style={{
              position: 'fixed',
              left: coords ? coords.left : -9999,
              top: coords ? coords.top : -9999,
              visibility: coords ? 'visible' : 'hidden',
              zIndex: 99998,
              background: '#1e1e1e',
              border: '1px solid #3a3a3a',
              borderRadius: 6,
              boxShadow: '0 6px 20px rgba(0,0,0,.55)',
              padding: 8,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              fontFamily: 'system-ui, sans-serif',
            }}
          >
            <Picker
              className="vs-color-picker-area"
              color={alpha ? draft : draft.slice(0, 7)}
              onChange={onPick}
              onChangeEnd={(hex) => {
                const rgba = parseColor(hex);
                if (rgba && dirty.current) commit(rgba);
              }}
              style={{ width: 180, height: alpha ? 170 : 150 }}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                className="vs-color-picker-hex"
                aria-label={t('colorPicker.hex')}
                title={t('colorPicker.hex')}
                value={hexText}
                placeholder={t('colorPicker.none')}
                spellCheck={false}
                onChange={(e) => {
                  hexEdited.current = true;
                  setHexText(e.target.value);
                }}
                onBlur={commitHexText}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitHexText();
                }}
                style={{
                  flex: 1,
                  minWidth: 0,
                  background: '#2a2a2a',
                  border: '1px solid #3a3a3a',
                  borderRadius: 4,
                  color: '#ddd',
                  fontSize: 12,
                  fontFamily: 'monospace',
                  padding: '3px 6px',
                }}
              />
              {Dropper && (
                <button
                  type="button"
                  className="vs-color-picker-eyedropper"
                  title={t('colorPicker.eyedropper')}
                  aria-label={t('colorPicker.eyedropper')}
                  onClick={() => void pickFromScreen()}
                  style={{
                    background: '#2a2a2a',
                    border: '1px solid #3a3a3a',
                    borderRadius: 4,
                    color: '#ddd',
                    cursor: 'pointer',
                    padding: '2px 6px',
                    fontSize: 13,
                    lineHeight: 1.2,
                  }}
                >
                  <Pipette size={14} style={{ display: 'block' }} />
                </button>
              )}
              <HelpButton
                topic="overview"
                anchor="colours"
                tip={t('colorPicker.help')}
              />
            </div>
            {!alpha && (
              <div style={{ fontSize: 10, color: '#777', maxWidth: 180 }}>
                {t('colorPicker.noTransparency')}
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  );
}

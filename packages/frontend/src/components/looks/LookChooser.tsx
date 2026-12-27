/**
 * Picking a look (or a colour set) by its preview (user decision
 * 2026-12-22): a button showing the current choice — a small preview and
 * its name — opens a window of preview tiles, grouped by theme, with the
 * special choices (Custom, None, From look, Inherited, …) first and a
 * search field. Replaces the look selects.
 */
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { ChevronDown, X } from 'lucide-react';
import type { Look } from '@vspark/shared/looks';
import { CARD_W, LookPreview } from './LookCard';

/** One choice. `look`: drawn as its preview (a special choice may show the
 *  look it stands for, e.g. "From look" its frame). `group`: the theme's
 *  name (or "Built in"); choices without one are the special ones, shown
 *  first. */
export interface ChooserItem {
  key: string;
  label: string;
  look?: Look;
  group?: string;
  /** A second line (e.g. what a special choice means). */
  hint?: string;
}

const PREVIEW_H = (w: number) => Math.round((w * 315) / 560);

function Blank({ width, text }: { width: number; text?: string }) {
  return (
    <div
      aria-hidden
      style={{
        width,
        height: PREVIEW_H(width),
        borderRadius: 4,
        border: '1px dashed #444',
        boxSizing: 'border-box',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: '#666',
        fontSize: width > 80 ? 22 : 12,
      }}
    >
      {text ?? '—'}
    </div>
  );
}

const tileStyle = (selected: boolean): CSSProperties => ({
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  padding: 4,
  width: CARD_W + 10,
  background: selected ? '#1a3a5a' : '#202020',
  border: `1px solid ${selected ? '#3a6a9a' : '#2e2e2e'}`,
  borderRadius: 6,
  color: selected ? '#cfe6ff' : '#ccc',
  cursor: 'pointer',
  textAlign: 'left',
  fontSize: 12,
});

function Tile({
  item,
  selected,
  tabStop,
  onPick,
}: {
  item: ChooserItem;
  selected: boolean;
  /** The one tile Tab lands on (roving focus); arrows reach the rest. */
  tabStop: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      className="vs-look-chooser-tile"
      aria-label={item.label}
      aria-selected={selected}
      tabIndex={tabStop ? 0 : -1}
      title={item.hint ? `${item.label} — ${item.hint}` : item.label}
      onClick={onPick}
      style={tileStyle(selected)}
    >
      {item.look ? <LookPreview look={item.look} /> : <Blank width={CARD_W} />}
      <span
        style={{
          padding: '0 2px',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {item.label}
      </span>
      {item.hint && (
        <span
          style={{
            padding: '0 2px',
            color: '#888',
            fontSize: 11,
            lineHeight: 1.25,
          }}
        >
          {item.hint}
        </span>
      )}
    </button>
  );
}

function ChooserWindow({
  title,
  items,
  value,
  onPick,
  onClose,
}: {
  title: string;
  items: readonly ChooserItem[];
  value: string;
  onPick: (key: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation('looks');
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    search.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close.current();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  const q = query.trim().toLowerCase();
  const shown = q
    ? items.filter((i) => i.label.toLowerCase().includes(q))
    : items;
  // Special choices first, then the groups in the order they come.
  const sections = useMemo(() => {
    const out: { label: string | null; items: ChooserItem[] }[] = [];
    const special = shown.filter((i) => !i.group);
    if (special.length) out.push({ label: null, items: special });
    for (const i of shown) {
      if (!i.group) continue;
      const last = out[out.length - 1];
      if (last && last.label === i.group) last.items.push(i);
      else out.push({ label: i.group, items: [i] });
    }
    return out;
  }, [shown]);
  // Tiles in the order they show; the current choice (else the first) is the
  // tab stop.
  const ordered = sections.flatMap((s) => s.items);
  const tabKey = ordered.some((i) => i.key === value) ? value : ordered[0]?.key;
  const grid = useRef<HTMLDivElement>(null);
  const pick = (key: string) => {
    onPick(key);
    onClose();
  };

  // Arrow keys move between tiles by where they sit on screen (the rows wrap
  // with the window width); Up from the top row goes back to the search.
  const onGridKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const tiles = [
      ...(grid.current?.querySelectorAll<HTMLButtonElement>(
        '.vs-look-chooser-tile'
      ) ?? []),
    ];
    const cur = tiles.indexOf(e.target as HTMLButtonElement);
    if (cur < 0) return;
    let next = -1;
    if (e.key === 'ArrowRight') next = Math.min(cur + 1, tiles.length - 1);
    else if (e.key === 'ArrowLeft') next = Math.max(cur - 1, 0);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tiles.length - 1;
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const down = e.key === 'ArrowDown';
      const r = tiles[cur]!.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      let best = Infinity;
      tiles.forEach((t, i) => {
        const q = t.getBoundingClientRect();
        const dy = down ? q.top - r.top : r.top - q.top;
        if (dy <= 1) return;
        const score = dy * 10000 + Math.abs(q.left + q.width / 2 - cx);
        if (score < best) {
          best = score;
          next = i;
        }
      });
      if (next < 0 && !down) {
        e.preventDefault();
        search.current?.focus();
        return;
      }
    } else return;
    e.preventDefault();
    if (next >= 0) tiles[next]!.focus();
  };
  return createPortal(
    <div
      className="vs-look-chooser-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10000,
        background: 'rgba(0, 0, 0, 0.55)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <div
        role="dialog"
        aria-label={title}
        className="vs-look-chooser"
        style={{
          width: 'min(900px, 92vw)',
          maxHeight: '82vh',
          display: 'flex',
          flexDirection: 'column',
          background: '#181818',
          border: '1px solid #333',
          borderRadius: 8,
          boxShadow: '0 12px 40px rgba(0,0,0,0.6)',
          color: '#ddd',
          fontSize: 12,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '10px 12px',
            borderBottom: '1px solid #2a2a2a',
          }}
        >
          <span style={{ fontWeight: 600, fontSize: 13 }}>{title}</span>
          <input
            ref={search}
            className="vs-look-chooser-search"
            value={query}
            placeholder={t('chooser.search')}
            aria-label={t('chooser.search')}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              // Enter takes the first match; Down moves into the tiles.
              if (e.key === 'Enter' && ordered[0]) {
                e.preventDefault();
                pick(ordered[0].key);
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                grid.current
                  ?.querySelector<HTMLButtonElement>('.vs-look-chooser-tile')
                  ?.focus();
              }
            }}
            style={{
              flex: 1,
              minWidth: 0,
              background: '#1e1e1e',
              border: '1px solid #444',
              color: '#ddd',
              borderRadius: 3,
              padding: '3px 6px',
              fontSize: 12,
            }}
          />
          <button
            type="button"
            className="vs-look-chooser-close"
            title={t('editor.close')}
            aria-label={t('editor.close')}
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              color: '#aaa',
              cursor: 'pointer',
              padding: 2,
            }}
          >
            <X size={16} />
          </button>
        </div>
        <div
          ref={grid}
          onKeyDown={onGridKey}
          style={{ overflow: 'auto', padding: '4px 12px 12px' }}
        >
          {sections.length === 0 && (
            <div style={{ color: '#777', padding: '12px 0' }}>
              {t('chooser.nothing')}
            </div>
          )}
          {sections.map((s, i) => (
            <div key={`${s.label ?? ''}-${i}`}>
              {s.label && (
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    color: '#8a9',
                    margin: '10px 0 6px',
                  }}
                >
                  {s.label}
                </div>
              )}
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 8,
                  marginTop: s.label ? 0 : 8,
                }}
              >
                {s.items.map((item) => (
                  <Tile
                    key={item.key}
                    item={item}
                    selected={item.key === value}
                    tabStop={item.key === tabKey}
                    onPick={() => pick(item.key)}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body
  );
}

/** The button: the current choice's preview and name; opens the window. */
export function LookChooser({
  className,
  title,
  items,
  value,
  onPick,
  disabled,
  compact,
}: {
  className: string;
  /** The window's title and the button's tooltip. */
  title: string;
  items: readonly ChooserItem[];
  /** The key of the current choice. */
  value: string;
  onPick: (key: string) => void;
  disabled?: boolean;
  /** A narrow button (a table cell): a smaller preview. */
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const current = items.find((i) => i.key === value);
  const w = compact ? 36 : 56;
  return (
    <>
      <button
        type="button"
        className={`vs-look-chooser-button ${className}`}
        title={current ? `${title}: ${current.label}` : title}
        aria-label={title}
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => setOpen(true)}
        style={{
          flex: 1,
          minWidth: 0,
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: 3,
          background: '#1e1e1e',
          border: '1px solid #444',
          borderRadius: 4,
          color: disabled ? '#777' : '#ddd',
          cursor: disabled ? 'default' : 'pointer',
          textAlign: 'left',
          fontSize: 12,
        }}
      >
        <span style={{ flexShrink: 0, display: 'flex' }}>
          {current?.look ? (
            <LookPreview look={current.look} width={w} />
          ) : (
            <Blank width={w} />
          )}
        </span>
        <span
          className="vs-look-chooser-value"
          style={{
            flex: 1,
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {current?.label ?? '—'}
        </span>
        {!disabled && (
          <ChevronDown size={12} style={{ flexShrink: 0, color: '#888' }} />
        )}
      </button>
      {open && (
        <ChooserWindow
          title={title}
          items={items}
          value={value}
          onPick={onPick}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

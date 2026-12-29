/**
 * Items listed by owner: one section per theme, then the project's (theme
 * assets plan, dev-notes/plans/theme-assets.md). Each section is a drop
 * target: dropping an item moves it there, holding Ctrl (⌘ on a Mac)
 * copies. An item's context menu moves or copies it too. A section's header
 * collapses it (remembered per theme). Used by the file tabs of the asset
 * manager and by the preset library. `renderItem` gets the item's menu too,
 * so a button on the item (the file cards' ⋯) can open the same entries as
 * right-click.
 */
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronRight, Folder, Palette } from 'lucide-react';
import type { Section } from '../../mesh/themeAssets';
import { useThemes } from '../../mesh/looks';
import { useLayoutStore } from '../../store/layoutStore';
import { HelpButton } from '../../help/HelpButton';
import { ContextMenu, type ContextMenuItem } from './ContextMenu';

export interface ThemeSectionsProps<T> {
  sections: Section<T>[];
  /** `menu` returns the item's context-menu entries (the same ones
   *  right-click shows), after running `onItemMenu`; empty when there are
   *  none. */
  renderItem: (item: T, menu: () => ContextMenuItem[]) => ReactNode;
  /** Whether a drag carries something these sections take. */
  accepts: (types: readonly string[]) => boolean;
  /** An item dropped on a section: `to` is the theme's id, null the project. */
  onDrop: (to: string | null, copy: boolean, data: DataTransfer) => void;
  /** Move (or copy) an item to a theme or (null) the project, from its
   *  context menu. */
  onPlace: (item: T, to: string | null, copy: boolean) => void;
  /** A stable key per item. */
  itemKey: (item: T) => string;
  /** Called on an item's right-click before its menu opens (a list with a
   *  selection selects the item there if it isn't already). */
  onItemMenu?: (item: T) => void;
  /** How many items the menu acts on (the selection, when the item is in
   *  it); above 1 the entries say so. */
  menuCount?: (item: T) => number;
  /** Menu entries for an item before Move to / Copy to (e.g. apply
   *  actions). */
  leadMenuItems?: (item: T) => ContextMenuItem[];
  /** More menu entries for an item (e.g. delete), after Move to / Copy to. */
  extraMenuItems?: (item: T) => ContextMenuItem[];
  labels: {
    theme: (name: string) => string;
    project: string;
    /** Shown in a theme's section that has nothing yet. */
    emptyTheme: string;
    /** Shown in the project's section when it has nothing. */
    emptyProject?: string;
    help: string;
  };
  /** Shown between the theme sections and the project's (e.g. built-ins). */
  beforeProject?: ReactNode;
  /** Head the project's section even when no theme has a section. */
  alwaysHeaders?: boolean;
  /** The grid's column width. */
  minColumn?: number;
}

const isCopy = (e: React.DragEvent) => e.ctrlKey || e.metaKey;

/** The collapse key of the project's own section. */
const PROJECT = '__project';

export function ThemeSections<T>({
  sections,
  renderItem,
  accepts,
  onDrop,
  onPlace,
  itemKey,
  onItemMenu,
  menuCount,
  leadMenuItems,
  extraMenuItems,
  labels,
  minColumn = 150,
  beforeProject,
  alwaysHeaders = false,
}: ThemeSectionsProps<T>) {
  const { t } = useTranslation('assets');
  const themes = useThemes();
  const collapsed = useLayoutStore((s) => s.collapsedSections);
  const toggle = useLayoutStore((s) => s.toggleSectionCollapsed);
  const [over, setOver] = useState<string | null | undefined>(undefined);
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    item: T;
    from: string | null;
  } | null>(null);
  const grid: React.CSSProperties = {
    display: 'grid',
    gridTemplateColumns: `repeat(auto-fill, minmax(${minColumn}px, 1fr))`,
    gap: 10,
  };
  // An item, with its context menu (from its section `from`).
  const item = (it: T, from: string | null) => (
    <div
      key={itemKey(it)}
      style={{ display: 'contents' }}
      onContextMenu={(e) => {
        if (menuItems(it, from).length === 0) return;
        e.preventDefault();
        onItemMenu?.(it);
        setMenu({ x: e.clientX, y: e.clientY, item: it, from });
      }}
    >
      {renderItem(it, () => {
        onItemMenu?.(it);
        return menuItems(it, from);
      })}
    </div>
  );
  const menuItems = (it: T, from: string | null): ContextMenuItem[] => {
    const places: { key: string | null; label: string }[] = [
      { key: null, label: labels.project },
      ...themes.map((th) => ({ key: th.id, label: th.name })),
    ];
    const entries = (copy: boolean): ContextMenuItem[] =>
      places
        .filter((p) => copy || p.key !== from)
        .map((p) => ({
          kind: 'item',
          label: p.label,
          onClick: () => onPlace(it, p.key, copy),
        }));
    const count = menuCount?.(it) ?? 1;
    const lead = leadMenuItems?.(it) ?? [];
    const extra = extraMenuItems?.(it) ?? [];
    const joined = (rest: ContextMenuItem[]): ContextMenuItem[] =>
      lead.length === 0
        ? rest
        : rest.length === 0
          ? lead
          : [...lead, { kind: 'divider' }, ...rest];
    if (themes.length === 0)
      return joined(extra[0]?.kind === 'divider' ? extra.slice(1) : extra);
    return joined([
      {
        kind: 'submenu',
        label:
          count > 1 ? t('sections.moveToN', { count }) : t('sections.moveTo'),
        items: entries(false),
      },
      {
        kind: 'submenu',
        label:
          count > 1 ? t('sections.copyToN', { count }) : t('sections.copyTo'),
        items: entries(true),
      },
      ...extra,
    ]);
  };
  const contextMenu = menu && (
    <ContextMenu
      x={menu.x}
      y={menu.y}
      items={menuItems(menu.item, menu.from)}
      onClose={() => setMenu(null)}
    />
  );
  // No theme has anything (and none is being edited): one plain list.
  if (!alwaysHeaders && !sections.some((s) => s.theme)) {
    const all = sections.flatMap((s) => s.items);
    return (
      <>
        {beforeProject}
        {all.length === 0 && labels.emptyProject ? (
          <EmptyHint text={labels.emptyProject} />
        ) : (
          <div style={grid}>{all.map((it) => item(it, null))}</div>
        )}
        {contextMenu}
      </>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {contextMenu}
      {sections.map((s) => {
        const key = s.theme?.id ?? null;
        const active = over === key;
        const shut = collapsed.includes(key ?? PROJECT);
        return (
          <div key={key ?? '__project'}>
            {!s.theme && beforeProject}
            <div
              className={s.theme ? 'vs-theme-section' : 'vs-project-section'}
              onDragOver={(e) => {
                if (!accepts(Array.from(e.dataTransfer.types))) return;
                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = isCopy(e) ? 'copy' : 'move';
                if (over !== key) setOver(key);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                  setOver(undefined);
              }}
              onDrop={(e) => {
                if (!accepts(Array.from(e.dataTransfer.types))) return;
                e.preventDefault();
                e.stopPropagation();
                setOver(undefined);
                onDrop(key, isCopy(e), e.dataTransfer);
              }}
              style={{
                borderRadius: 6,
                padding: 6,
                margin: -6,
                outline: active ? '1px dashed #6a9' : '1px dashed transparent',
                background: active ? 'rgba(80,160,120,0.08)' : undefined,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 11,
                  color: '#888',
                  textTransform: 'uppercase',
                  letterSpacing: 0.4,
                  marginBottom: shut ? 0 : 6,
                }}
              >
                <button
                  type="button"
                  className="vs-section-toggle"
                  aria-expanded={!shut}
                  title={shut ? t('sections.expand') : t('sections.collapse')}
                  onClick={() => toggle(key ?? PROJECT)}
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: 0,
                    border: 'none',
                    background: 'none',
                    color: 'inherit',
                    font: 'inherit',
                    letterSpacing: 'inherit',
                    textTransform: 'inherit',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  {shut ? (
                    <ChevronRight size={12} />
                  ) : (
                    <ChevronDown size={12} />
                  )}
                  {s.theme ? <Palette size={12} /> : <Folder size={12} />}
                  <span>
                    {s.theme ? labels.theme(s.theme.name) : labels.project}
                  </span>
                  {shut && (
                    <span style={{ color: '#666' }}>({s.items.length})</span>
                  )}
                </button>
                {s.theme && (
                  <HelpButton
                    topic="looks"
                    anchor="theme-assets"
                    tip={labels.help}
                  />
                )}
              </div>
              {shut ? null : s.items.length > 0 ? (
                <div style={grid}>{s.items.map((it) => item(it, key))}</div>
              ) : (
                <EmptyHint
                  text={
                    s.theme ? labels.emptyTheme : (labels.emptyProject ?? '')
                  }
                />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function EmptyHint({ text }: { text: string }) {
  return (
    <div
      style={{
        fontSize: 11,
        color: '#555',
        padding: '10px 4px',
        textAlign: 'center',
        border: '1px dashed #2a2a2a',
        borderRadius: 6,
        minHeight: 14,
      }}
    >
      {text}
    </div>
  );
}

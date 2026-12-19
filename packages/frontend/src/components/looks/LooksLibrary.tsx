/**
 * The Looks tab of the bottom dock: the project's themes in their order
 * (top first — the order of the look pickers, and the first theme naming a
 * default for an element kind decides it; user decision 2026-12-16), each
 * with its looks, then the built-in looks. Clicking a theme or a look opens
 * it in the look editor on the right.
 */
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  Plus,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  BUILTIN_LOOKS,
  LOOK_KINDS,
  THEME_FILE_EXT,
  type Look,
} from '@vspark/shared/looks';
import { useEditorStore } from '../../store/editorStore';
import { HelpButton } from '../../help/HelpButton';
import { useConfirm, usePrompt } from '../DialogProvider';
import { importTheme } from '../../mesh/themeFiles';
import { useNotice, useRemoveChooser } from './LookEditorPanel';
import { ThemeFromElementsDialog } from './ThemeFromElementsDialog';
import {
  createTheme,
  ensureOwnTheme,
  moveTheme,
  setLookField,
  useLooks,
  useThemes,
} from '../../mesh/looks';
import {
  builtinLooksOf,
  duplicateLook,
  elementsUsingLooks,
  removeLooksWithUses,
} from '../../mesh/lookActions';
import { useListSelection } from '../../hooks/useListSelection';
import { meshBatch } from '../../mesh/peer';
import { ContextMenu, type ContextMenuItem } from '../editor/ContextMenu';
import { useKindLabel, useLookName } from './LookPicker';
import { DND_LOOK } from '../editor/dnd';

const chip = (selected: boolean): CSSProperties => ({
  background: selected ? '#2a4a6a' : '#242424',
  border: `1px solid ${selected ? '#4a7aaa' : '#333'}`,
  color: '#ddd',
  borderRadius: 12,
  padding: '2px 10px',
  fontSize: 12,
  cursor: 'pointer',
});

const iconBtn: CSSProperties = {
  background: 'none',
  border: 'none',
  color: '#888',
  cursor: 'pointer',
  padding: 2,
  display: 'flex',
};

/** The looks of theme `themeId` by kind: one list per kind (LOOK_KINDS
 *  order first, then other kinds by name), each in the theme's order. */
export function lookGroups(looks: readonly Look[], themeId: string): Look[][] {
  const own = looks
    .filter((l) => l.themeId === themeId)
    .sort((a, b) => ((a.order ?? '') < (b.order ?? '') ? -1 : 1));
  const rank = (k: string) => {
    const i = LOOK_KINDS.indexOf(k);
    return i < 0 ? LOOK_KINDS.length : i;
  };
  const kinds = [...new Set(own.map((l) => l.kind))].sort(
    (a, b) => rank(a) - rank(b) || a.localeCompare(b)
  );
  return kinds.map((k) => own.filter((l) => l.kind === k));
}

function LookChip({
  look,
  selected,
  onPick,
  onMenu,
}: {
  look: Look;
  selected: boolean;
  /** A click: a plain one opens the look, Ctrl/Shift select (step 9). */
  onPick: (e: React.MouseEvent) => void;
  onMenu: (e: React.MouseEvent) => void;
}) {
  const { t } = useTranslation('looks');
  const name = useLookName();
  return (
    <button
      type="button"
      className="vs-looks-look"
      aria-selected={selected}
      style={chip(selected)}
      draggable
      title={t('dock.lookTip', {
        kind: t(`kind.${look.kind}`, { defaultValue: look.kind }),
      })}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'copy';
        e.dataTransfer.setData(DND_LOOK, look.id);
      }}
      onClick={onPick}
      onContextMenu={onMenu}
    >
      {name(look)}
    </button>
  );
}

export function LooksLibrary() {
  const { t } = useTranslation('looks');
  const themes = useThemes();
  const looks = useLooks();
  const prompt = usePrompt();
  const editing = useEditorStore((s) => s.lookEditing);
  const editLook = useEditorStore((s) => s.editLook);
  const [dragId, setDragId] = useState<string | null>(null);
  const kindLabel = useKindLabel();
  const confirm = useConfirm();
  const notice = useNotice();
  const removeChooser = useRemoveChooser();
  const fileRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [fromElements, setFromElements] = useState(false);

  const importFile = async (file: File) => {
    setImporting(true);
    try {
      const r = await importTheme(
        file,
        (cur, next) =>
          confirm({
            title: t('files.updateTitle'),
            message: t('files.updateMessage', {
              name: cur.name,
              from: cur.version || '—',
              to: next.version || '—',
            }),
            confirmLabel: t('files.update'),
          }),
        removeChooser
      );
      if (r.ok) editLook({ kind: 'theme', id: r.themeId });
      else if (r.error !== 'cancelled')
        await notice({
          title: t('files.importFailed'),
          message: t(`files.error.${r.error}`, {
            defaultValue: r.message ?? r.error,
          }),
        });
    } finally {
      setImporting(false);
    }
  };

  const newTheme = async () => {
    const name = await prompt({
      title: t('dock.newTheme'),
      message: t('dock.themeNamePrompt'),
      defaultValue: t('dock.newThemeName'),
    });
    if (!name?.trim()) return;
    const theme = await createTheme(name.trim());
    editLook({ kind: 'theme', id: theme.id });
  };

  // A new look of `kind` starts as a copy of the kind's first built-in one.
  const newLook = async (themeId: string, kind: string) => {
    const base = builtinLooksOf(kind)[0];
    if (!base) return;
    const look = await duplicateLook(
      base,
      themeId,
      t('dock.newLookName', { kind: kindLabel(kind) })
    );
    editLook({ kind: 'look', id: look.id });
  };
  const builtinKinds = [...new Set(BUILTIN_LOOKS.map((l) => l.kind))];
  const lookName = useLookName();

  // ── Several looks (multi-select step 9) ──────────────────────────────────
  // The chips in visual order: each theme's looks (one row per kind), then
  // the built-ins.
  const ordered = useMemo<Look[]>(
    () => [
      ...themes.flatMap((th) => lookGroups(looks, th.id).flat()),
      ...builtinKinds.flatMap((k) => BUILTIN_LOOKS.filter((l) => l.kind === k)),
    ],
    // builtinKinds is derived from a constant.
    [themes, looks]
  );
  const order = useMemo(() => ordered.map((l) => l.id), [ordered]);
  const sel = useListSelection('look', order);
  const pruneSelection = useEditorStore((s) => s.pruneSelection);
  useEffect(() => {
    const shown = new Set(order);
    pruneSelection('look', (id) => shown.has(id));
  }, [order, pruneSelection]);
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(
    null
  );
  /** The looks an action on `id` covers: the selection when `id` is in it. */
  const looksFor = (id: string): Look[] => {
    const ids = sel.isSelected(id) ? sel.ids : [id];
    return ids
      .map((x) => ordered.find((l) => l.id === x))
      .filter((l): l is Look => !!l);
  };
  /** Built-in looks have no theme; they can't be moved or deleted. */
  const ownLooks = (ls: Look[]) => ls.filter((l) => !!l.themeId);
  const pick = (e: React.MouseEvent, look: Look) => {
    sel.onItemClick(e, look.id);
    if (!(e.ctrlKey || e.metaKey || e.shiftKey))
      editLook({ kind: 'look', id: look.id });
  };
  const openMenu = (e: React.MouseEvent, look: Look) => {
    e.preventDefault();
    sel.ensureSelected(look.id);
    setMenu({ x: e.clientX, y: e.clientY, id: look.id });
  };
  /** Copies of the looks, each in its own theme (a built-in one in the
   *  project's own theme) — one undo step. */
  const duplicateMany = async (ls: Look[]) => {
    const own = ls.some((l) => !l.themeId)
      ? await ensureOwnTheme(t('dock.ownThemeName'))
      : null;
    const made = await Promise.all(
      meshBatch(() =>
        ls.map((l) =>
          duplicateLook(
            l,
            l.themeId ?? own!.id,
            t('editor.copyName', { name: lookName(l) })
          )
        )
      )
    );
    sel.clear();
    if (made.length === 1) editLook({ kind: 'look', id: made[0]!.id });
  };
  const moveMany = (ls: Look[], themeId: string) =>
    meshBatch(() => {
      for (const l of ownLooks(ls))
        if (l.themeId !== themeId) setLookField(l.id, 'themeId', themeId);
    });
  /** Delete the looks: one question — the keep/switch choice when elements
   *  use them, else a confirmation. One undo step. */
  const deleteMany = async (ls: Look[]) => {
    const own = ownLooks(ls);
    if (own.length === 0) return;
    const ids = own.map((l) => l.id);
    if (elementsUsingLooks(new Set(ids)).length === 0) {
      const ok = await confirm({
        title: t('selection.confirmTitle'),
        message:
          own.length === 1
            ? t('selection.confirmOne', { name: lookName(own[0]!) })
            : t('selection.confirmMany', { count: own.length }),
        confirmLabel: t('selection.confirmLabel'),
        danger: true,
      });
      if (!ok) return;
    }
    if (!(await removeLooksWithUses({ lookIds: ids }, removeChooser))) return;
    if (editing?.kind === 'look' && ids.includes(editing.id)) editLook(null);
    sel.clear();
  };
  const menuItems = (id: string): ContextMenuItem[] => {
    const ls = looksFor(id);
    const own = ownLooks(ls);
    const out: ContextMenuItem[] = [
      {
        kind: 'item',
        label:
          ls.length > 1
            ? t('selection.duplicateN', { count: ls.length })
            : t('selection.duplicate'),
        onClick: () => void duplicateMany(ls),
      },
    ];
    if (own.length && themes.length > 1)
      out.push({
        kind: 'submenu',
        label:
          own.length > 1
            ? t('selection.moveToN', { count: own.length })
            : t('selection.moveTo'),
        items: themes.map((th) => ({
          kind: 'item' as const,
          label: th.name || t('dock.unnamed'),
          onClick: () => moveMany(own, th.id),
        })),
      });
    if (own.length)
      out.push(
        { kind: 'divider' },
        {
          kind: 'item',
          danger: true,
          label:
            own.length > 1
              ? t('selection.deleteN', { count: own.length })
              : t('selection.delete'),
          onClick: () => void deleteMany(ls),
        }
      );
    return out;
  };
  const chipFor = (l: Look) => (
    <LookChip
      key={l.id}
      look={l}
      selected={
        sel.isSelected(l.id) ||
        (editing?.kind === 'look' && editing.id === l.id)
      }
      onPick={(e) => pick(e, l)}
      onMenu={(e) => openMenu(e, l)}
    />
  );

  return (
    <div
      className="vs-looks-list"
      tabIndex={-1}
      onClick={(e) => {
        // A click on empty space clears the selection.
        if (!(e.target as HTMLElement).closest('button, select, input'))
          sel.clear();
      }}
      onKeyDown={(e) => {
        if ((e.target as HTMLElement).closest('input, select, textarea'))
          return;
        if (e.key === 'Escape' && sel.ids.length) {
          e.stopPropagation();
          sel.clear();
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
          e.preventDefault();
          sel.selectAll();
        } else if (e.key === 'Delete' && sel.ids.length) {
          // The looks, not the selected scene element.
          e.preventDefault();
          e.stopPropagation();
          void deleteMany(looksFor(sel.ids[0]!));
        }
      }}
      style={{
        outline: 'none',
        flex: 1,
        minHeight: 0,
        overflowY: 'auto',
        padding: 12,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        fontSize: 12,
        color: '#ccc',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button
          type="button"
          className="vs-looks-new-theme"
          onClick={newTheme}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            background: '#1a3a5a',
            border: 'none',
            color: '#9cf',
            borderRadius: 4,
            padding: '4px 10px',
            cursor: 'pointer',
            fontSize: 12,
          }}
        >
          <Plus size={13} /> {t('dock.newTheme')}
        </button>
        <button
          type="button"
          className="vs-looks-import-theme"
          title={t('files.importTip')}
          disabled={importing}
          onClick={() => fileRef.current?.click()}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            background: '#242424',
            border: '1px solid #333',
            color: '#ccc',
            borderRadius: 4,
            padding: '4px 10px',
            cursor: 'pointer',
            fontSize: 12,
          }}
        >
          <Upload size={13} /> {t('files.import')}
        </button>
        <button
          type="button"
          className="vs-looks-from-elements"
          title={t('fromElements.tip')}
          onClick={() => setFromElements(true)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            background: '#242424',
            border: '1px solid #333',
            color: '#ccc',
            borderRadius: 4,
            padding: '4px 10px',
            cursor: 'pointer',
            fontSize: 12,
          }}
        >
          <Wand2 size={13} /> {t('fromElements.open')}
        </button>
        {fromElements && (
          <ThemeFromElementsDialog onClose={() => setFromElements(false)} />
        )}
        <input
          ref={fileRef}
          type="file"
          className="vs-looks-import-file"
          accept={`${THEME_FILE_EXT},.zip`}
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void importFile(f);
          }}
        />
        <span style={{ color: '#777' }}>{t('dock.orderHint')}</span>
        <div style={{ flex: 1 }} />
        {sel.ids.length > 1 && (
          <span
            role="status"
            style={{ color: '#8ab', display: 'flex', alignItems: 'center' }}
          >
            {t('selection.count', { count: sel.ids.length })}
            <HelpButton
              topic="looks"
              anchor="select-several"
              tip={t('selection.help')}
            />
          </span>
        )}
        <HelpButton topic="looks" anchor="dock" tip={t('dock.help')} />
      </div>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menuItems(menu.id)}
          onClose={() => setMenu(null)}
        />
      )}

      {themes.length === 0 && (
        <div style={{ color: '#777' }}>{t('dock.empty')}</div>
      )}

      {themes.map((theme, i) => {
        const groups = lookGroups(looks, theme.id);
        const selected = editing?.kind === 'theme' && editing.id === theme.id;
        return (
          <div
            key={theme.id}
            className="vs-looks-theme-row"
            onDragOver={(e) => {
              if (dragId) e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragId && dragId !== theme.id) moveTheme(dragId, i);
              setDragId(null);
            }}
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              padding: 8,
              borderRadius: 6,
              background: '#1a1a1a',
              border: `1px solid ${dragId && dragId !== theme.id ? '#3a5a7a' : '#2a2a2a'}`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span
                draggable
                onDragStart={() => setDragId(theme.id)}
                onDragEnd={() => setDragId(null)}
                title={t('dock.dragTip')}
                style={{ cursor: 'grab', color: '#666', display: 'flex' }}
              >
                <GripVertical size={14} />
              </span>
              <span style={{ color: '#666', width: 14 }}>{i + 1}</span>
              <button
                type="button"
                className="vs-looks-theme"
                onClick={() => editLook({ kind: 'theme', id: theme.id })}
                style={{
                  ...chip(selected),
                  borderRadius: 4,
                  fontWeight: 600,
                }}
              >
                {theme.name || t('dock.unnamed')}
              </button>
              {theme.own && (
                <span style={{ color: '#888', fontSize: 11 }}>
                  {t('dock.ownBadge')}
                </span>
              )}
              {theme.version && (
                <span style={{ color: '#666', fontSize: 11 }}>
                  v{theme.version}
                </span>
              )}
              <div style={{ flex: 1 }} />
              <button
                type="button"
                className="vs-looks-theme-up"
                disabled={i === 0}
                title={t('dock.up')}
                aria-label={t('dock.up')}
                onClick={() => moveTheme(theme.id, i - 1)}
                style={iconBtn}
              >
                <ArrowUp size={13} />
              </button>
              <button
                type="button"
                className="vs-looks-theme-down"
                disabled={i === themes.length - 1}
                title={t('dock.down')}
                aria-label={t('dock.down')}
                onClick={() => moveTheme(theme.id, i + 1)}
                style={iconBtn}
              >
                <ArrowDown size={13} />
              </button>
            </div>
            {groups.map((group) => (
              <div
                key={group[0]!.kind}
                className="vs-looks-kind-row"
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <span style={{ color: '#777', width: 110, fontSize: 11 }}>
                  {kindLabel(group[0]!.kind)}
                </span>
                {group.map(chipFor)}
              </div>
            ))}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <select
                className="vs-looks-add-look"
                value=""
                title={t('dock.newLookTip')}
                onChange={(e) => {
                  if (e.target.value) void newLook(theme.id, e.target.value);
                }}
                style={{ ...chip(false), color: '#9cf' }}
              >
                <option value="">+ {t('dock.newLook')}</option>
                {LOOK_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {kindLabel(k)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        );
      })}

      <div style={{ color: '#888', marginTop: 4 }}>{t('picker.builtin')}</div>
      {builtinKinds.map((kind) => (
        <div
          key={kind}
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <span style={{ color: '#777', width: 110, fontSize: 11 }}>
            {kindLabel(kind)}
          </span>
          {BUILTIN_LOOKS.filter((l) => l.kind === kind).map(chipFor)}
        </div>
      ))}
    </div>
  );
}

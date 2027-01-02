import { isDeleteKey } from '../../lib/keys';
import { useState, useRef, useEffect, useMemo } from 'react';
import { notifyError } from '../../lib/notify';
import { pushToast } from '../../store/toastStore';
import { elementRoots } from '../../store/listSelection';
import { Puzzle, Palette } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useProjectStore } from '../../store/projectStore';
import { useSelectionStore } from '../../store/selectionStore';
import { useLookEditStore, currentLookEntry } from '../../store/lookEditStore';
import { useComposeViewStore } from '../../store/composeViewStore';
import { useCatalogStore, type PresetSummary } from '../../store/catalogStore';
import { useClipboardStore } from '../../store/clipboardStore';
import { HelpButton } from '../../help/HelpButton';
import {
  getPresets,
  createPreset,
  deletePreset,
  getPreset,
  getBuiltinPresets,
  getBuiltinPreset,
  serializePreset,
  type BuiltinPresetSummary,
} from '../../api/client';
import {
  ensureOwnTheme,
  setThemeField,
  themesNow,
  useLooks,
  useThemes,
} from '../../mesh/looks';
import type { ThemePreset } from '@vspark/shared/looks';
import {
  placePreset,
  sectionsOf,
  type PresetSource,
} from '../../mesh/themeAssets';
import { ThemeSections } from './ThemeSections';
import { DND_PRESET } from './dnd';
import { useChoose, useConfirm } from '../DialogProvider';
import { randomUUID } from '@fennsorenn/mesh';
import { useListSelection } from '../../hooks/useListSelection';
import { meshBatch } from '../../mesh/peer';
import { ContextMenu, type ContextMenuItem } from './ContextMenu';
import {
  clipboardPreset,
  copyToClipboard,
  pasteLatestFromClipboard,
  presetClipboardItem,
} from '../../clipboard';
import { instantiatePresetAtSelection } from '../../pastePreset';
import { themeIdOf } from '@vspark/shared/looks';

/** A card in the list: a theme's preset or a project preset. */
type PresetItem =
  | { kind: 'theme'; themeId: string; key: string; preset: ThemePreset }
  | { kind: 'project'; preset: PresetSummary };

/** A selected card (multi-select step 9) — a list item or a built-in. */
type Picked = PresetItem | { kind: 'builtin'; builtin: BuiltinPresetSummary };

/** Selection ids of built-in cards carry this prefix. */
const BUILTIN = 'builtin:';

/** A card's selection id: `<themeId>/<key>` for a theme's preset, the id for
 *  a project preset. */
const keyOf = (it: PresetItem) =>
  it.kind === 'theme' ? `${it.themeId}/${it.key}` : it.preset.id;

/** Where a card is stored, for a move or copy (built-ins have none). */
const sourceOf = (p: Picked): PresetSource | null =>
  p.kind === 'theme'
    ? { kind: 'theme', themeId: p.themeId, key: p.key }
    : p.kind === 'project'
      ? { kind: 'project', id: p.preset.id }
      : null;

/** Save a preset payload as a .json download. */
function download(name: string, payload: unknown) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name.replace(/[^a-zA-Z0-9._-]/g, '_')}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function PresetLibrary() {
  const { t } = useTranslation('presets');
  const { t: tc } = useTranslation('common');
  // A Use button's tooltip: where the preset goes, or why it can't go yet.
  const addTitle = (rootKind: string, hasTarget: boolean) =>
    rootKind === 'compose_layer'
      ? t(hasTarget ? 'card.useCompose' : 'card.needCompose')
      : t(hasTarget ? 'card.use3d' : 'card.need3d');
  const projectId = useProjectStore((s) => s.projectId);
  const activeSceneId = useProjectStore((s) => s.activeSceneId);
  const activeComposeSceneId = useComposeViewStore(
    (s) => s.activeComposeSceneId
  );
  const selectedNodeId = useSelectionStore((s) => s.selectedNodeId);
  const selectedComposeLayerId = useSelectionStore(
    (s) => s.selectedComposeLayerId
  );
  const presets = useCatalogStore((s) => s.presets);
  const setPresets = useCatalogStore((s) => s.setPresets);
  const addPreset = useCatalogStore((s) => s.addPreset);
  const removePreset = useCatalogStore((s) => s.removePreset);
  const [saving, setSaving] = useState(false);
  const [instantiating, setInstantiating] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [embedAssets, setEmbedAssets] = useState(false);
  const [showSaveForm, setShowSaveForm] = useState(false);
  const [builtins, setBuiltins] = useState<BuiltinPresetSummary[]>([]);
  // Built-in presets come from the server in English; their shown name and
  // description are looked up by id in presets:builtin.*.
  const builtinKey = (b: BuiltinPresetSummary) =>
    `builtin.${b.id.replace(/^builtin:/, '')}`;
  const builtinName = (b: BuiltinPresetSummary) =>
    t(`${builtinKey(b)}.name`, { defaultValue: b.name });
  const builtinDescription = (b: BuiltinPresetSummary) =>
    b.description
      ? t(`${builtinKey(b)}.description`, { defaultValue: b.description })
      : '';
  const fileInputRef = useRef<HTMLInputElement>(null);
  const themes = useThemes();
  const looks = useLooks();
  const lookEditing = useLookEditStore((s) => currentLookEntry(s.lookEditing));
  // The theme open in the look editor: its section shows even when empty,
  // as a drop target (theme assets plan).
  const editedThemeId =
    lookEditing?.kind === 'theme'
      ? lookEditing.id
      : lookEditing?.kind === 'look'
        ? themeIdOf(looks.find((l) => l.id === lookEditing.id))
        : null;
  const choose = useChoose();
  const confirm = useConfirm();
  const pruneSelection = useSelectionStore((s) => s.pruneSelection);
  const [builtinMenu, setBuiltinMenu] = useState<{
    x: number;
    y: number;
    key: string;
  } | null>(null);
  const { t: tl } = useTranslation('looks');
  const presetItems = useMemo<PresetItem[]>(
    () => [
      ...themes.flatMap((th) =>
        Object.entries(th.presets ?? {})
          .filter((e): e is [string, ThemePreset] => !!e[1])
          .map(([key, preset]) => ({
            kind: 'theme' as const,
            themeId: th.id,
            key,
            preset,
          }))
      ),
      ...presets.map((preset) => ({ kind: 'project' as const, preset })),
    ],
    [themes, presets]
  );

  // Built-in presets are shipped with the app and don't depend on the project.
  useEffect(() => {
    getBuiltinPresets()
      .then(setBuiltins)
      .catch(() => {});
  }, []);

  const sections = useMemo(
    () =>
      sectionsOf(
        presetItems,
        (it) => (it.kind === 'theme' ? it.themeId : undefined),
        themes,
        editedThemeId
      ),
    [presetItems, themes, editedThemeId]
  );
  // The cards in visual order: the themes' sections, the built-ins, then the
  // project's section.
  const order = useMemo(
    () => [
      ...sections.filter((x) => x.theme).flatMap((x) => x.items.map(keyOf)),
      ...builtins.map((b) => BUILTIN + b.id),
      ...sections.filter((x) => !x.theme).flatMap((x) => x.items.map(keyOf)),
    ],
    [sections, builtins]
  );
  const sel = useListSelection('preset', order);
  useEffect(() => {
    const shown = new Set(order);
    pruneSelection('preset', (id) => shown.has(id));
  }, [order, pruneSelection]);
  /** The cards an action on `key` covers: the selection when `key` is in it. */
  const keysFor = (key: string) => (sel.isSelected(key) ? sel.ids : [key]);
  const pick = (key: string): Picked | null => {
    if (key.startsWith(BUILTIN)) {
      const b = builtins.find((x) => BUILTIN + x.id === key);
      return b ? { kind: 'builtin', builtin: b } : null;
    }
    return presetItems.find((it) => keyOf(it) === key) ?? null;
  };
  const picked = (keys: readonly string[]) =>
    keys.map(pick).filter((p): p is Picked => !!p);
  /** A card's name and payload (fetched for project presets and built-ins). */
  const contentOf = async (
    p: Picked
  ): Promise<{ name: string; payload: unknown }> => {
    if (p.kind === 'theme')
      return { name: p.preset.name, payload: p.preset.payload };
    if (p.kind === 'project') {
      const d = await getPreset(p.preset.id);
      return { name: d.name, payload: d.payload };
    }
    const d = await getBuiltinPreset(p.builtin.id);
    return { name: builtinName(p.builtin), payload: d.payload };
  };

  const handleInstantiateBuiltin = async (id: string) => {
    setInstantiating(id);
    try {
      const data = await getBuiltinPreset(id);
      if (!(await instantiatePayload(data.payload)))
        notifyError(t('errors.noTarget'));
    } catch (e) {
      notifyError(t('errors.useFailed'), e);
    } finally {
      setInstantiating(null);
    }
  };

  const loadPresets = async () => {
    if (!projectId) return;
    try {
      const list = await getPresets(projectId);
      setPresets(list);
    } catch {
      /* ignore */
    }
  };

  /** Move (or copy) presets to a theme or (null) the project, one after
   *  the other. */
  const place = async (
    from: readonly PresetSource[],
    to: string | null,
    copy: boolean
  ) => {
    try {
      for (const f of from) await placePreset(f, to, copy);
    } catch (e) {
      notifyError(t('errors.moveFailed'), e);
    }
    await loadPresets();
  };

  /** Instantiate a preset payload, routing it to the 3D scene or the compose
   *  scene depending on the preset's rootKind. */
  const instantiatePayload = async (rawPayload: unknown) => {
    const result = await instantiatePresetAtSelection(rawPayload);
    // The objects are placed, but some of the files they use did not come
    // along — say which, or they arrive half-built without a word.
    if (result && result.missingAssets.length > 0)
      pushToast(
        'error',
        t('errors.missingAssets', { count: result.missingAssets.length }),
        { detail: result.missingAssets.join('\n') }
      );
    return result;
  };

  const handleSave = async () => {
    if (!projectId || !name.trim()) return;
    // Several selected elements of one kind make one preset (multi-select
    // step 5): each is a top-level entry.
    const roots = elementRoots(useSelectionStore.getState());
    if (!roots) return;
    setSaving(true);
    try {
      const preset = await createPreset(projectId, {
        name: name.trim(),
        description: description.trim(),
        rootKind: roots.rootKind,
        ...(roots.ids.length > 1
          ? { rootIds: roots.ids }
          : { rootId: roots.ids[0] }),
        embedAssets,
      });
      addPreset(preset as unknown as PresetSummary);
      setName('');
      setDescription('');
      setShowSaveForm(false);
    } catch (e) {
      notifyError(t('errors.saveFailed'), e);
    } finally {
      setSaving(false);
    }
  };

  const handleInstantiate = async (presetId: string) => {
    if (!projectId) return;
    setInstantiating(presetId);
    try {
      const presetData = await getPreset(presetId);
      const result = await instantiatePayload(presetData.payload);
      if (!result) notifyError(t('errors.noTarget'));
    } catch (e) {
      notifyError(t('errors.useFailed'), e);
    } finally {
      setInstantiating(null);
    }
  };

  /** Copy a project preset into a theme (it travels with the theme's file,
   *  and goes with the theme). */
  const handleAddToTheme = async (presetIds: readonly string[]) => {
    if (presetIds.length === 0) return;
    const list = themesNow();
    let themeId: string | null;
    if (list.length === 0)
      themeId = (await ensureOwnTheme(tl('dock.ownThemeName'))).id;
    else if (list.length === 1) themeId = list[0].id;
    else
      themeId = await choose({
        title: t('theme.pickTitle'),
        message: t('theme.pickMessage'),
        choices: list.map((th) => ({ value: th.id, label: th.name })),
      });
    if (!themeId) return;
    try {
      const all = await Promise.all(presetIds.map((id) => getPreset(id)));
      // One undo step for all of them.
      meshBatch(() => {
        for (const data of all)
          setThemeField(themeId, `presets.${randomUUID()}`, {
            name: data.name,
            ...(data.description ? { description: data.description } : {}),
            rootKind: data.rootKind,
            payload: data.payload,
          });
      });
    } catch (e) {
      notifyError(t('errors.addToThemeFailed'), e);
    }
  };

  const handleDelete = async (presetId: string) => {
    try {
      await deletePreset(presetId);
      removePreset(presetId);
    } catch (e) {
      notifyError(t('errors.deleteFailed'), e);
    }
  };

  const handleExport = async (presetId: string) => {
    try {
      const presetData = await getPreset(presetId);
      download(presetData.name, presetData.payload);
    } catch (e) {
      notifyError(t('errors.exportFailed'), e);
    }
  };

  // ── Several cards (multi-select step 9) ─────────────────────────────────
  /** Insert the cards' presets, one after the other. */
  const insertMany = async (ps: readonly Picked[]) => {
    setInstantiating('__many');
    try {
      for (const p of ps)
        await instantiatePayload((await contentOf(p)).payload);
    } catch (e) {
      notifyError(t('errors.useFailed'), e);
    } finally {
      setInstantiating(null);
    }
  };
  /** Download each card's preset as its own .json file. */
  const exportMany = async (ps: readonly Picked[]) => {
    try {
      for (const p of ps) {
        const c = await contentOf(p);
        download(c.name, c.payload);
      }
    } catch (e) {
      notifyError(t('errors.exportFailed'), e);
    }
  };
  /** Delete the cards' presets after asking once (built-ins are skipped).
   *  A theme's presets come back with undo; project presets don't. */
  const deleteMany = async (ps: readonly Picked[]) => {
    const own = ps.filter((p) => p.kind !== 'builtin') as PresetItem[];
    if (own.length === 0) return;
    const project = own.filter((p) => p.kind === 'project');
    const ok = await confirm({
      title: t('selection.confirmTitle'),
      message:
        (own.length === 1
          ? t('selection.confirmOne', { name: own[0]!.preset.name })
          : t('selection.confirmMany', { count: own.length })) +
        (project.length ? ' ' + t('selection.noUndo') : ''),
      confirmLabel: t('selection.confirmLabel'),
      danger: true,
    });
    if (!ok) return;
    meshBatch(() => {
      for (const p of own)
        if (p.kind === 'theme')
          setThemeField(p.themeId, `presets.${p.key}`, null);
    });
    await Promise.all(project.map((p) => handleDelete(p.preset.id)));
    sel.clear();
  };
  /** The menu entries for a card: they act on the selection when the card
   *  is in it. */
  const cardMenu = (key: string): ContextMenuItem[] => {
    const ps = picked(keysFor(key));
    const n = ps.length;
    const project = ps.filter((p) => p.kind === 'project');
    const deletable = ps.filter((p) => p.kind !== 'builtin').length;
    const out: ContextMenuItem[] = [
      {
        kind: 'item',
        label: n > 1 ? t('selection.useN', { count: n }) : t('card.useOne'),
        disabled: instantiating !== null,
        onClick: () => void insertMany(ps),
      },
      {
        kind: 'item',
        label: n > 1 ? t('selection.exportN', { count: n }) : t('card.export'),
        onClick: () => void exportMany(ps),
      },
    ];
    if (project.length)
      out.push({
        kind: 'item',
        label:
          project.length > 1
            ? t('selection.addToThemeN', { count: project.length })
            : t('selection.addToTheme'),
        onClick: () =>
          void handleAddToTheme(
            project.map((p) => (p as { preset: PresetSummary }).preset.id)
          ),
      });
    if (deletable)
      out.push(
        { kind: 'divider' },
        {
          kind: 'item',
          danger: true,
          label:
            deletable > 1
              ? t('selection.deleteN', { count: deletable })
              : t('selection.delete'),
          onClick: () => void deleteMany(ps),
        }
      );
    return out;
  };
  /** A card's selection props: a click (not on its buttons) selects it. */
  const selectable = (key: string) => ({
    'aria-selected': sel.isSelected(key),
    onClick: (e: React.MouseEvent) => {
      if ((e.target as HTMLElement).closest('button')) return;
      sel.onItemClick(e, key);
    },
  });
  const selectedStyle = (key: string): React.CSSProperties =>
    sel.isSelected(key)
      ? { background: '#1c2a36', border: '1px solid #4a8ac0' }
      : {};
  /** What a card's drag carries: the selected presets when it is selected
   *  with others, else itself. */
  const dragSources = (key: string, self: PresetSource): PresetSource[] =>
    sel.isSelected(key) && sel.ids.length > 1
      ? picked(sel.ids)
          .map(sourceOf)
          .filter((x): x is PresetSource => !!x)
      : [self];

  const handleImport = async (file: File) => {
    if (!projectId) return;
    try {
      const text = await file.text();
      const payload = JSON.parse(text);
      const result = await instantiatePayload(payload);
      if (!result) notifyError(t('errors.importInvalid', { file: file.name }));
    } catch (e) {
      notifyError(t('errors.importFailed', { file: file.name }), e);
    }
  };

  const handleCopy = async () => {
    const roots = elementRoots(useSelectionStore.getState());
    if (!roots) return;
    try {
      const payload = await serializePreset(
        roots.rootKind,
        roots.ids.length > 1 ? roots.ids : roots.ids[0]!,
        false
      );
      await copyToClipboard(
        presetClipboardItem(payload),
        useClipboardStore.getState().setClipboard
      );
    } catch (e) {
      notifyError(t('errors.copyFailed'), e);
    }
  };

  const handlePaste = async () => {
    if (!projectId) return;
    try {
      const preset = clipboardPreset(
        await pasteLatestFromClipboard(
          useClipboardStore.getState().clipboardPayload
        )
      );
      if (preset) await instantiatePayload(preset);
    } catch (e) {
      notifyError(t('errors.pasteFailed'), e);
    }
  };

  const canSave = selectedNodeId || selectedComposeLayerId;

  const sectionHeader: React.CSSProperties = {
    fontSize: 10,
    fontWeight: 600,
    textTransform: 'uppercase' as const,
    color: '#888',
    padding: '6px 8px',
    letterSpacing: '0.5px',
    background: '#181818',
    borderBottom: '1px solid #2a2a2a',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
  };

  const btnStyle: React.CSSProperties = {
    background: '#2a2a2a',
    border: '1px solid #3a3a3a',
    borderRadius: 3,
    color: '#ccc',
    fontSize: 11,
    padding: '3px 8px',
    cursor: 'pointer',
  };

  const groupLabel: React.CSSProperties = {
    fontSize: 10,
    fontWeight: 700,
    color: '#666',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    margin: '2px 2px 6px',
  };

  const modalInput: React.CSSProperties = {
    background: '#1a1a1a',
    border: '1px solid #3a3a3a',
    borderRadius: 4,
    color: '#ccc',
    padding: '6px 8px',
    fontSize: 12,
  };

  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Actions bar */}
      <div style={sectionHeader}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          {t('header')}
          <HelpButton topic="presets" anchor="what" tip={t('help.presets')} />
          {sel.ids.length > 1 && (
            <span
              role="status"
              style={{ textTransform: 'none', fontWeight: 400, color: '#8ab' }}
            >
              {tc('selection.count', { count: sel.ids.length })}
              <HelpButton
                topic="presets"
                anchor="select-several"
                tip={t('help.selectSeveral')}
              />
            </span>
          )}
        </span>
        <div style={{ display: 'flex', gap: 4 }}>
          <button
            className="vs-preset-save"
            style={{ ...btnStyle, opacity: canSave ? 1 : 0.4 }}
            onClick={() => {
              if (!canSave) return;
              setShowSaveForm(true);
              loadPresets();
            }}
            disabled={!canSave}
            title={
              canSave ? t('actions.saveTitle') : t('actions.saveDisabledTitle')
            }
          >
            {t('actions.save')}
          </button>
          <button
            className="vs-preset-copy"
            style={{ ...btnStyle, opacity: canSave ? 1 : 0.4 }}
            onClick={handleCopy}
            disabled={!canSave}
            title={
              canSave ? t('actions.copyTitle') : t('actions.saveDisabledTitle')
            }
          >
            {t('actions.copy')}
          </button>
          <button
            className="vs-preset-paste"
            style={btnStyle}
            onClick={handlePaste}
            title={t('actions.pasteTitle')}
          >
            {t('actions.paste')}
          </button>
          <button
            className="vs-preset-import"
            style={btnStyle}
            onClick={() => fileInputRef.current?.click()}
            title={t('actions.importTitle')}
          >
            {t('actions.import')}
          </button>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".json"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleImport(f);
          e.target.value = '';
        }}
      />

      {/* Preset list */}
      <div
        className="vs-preset-grid"
        tabIndex={-1}
        style={{ flex: 1, overflowY: 'auto', padding: 8, outline: 'none' }}
        onClick={(e) => {
          // A click on empty space clears the selection.
          if (!(e.target as HTMLElement).closest('[aria-selected], button'))
            sel.clear();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && sel.ids.length) {
            e.stopPropagation();
            sel.clear();
          } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
            e.preventDefault();
            sel.selectAll();
          } else if (isDeleteKey(e) && sel.ids.length) {
            // The presets, not the selected scene element.
            e.preventDefault();
            e.stopPropagation();
            void deleteMany(picked(sel.ids));
          }
        }}
      >
        <ThemeSections<PresetItem>
          sections={sections}
          minColumn={180}
          renderItem={(it) => {
            if (it.kind === 'theme') {
              const th = themes.find((x) => x.id === it.themeId)!;
              const { key, preset: p } = it;
              const target =
                p.rootKind === 'compose_layer'
                  ? activeComposeSceneId
                  : activeSceneId;
              const busy = instantiating === `${th.id}/${key}`;
              return (
                <div
                  key={key}
                  className="vs-theme-preset-card"
                  draggable
                  title={t('dragHint')}
                  {...selectable(keyOf(it))}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'copyMove';
                    e.dataTransfer.setData(
                      DND_PRESET,
                      JSON.stringify(
                        dragSources(keyOf(it), {
                          kind: 'theme',
                          themeId: th.id,
                          key,
                        })
                      )
                    );
                  }}
                  style={{
                    cursor: 'grab',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                    padding: '8px 10px',
                    borderRadius: 6,
                    border: '1px solid #2a2a2a',
                    background: '#181818',
                    fontSize: 12,
                    color: '#ccc',
                    ...selectedStyle(keyOf(it)),
                  }}
                >
                  <div
                    style={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {p.rootKind === 'scene_node' ? (
                      <Puzzle
                        size={14}
                        style={{ verticalAlign: '-2px', marginRight: 4 }}
                      />
                    ) : (
                      <Palette
                        size={14}
                        style={{ verticalAlign: '-2px', marginRight: 4 }}
                      />
                    )}
                    {p.name}
                  </div>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      className="vs-theme-preset-use"
                      style={{
                        ...btnStyle,
                        fontSize: 10,
                        padding: '2px 5px',
                        opacity: busy ? 0.5 : 1,
                      }}
                      disabled={busy || !target}
                      title={addTitle(p.rootKind, !!target)}
                      onClick={async () => {
                        setInstantiating(`${th.id}/${key}`);
                        try {
                          await instantiatePayload(p.payload);
                        } catch (e) {
                          notifyError(t('errors.useFailed'), e);
                        } finally {
                          setInstantiating(null);
                        }
                      }}
                    >
                      {t('card.use')}
                    </button>
                    <button
                      className="vs-theme-preset-remove"
                      style={{
                        ...btnStyle,
                        fontSize: 10,
                        padding: '2px 5px',
                        color: '#a55',
                      }}
                      title={t('theme.removeTitle', { name: th.name })}
                      onClick={() =>
                        setThemeField(th.id, `presets.${key}`, null)
                      }
                    >
                      {t('card.delete')}
                    </button>
                  </div>
                </div>
              );
            }
            const p = it.preset;
            return (
              <div
                key={p.id}
                className="vs-preset-card"
                draggable
                title={t('dragHint')}
                {...selectable(p.id)}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'copyMove';
                  e.dataTransfer.setData(
                    DND_PRESET,
                    JSON.stringify(
                      dragSources(p.id, { kind: 'project', id: p.id })
                    )
                  );
                }}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  padding: '8px 10px',
                  borderRadius: 6,
                  border: '1px solid #2a2a2a',
                  background: '#1a1a1a',
                  cursor: 'grab',
                  fontSize: 12,
                  color: '#ccc',
                  ...selectedStyle(p.id),
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {p.rootKind === 'scene_node' ? (
                      <Puzzle
                        size={14}
                        style={{ verticalAlign: '-2px', marginRight: 4 }}
                      />
                    ) : (
                      <Palette
                        size={14}
                        style={{ verticalAlign: '-2px', marginRight: 4 }}
                      />
                    )}
                    {p.name}
                  </div>
                  {p.description && (
                    <div
                      style={{
                        fontSize: 10,
                        color: '#666',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {p.description}
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                  {(() => {
                    const target =
                      p.rootKind === 'compose_layer'
                        ? activeComposeSceneId
                        : activeSceneId;
                    return (
                      <button
                        className="vs-preset-use"
                        style={{
                          ...btnStyle,
                          fontSize: 10,
                          padding: '2px 5px',
                          opacity: instantiating === p.id ? 0.5 : 1,
                        }}
                        onClick={() => handleInstantiate(p.id)}
                        disabled={instantiating === p.id || !target}
                        title={addTitle(p.rootKind, !!target)}
                      >
                        {t('card.use')}
                      </button>
                    );
                  })()}
                  <button
                    className="vs-preset-export"
                    style={{ ...btnStyle, fontSize: 10, padding: '2px 5px' }}
                    onClick={() => handleExport(p.id)}
                    title={t('card.exportTitle')}
                  >
                    {t('card.export')}
                  </button>
                  <button
                    className="vs-preset-add-to-theme"
                    style={{ ...btnStyle, fontSize: 10, padding: '2px 5px' }}
                    onClick={() => handleAddToTheme([p.id])}
                    title={t('theme.addTitle')}
                  >
                    {t('theme.add')}
                  </button>
                  <button
                    className="vs-preset-delete"
                    style={{
                      ...btnStyle,
                      fontSize: 10,
                      padding: '2px 5px',
                      color: '#a55',
                    }}
                    onClick={() => void deleteMany([it])}
                    title={t('card.deleteTitle')}
                  >
                    {t('card.delete')}
                  </button>
                </div>
              </div>
            );
          }}
          accepts={(types) => types.includes(DND_PRESET)}
          onDrop={(to, copy, data) => {
            let from: PresetSource | PresetSource[];
            try {
              from = JSON.parse(data.getData(DND_PRESET)) as
                | PresetSource
                | PresetSource[];
            } catch {
              return;
            }
            void place(Array.isArray(from) ? from : [from], to, copy);
          }}
          onPlace={(it, to, copy) =>
            void place(
              picked(keysFor(keyOf(it)))
                .map(sourceOf)
                .filter((x): x is PresetSource => !!x),
              to,
              copy
            )
          }
          itemKey={keyOf}
          onItemMenu={(it) => sel.ensureSelected(keyOf(it))}
          menuCount={(it) =>
            picked(keysFor(keyOf(it))).filter((p) => p.kind !== 'builtin')
              .length
          }
          extraMenuItems={(it) => cardMenu(keyOf(it))}
          labels={{
            theme: (name) => t('groups.theme', { name }),
            project: t('groups.project'),
            emptyTheme: t('sections.emptyTheme'),
            emptyProject:
              t('empty.noPresets') +
              (canSave ? t('empty.selectNode') : t('empty.selectFirst')),
            help: t('theme.help'),
          }}
          alwaysHeaders={builtins.length > 0}
          beforeProject={
            builtins.length > 0 ? (
              <div style={{ marginBottom: 12 }}>
                {/* Built-in (shipped, read-only) presets */}

                <>
                  <div style={groupLabel}>{t('groups.builtin')}</div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns:
                        'repeat(auto-fill, minmax(180px, 1fr))',
                      gap: 8,
                      marginBottom: 10,
                    }}
                  >
                    {builtins.map((b) => {
                      const target =
                        b.rootKind === 'compose_layer'
                          ? activeComposeSceneId
                          : activeSceneId;
                      return (
                        <div
                          key={b.id}
                          className="vs-preset-builtin-card"
                          {...selectable(BUILTIN + b.id)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            sel.ensureSelected(BUILTIN + b.id);
                            setBuiltinMenu({
                              x: e.clientX,
                              y: e.clientY,
                              key: BUILTIN + b.id,
                            });
                          }}
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 6,
                            padding: '8px 10px',
                            borderRadius: 6,
                            border: '1px solid #2a2a2a',
                            background: '#181818',
                            fontSize: 12,
                            color: '#ccc',
                            ...selectedStyle(BUILTIN + b.id),
                          }}
                        >
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div
                              style={{
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {b.rootKind === 'scene_node' ? (
                                <Puzzle
                                  size={14}
                                  style={{
                                    verticalAlign: '-2px',
                                    marginRight: 4,
                                  }}
                                />
                              ) : (
                                <Palette
                                  size={14}
                                  style={{
                                    verticalAlign: '-2px',
                                    marginRight: 4,
                                  }}
                                />
                              )}
                              {builtinName(b)}
                            </div>
                            {b.description && (
                              <div style={{ fontSize: 10, color: '#666' }}>
                                {builtinDescription(b)}
                              </div>
                            )}
                          </div>
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button
                              className="vs-preset-builtin-use"
                              style={{
                                ...btnStyle,
                                fontSize: 10,
                                padding: '2px 5px',
                                opacity: instantiating === b.id ? 0.5 : 1,
                              }}
                              onClick={() => handleInstantiateBuiltin(b.id)}
                              disabled={instantiating === b.id || !target}
                              title={addTitle(b.rootKind, !!target)}
                            >
                              {t('card.use')}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              </div>
            ) : null
          }
        />
        {builtinMenu && (
          <ContextMenu
            x={builtinMenu.x}
            y={builtinMenu.y}
            items={cardMenu(builtinMenu.key)}
            onClose={() => setBuiltinMenu(null)}
          />
        )}
      </div>

      {/* Save-as-preset modal */}
      {showSaveForm && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10000,
          }}
          onClick={() => !saving && setShowSaveForm(false)}
        >
          <div
            style={{
              width: 340,
              background: '#1e1e1e',
              border: '1px solid #3a3a3a',
              borderRadius: 8,
              padding: 16,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              boxShadow: '0 8px 30px rgba(0,0,0,0.6)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ fontSize: 14, fontWeight: 600, color: '#ddd' }}>
              {t('saveForm.title')}
            </div>
            <input
              autoFocus
              placeholder={t('saveForm.namePlaceholder')}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && name.trim() && !saving) handleSave();
                if (e.key === 'Escape') setShowSaveForm(false);
              }}
              style={modalInput}
            />
            <input
              placeholder={t('saveForm.descriptionPlaceholder')}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              style={modalInput}
            />
            <label
              style={{
                fontSize: 11,
                color: '#888',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <input
                type="checkbox"
                checked={embedAssets}
                onChange={(e) => setEmbedAssets(e.target.checked)}
              />
              {t('saveForm.embedAssets')}
            </label>
            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                gap: 6,
                marginTop: 4,
              }}
            >
              <button
                className="vs-preset-save-form-cancel"
                style={btnStyle}
                onClick={() => setShowSaveForm(false)}
              >
                {t('saveForm.cancel')}
              </button>
              <button
                className="vs-preset-save-form-confirm"
                style={{
                  ...btnStyle,
                  background: '#2563eb',
                  border: '1px solid #2563eb',
                  color: '#fff',
                  opacity: saving || !name.trim() ? 0.5 : 1,
                }}
                onClick={handleSave}
                disabled={saving || !name.trim()}
              >
                {saving ? t('saveForm.saving') : t('saveForm.save')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

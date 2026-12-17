import { useState, useRef, useEffect, useMemo } from 'react';
import { elementRoots } from '../../store/listSelection';
import { Puzzle, Palette } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useEditorStore, type PresetSummary } from '../../store/editorStore';
import { HelpButton } from '../../help/HelpButton';
import {
  getPresets,
  createPreset,
  deletePreset,
  getPreset,
  getBuiltinPresets,
  getBuiltinPreset,
  serializePreset,
  instantiatePreset,
  type BuiltinPresetSummary,
} from '../../api/client';
import { composeLayersNow } from '../../mesh/compose';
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
import { useChoose } from '../DialogProvider';
import { randomUUID } from '@vspark/shared/sync';

/** A card in the list: a theme's preset or a project preset. */
type PresetItem =
  | { kind: 'theme'; themeId: string; key: string; preset: ThemePreset }
  | { kind: 'project'; preset: PresetSummary };

export function PresetLibrary() {
  const { t } = useTranslation('presets');
  const projectId = useEditorStore((s) => s.projectId);
  const activeSceneId = useEditorStore((s) => s.activeSceneId);
  const activeComposeSceneId = useEditorStore((s) => s.activeComposeSceneId);
  const selectedNodeId = useEditorStore((s) => s.selectedNodeId);
  const selectedComposeLayerId = useEditorStore(
    (s) => s.selectedComposeLayerId
  );
  const presets = useEditorStore((s) => s.presets);
  const setPresets = useEditorStore((s) => s.setPresets);
  const addPreset = useEditorStore((s) => s.addPreset);
  const removePreset = useEditorStore((s) => s.removePreset);
  const [saving, setSaving] = useState(false);
  const [instantiating, setInstantiating] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [embedAssets, setEmbedAssets] = useState(false);
  const [showSaveForm, setShowSaveForm] = useState(false);
  const [builtins, setBuiltins] = useState<BuiltinPresetSummary[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const themes = useThemes();
  const looks = useLooks();
  const lookEditing = useEditorStore((s) => s.lookEditing);
  // The theme open in the look editor: its section shows even when empty,
  // as a drop target (theme assets plan).
  const editedThemeId =
    lookEditing?.kind === 'theme'
      ? lookEditing.id
      : lookEditing?.kind === 'look'
        ? (looks.find((l) => l.id === lookEditing.id)?.themeId ?? null)
        : null;
  const choose = useChoose();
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

  const handleInstantiateBuiltin = async (id: string) => {
    setInstantiating(id);
    try {
      const data = await getBuiltinPreset(id);
      await instantiatePayload(data.payload);
    } catch (e) {
      console.error('Failed to instantiate builtin preset:', e);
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

  /** Move (or copy) a preset to a theme or (null) the project. */
  const place = (from: PresetSource, to: string | null, copy: boolean) => {
    placePreset(from, to, copy)
      .then(loadPresets)
      .catch((e: unknown) => console.error('Failed to move preset:', e));
  };

  /** Instantiate a preset payload, routing it to the 3D scene or the compose
   *  scene depending on the preset's rootKind, then reload affected state. */
  const instantiatePayload = async (
    rawPayload: unknown
  ): Promise<{ missingAssets: string[] } | null> => {
    if (!projectId) return null;
    const payload = rawPayload as { format?: string; rootKind?: string };
    if (
      payload.format !== 'vspark.preset.v1' &&
      payload.format !== 'vspark.preset.v2'
    )
      return null;
    const isCompose = payload.rootKind === 'compose_layer';
    if (isCompose) {
      if (!activeComposeSceneId) return null;
      // Only nest under the selected layer if it actually lives in the active
      // compose scene; otherwise the new layer would get a parent from another
      // scene and never render (orphaned in the tree). Fall back to a root layer.
      const selected = selectedComposeLayerId
        ? composeLayersNow().find((l) => l.id === selectedComposeLayerId)
        : null;
      const parentId =
        selected && selected.rootComposeSceneId === activeComposeSceneId
          ? selectedComposeLayerId
          : null;
      const result = await instantiatePreset(
        payload,
        projectId,
        // No 3D scene root for compose presets.
        '',
        activeComposeSceneId,
        parentId
      );
      // The instantiated layers and their clips arrive through the mesh.
      return result;
    }
    if (!activeSceneId) return null;
    const result = await instantiatePreset(
      payload,
      projectId,
      activeSceneId,
      null,
      selectedNodeId
    );
    // The instantiated nodes arrive through the mesh.
    return result;
  };

  const handleSave = async () => {
    if (!projectId || !name.trim()) return;
    // Several selected elements of one kind make one preset (multi-select
    // step 5): each is a top-level entry.
    const roots = elementRoots(useEditorStore.getState());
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
      console.error('Failed to save preset:', e);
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
      if (result && result.missingAssets.length > 0) {
        console.warn('Missing assets:', result.missingAssets);
      }
    } catch (e) {
      console.error('Failed to instantiate preset:', e);
    } finally {
      setInstantiating(null);
    }
  };

  /** Copy a project preset into a theme (it travels with the theme's file,
   *  and goes with the theme). */
  const handleAddToTheme = async (presetId: string) => {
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
      const data = await getPreset(presetId);
      setThemeField(themeId, `presets.${randomUUID()}`, {
        name: data.name,
        ...(data.description ? { description: data.description } : {}),
        rootKind: data.rootKind,
        payload: data.payload,
      });
    } catch (e) {
      console.error('Failed to add preset to theme:', e);
    }
  };

  const handleDelete = async (presetId: string) => {
    try {
      await deletePreset(presetId);
      removePreset(presetId);
    } catch (e) {
      console.error('Failed to delete preset:', e);
    }
  };

  const handleExport = async (presetId: string) => {
    try {
      const presetData = await getPreset(presetId);
      const blob = new Blob([JSON.stringify(presetData.payload, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${presetData.name.replace(/[^a-zA-Z0-9._-]/g, '_')}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error('Failed to export preset:', e);
    }
  };

  const handleImport = async (file: File) => {
    if (!projectId) return;
    try {
      const text = await file.text();
      const payload = JSON.parse(text);
      const result = await instantiatePayload(payload);
      if (!result) {
        console.error('Invalid or non-instantiable preset');
        return;
      }
      if (result.missingAssets.length > 0) {
        console.warn('Missing assets:', result.missingAssets);
      }
    } catch (e) {
      console.error('Failed to import preset:', e);
    }
  };

  const handleCopy = async () => {
    const roots = elementRoots(useEditorStore.getState());
    if (!roots) return;
    try {
      const payload = await serializePreset(
        roots.rootKind,
        roots.ids.length > 1 ? roots.ids : roots.ids[0]!,
        false
      );
      await navigator.clipboard.writeText(JSON.stringify(payload));
    } catch (e) {
      console.error('Failed to copy:', e);
    }
  };

  const handlePaste = async () => {
    if (!projectId) return;
    try {
      const text = await navigator.clipboard.readText();
      const payload = JSON.parse(text);
      await instantiatePayload(payload);
    } catch {
      /* not a preset on clipboard, ignore */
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
            style={btnStyle}
            onClick={handleCopy}
            disabled={!canSave}
            title={t('actions.copyTitle')}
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
      <div style={{ flex: 1, overflowY: 'auto', padding: 8 }}>
        <ThemeSections<PresetItem>
          sections={sectionsOf(
            presetItems,
            (it) => (it.kind === 'theme' ? it.themeId : undefined),
            themes,
            editedThemeId
          )}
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
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'copyMove';
                    e.dataTransfer.setData(
                      DND_PRESET,
                      JSON.stringify({ kind: 'theme', themeId: th.id, key })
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
                      title={t('card.useTitle')}
                      onClick={async () => {
                        setInstantiating(`${th.id}/${key}`);
                        try {
                          await instantiatePayload(p.payload);
                        } catch (e) {
                          console.error('Failed to use theme preset:', e);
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
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'copyMove';
                  e.dataTransfer.setData(
                    DND_PRESET,
                    JSON.stringify({ kind: 'project', id: p.id })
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
                        title={
                          p.rootKind === 'compose_layer'
                            ? t('card.useCompose')
                            : t('card.use3d')
                        }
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
                    onClick={() => handleAddToTheme(p.id)}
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
                    onClick={() => handleDelete(p.id)}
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
            let from: PresetSource;
            try {
              from = JSON.parse(data.getData(DND_PRESET)) as PresetSource;
            } catch {
              return;
            }
            place(from, to, copy);
          }}
          onPlace={(it, to, copy) =>
            place(
              it.kind === 'theme'
                ? { kind: 'theme', themeId: it.themeId, key: it.key }
                : { kind: 'project', id: it.preset.id },
              to,
              copy
            )
          }
          itemKey={(it) =>
            it.kind === 'theme' ? `${it.themeId}/${it.key}` : it.preset.id
          }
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
                              {b.name}
                            </div>
                            {b.description && (
                              <div style={{ fontSize: 10, color: '#666' }}>
                                {b.description}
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
                              title={t('card.useTitle')}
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

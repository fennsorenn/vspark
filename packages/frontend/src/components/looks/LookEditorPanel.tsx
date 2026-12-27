/**
 * The look editor on the right (user decision 2026-12-16: list in the bottom
 * dock, edit on the right): a theme — its name, variables (the palette its
 * looks can follow) and per-kind defaults — or a look — its name, theme,
 * values, variables and code, with a live preview. Built-in looks are shown
 * read-only, with Duplicate.
 */
import { useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Trash2, X } from 'lucide-react';
import {
  compatible,
  findFrameLook,
  COLOUR_SET_KIND,
  findLook,
  orderedVars,
  discoverVars,
  lookDecls,
  resolveLookVars,
  resolveThemeVars,
  type Look,
  type ResolvedVar,
  type Theme,
  type VarDecl,
  type VarType,
  type VarValue,
  type VarDecls,
} from '@vspark/shared/looks';
import { useEditorStore } from '../../store/editorStore';
import { HelpButton } from '../../help/HelpButton';
import { useChoose, useConfirm } from '../DialogProvider';
import { exportTheme } from '../../mesh/themeFiles';
import {
  assetUses,
  releaseThemeContents,
  themeContents,
  type ThemeContents,
} from '../../mesh/themeAssets';
import { useAssets } from '../../mesh/assets';
import { DraftText } from '../editor/actions/draftInputs';
import {
  previewLookField,
  previewThemeField,
  setLookField,
  setThemeField,
  useLooks,
  useThemes,
  ensureOwnTheme,
} from '../../mesh/looks';
import {
  duplicateLook,
  elementsUsingLooks,
  removeLooksWithUses,
  type LookUse,
  type RemoveChoice,
} from '../../mesh/lookActions';
import { LookVarsEditor, useVarLabel } from './LookVarsEditor';
import { LookView } from './LookView';
import {
  useChooserTitle,
  useKindLabel,
  useLookItems,
  useLookName,
} from './LookPicker';
import { LookChooser } from './LookChooser';
import { ThemeDefaults } from './ThemeDefaults';
import { ColourSetEditor } from './ColourSetEditor';
import { SET_INHERITED, useColourSetItems } from './ColourSetSection';
import { useComposeLayers } from '../../mesh/compose';
import { useFold } from '../../lib/folds';

const VAR_TYPES: VarType[] = [
  'color',
  'length',
  'number',
  'font',
  'text',
  'enum',
  'toggle',
  'image',
];
const KEY_RE = /^[a-zA-Z][\w-]*$/;

const shell: CSSProperties = {
  width: 280,
  flexShrink: 0,
  background: '#141414',
  borderLeft: '1px solid #2a2a2a',
  overflowY: 'auto',
  fontFamily: 'system-ui, sans-serif',
  color: '#e0e0e0',
  fontSize: 12,
};
const section: CSSProperties = {
  fontSize: 11,
  fontWeight: 700,
  color: '#9aa',
  textTransform: 'uppercase',
  letterSpacing: '.05em',
  margin: '14px 0 6px',
};
const row: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  marginBottom: 6,
};
const lbl: CSSProperties = { width: 86, flexShrink: 0, color: '#aaa' };
const btn: CSSProperties = {
  background: '#2a2a2a',
  border: '1px solid #3a3a3a',
  color: '#ccc',
  borderRadius: 4,
  padding: '3px 10px',
  fontSize: 12,
  cursor: 'pointer',
};
const area: CSSProperties = {
  width: '100%',
  minHeight: 90,
  fontFamily: 'monospace',
  fontSize: 11,
  background: '#1a1a1a',
  color: '#ddd',
  border: '1px solid #333',
  borderRadius: 4,
  padding: 6,
  boxSizing: 'border-box',
  resize: 'vertical',
};

function Code({
  className,
  value,
  onCommit,
  readOnly,
}: {
  className: string;
  value: string;
  onCommit?: (v: string) => void;
  readOnly?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <textarea
      className={`vs-look-editor-code ${className}`}
      value={draft ?? value}
      readOnly={readOnly}
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null && draft !== value) onCommit?.(draft);
        setDraft(null);
      }}
      style={area}
    />
  );
}

/** A message with only an OK button (a `choose` without choices). */
export function useNotice() {
  const { t } = useTranslation('looks');
  const choose = useChoose();
  return async (opts: { title: string; message: string }): Promise<void> => {
    await choose({ ...opts, choices: [], cancelLabel: t('files.ok') });
  };
}

/** The removal dialog: keep as custom, switch to the next default, cancel. */
export function useRemoveChooser() {
  const { t } = useTranslation('looks');
  const choose = useChoose();
  return async (uses: LookUse[]): Promise<RemoveChoice | null> =>
    (await choose({
      title: t('remove.title'),
      message: t('remove.message', {
        count: uses.length,
        names: uses
          .slice(0, 5)
          .map((u) => u.layerName)
          .join(', '),
      }),
      choices: [
        { value: 'keep', label: t('remove.keep') },
        { value: 'switch', label: t('remove.switch') },
      ],
      cancelLabel: t('remove.cancel'),
    })) as RemoveChoice | null;
}

/** Deleting a theme that owns files or presets: keep them in the project or
 *  delete them with it. '' : the theme owns nothing (no question); null:
 *  cancelled. Files still in use are named. */
export function useReleaseChooser() {
  const { t } = useTranslation('looks');
  const choose = useChoose();
  return async (
    theme: Theme,
    contents: ThemeContents
  ): Promise<'keep' | 'delete' | '' | null> => {
    if (contents.assets.length === 0 && contents.presets.length === 0)
      return '';
    const used = contents.assets.flatMap((a) =>
      assetUses(a, theme.id).map((u) => `${a.name} → ${u.name}`)
    );
    const message =
      t('release.message', {
        name: theme.name,
        files: contents.assets.length,
        presets: contents.presets.length,
      }) +
      (used.length
        ? '\n\n' +
          t('release.used', { count: used.length }) +
          '\n' +
          used.slice(0, 8).join('\n') +
          (used.length > 8 ? '\n…' : '')
        : '');
    return (await choose({
      title: t('release.title'),
      message,
      choices: [
        { value: 'keep', label: t('release.keep') },
        { value: 'delete', label: t('release.delete'), danger: true },
      ],
      cancelLabel: t('remove.cancel'),
    })) as 'keep' | 'delete' | null;
  };
}

/** Add a variable: key and type. */
function AddVar({
  onAdd,
  existing,
}: {
  onAdd: (key: string, type: VarType) => void;
  existing: Record<string, unknown>;
}) {
  const { t } = useTranslation('looks');
  const [key, setKey] = useState('');
  const [type, setType] = useState<VarType>('color');
  const valid = KEY_RE.test(key) && existing[key] == null;
  return (
    <div style={{ ...row, marginTop: 6 }}>
      <input
        className="vs-look-var-new-key"
        value={key}
        placeholder={t('editor.newVarKey')}
        onChange={(e) => setKey(e.target.value.trim())}
        style={{ flex: 1, minWidth: 0 }}
      />
      <select
        className="vs-look-var-new-type"
        value={type}
        onChange={(e) => setType(e.target.value as VarType)}
      >
        {VAR_TYPES.map((ty) => (
          <option key={ty} value={ty}>
            {t(`type.${ty}`)}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="vs-look-var-add"
        disabled={!valid}
        title={valid ? undefined : t('editor.keyRule')}
        onClick={() => {
          onAdd(key, type);
          setKey('');
        }}
        style={btn}
      >
        {t('editor.addVar')}
      </button>
    </div>
  );
}

/** Order that puts a new variable after every existing one. */
const nextOrder = (vars: VarDecls): number =>
  orderedVars(vars).reduce((m, [, d]) => Math.max(m, (d.order ?? 0) + 1), 0);

const newDecl = (type: VarType, order: number): VarDecl => ({
  type,
  order,
  default:
    type === 'color'
      ? '#ffffff'
      : type === 'length'
        ? '0px'
        : type === 'number'
          ? 0
          : type === 'toggle'
            ? false
            : type === 'image'
              ? null
              : '',
  ...(type === 'color' ? { alpha: true } : {}),
  ...(type === 'enum' ? { options: [] } : {}),
});

function Header({
  title,
  onClose,
  help,
}: {
  title: string;
  onClose: () => void;
  help: ReactNode;
}) {
  const { t } = useTranslation('looks');
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <span style={{ flex: 1, fontSize: 13, fontWeight: 600 }}>{title}</span>
      {help}
      <button
        type="button"
        className="vs-look-editor-close"
        title={t('editor.close')}
        aria-label={t('editor.close')}
        onClick={onClose}
        style={{ ...btn, padding: 2, border: 'none', background: 'none' }}
      >
        <X size={14} />
      </button>
    </div>
  );
}

// ── Theme ───────────────────────────────────────────────────────────────────

function ThemeEditor({ theme }: { theme: Theme }) {
  const { t } = useTranslation('looks');
  const looks = useLooks();
  const themes = useThemes();
  const editLook = useEditorStore((s) => s.editLook);
  const removeChooser = useRemoveChooser();
  const chooseRelease = useReleaseChooser();
  const assets = useAssets();
  const label = useVarLabel();
  const alert = useNotice();
  const confirm = useConfirm();
  const [exporting, setExporting] = useState(false);
  const resolved: ResolvedVar[] = resolveThemeVars(theme);
  return (
    <>
      <Header
        title={t('editor.theme')}
        onClose={() => editLook(null)}
        help={<HelpButton topic="looks" anchor="themes" tip={t('dock.help')} />}
      />
      <div style={{ ...row, marginTop: 10 }}>
        <span style={lbl}>{t('editor.name')}</span>
        <DraftText
          className="vs-theme-name"
          value={theme.name}
          onCommit={(v) => setThemeField(theme.id, 'name', v)}
        />
      </div>
      {theme.sourceId && (
        <div style={{ color: '#777', marginBottom: 6 }}>
          {t('editor.imported', { version: theme.version || '—' })}
        </div>
      )}
      <div style={row}>
        <span style={lbl} title={t('editor.versionTip')}>
          {t('editor.version')}
        </span>
        <DraftText
          className="vs-theme-version"
          value={theme.version || ''}
          placeholder="1"
          onCommit={(v) => setThemeField(theme.id, 'version', v.trim())}
        />
        <button
          type="button"
          className="vs-theme-export"
          title={t('editor.exportTip')}
          disabled={exporting}
          onClick={async () => {
            setExporting(true);
            try {
              const r = await exportTheme(theme.id, (bytes) =>
                confirm({
                  title: t('files.largeTitle'),
                  message: t('files.largeMessage', {
                    size: (bytes / (1024 * 1024)).toFixed(0),
                  }),
                  confirmLabel: t('files.largeSave'),
                })
              );
              if (!r.ok && r.error !== 'cancelled')
                await alert({
                  title: t('files.exportFailed'),
                  message: t(`files.error.${r.error}`, {
                    defaultValue: r.message ?? r.error,
                  }),
                });
            } finally {
              setExporting(false);
            }
          }}
          style={{ ...btn, display: 'flex', alignItems: 'center', gap: 4 }}
        >
          <Download size={12} /> {t('editor.export')}
        </button>
        <HelpButton topic="looks" anchor="files" tip={t('files.help')} />
      </div>

      <div style={section}>{t('editor.themeVars')}</div>
      <div style={{ color: '#777', marginBottom: 6 }}>
        {t('editor.themeVarsHint')} {t('editor.slotsHint')}
        <HelpButton topic="looks" anchor="colour-slots" tip={t('dock.help')} />
      </div>
      <LookVarsEditor
        resolved={resolved}
        level="theme"
        onSet={(k, v) =>
          // A colour slot the theme does not set yet gets its declaration.
          theme.vars[k]
            ? setThemeField(theme.id, `vars.${k}.default`, v)
            : setThemeField(theme.id, `vars.${k}`, {
                ...newDecl('color', nextOrder(theme.vars)),
                default: v,
              })
        }
        onReset={(k) => setThemeField(theme.id, `vars.${k}`, null)}
        onPreview={(k, v) =>
          theme.vars[k] && previewThemeField(theme.id, `vars.${k}.default`, v)
        }
        extra={(r) =>
          r.source !== 'theme' ? null : (
            <button
              type="button"
              className="vs-theme-var-remove"
              title={t('editor.removeVar', { name: label(r) })}
              aria-label={t('editor.removeVar', { name: label(r) })}
              onClick={() => setThemeField(theme.id, `vars.${r.key}`, null)}
              style={{ ...btn, padding: 2, border: 'none', background: 'none' }}
            >
              <Trash2 size={12} />
            </button>
          )
        }
      />
      <AddVar
        existing={theme.vars}
        onAdd={(key, type) =>
          setThemeField(
            theme.id,
            `vars.${key}`,
            newDecl(type, nextOrder(theme.vars))
          )
        }
      />

      <div style={section}>{t('editor.defaults')}</div>
      <div style={{ color: '#777', marginBottom: 6 }}>
        {t('editor.defaultsHint')}
      </div>
      <ThemeDefaults theme={theme} looks={looks} themes={themes} />

      <div style={{ ...row, marginTop: 16 }}>
        <button
          type="button"
          className="vs-theme-delete"
          onClick={async () => {
            // What the theme owns: kept in the project or deleted with it
            // (user decision 2026-12-17: asked each time).
            const contents = themeContents(theme, assets);
            const release = await chooseRelease(theme, contents);
            if (release === null) return;
            // Nothing else asked (no files, presets or elements in use):
            // confirm like the dock's delete does.
            const own = looks.filter((l) => l.themeId === theme.id);
            if (
              release === '' &&
              elementsUsingLooks(new Set(own.map((l) => l.id))).length === 0 &&
              !(await confirm({
                title: t('editor.deleteThemeConfirm.title'),
                message: t('editor.deleteThemeConfirm.message', {
                  name: theme.name,
                  count: own.length,
                }),
                confirmLabel: t('editor.deleteTheme'),
                danger: true,
              }))
            )
              return;
            if (
              !(await removeLooksWithUses({ themeId: theme.id }, removeChooser))
            )
              return;
            editLook(null);
            if (release)
              await releaseThemeContents(contents, release).catch(
                (e: unknown) =>
                  console.error('Failed to release theme contents:', e)
              );
          }}
          style={{ ...btn, color: '#f99' }}
        >
          {t('editor.deleteTheme')}
        </button>
      </div>
    </>
  );
}

// ── Look ────────────────────────────────────────────────────────────────────

/** The image an image look's preview shows: a two-colour star, so a mask
 *  look visibly recolours it. */
const SAMPLE_IMAGE = `data:image/svg+xml,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M12 2l3 6.5 7 .8-5.2 4.8 1.4 7L12 17.6 5.8 21.1l1.4-7L2 9.3l7-.8z' fill='#f5b342'/><circle cx='12' cy='12' r='3' fill='#e0533d'/></svg>"
)}`;

function Preview({ look }: { look: Look }) {
  const { t } = useTranslation('looks');
  return (
    <div
      style={{
        height: 120,
        borderRadius: 4,
        background:
          'repeating-conic-gradient(#2a2a2a 0 25%, #222 0 50%) 0 0 / 16px 16px',
        padding: 8,
        boxSizing: 'border-box',
      }}
    >
      {look.kind === 'image' ? (
        // An image look gets its image as `--image`: a sample shape.
        <LookView
          lookRef={{ id: look.id }}
          name={t('editor.previewName')}
          style={
            {
              '--image': `url("${SAMPLE_IMAGE}")`,
              '--image-size': 'contain',
            } as CSSProperties
          }
        >
          <img
            src={SAMPLE_IMAGE}
            alt=""
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'contain',
              display: 'block',
            }}
          />
        </LookView>
      ) : (
        <LookView lookRef={{ id: look.id }} name={t('editor.previewName')}>
          <div
            style={{
              width: '100%',
              height: '100%',
              background: 'linear-gradient(135deg, #3a6ea5, #8e44ad)',
            }}
          />
        </LookView>
      )}
    </div>
  );
}

function LookDeclarations({
  look,
  theme,
}: {
  look: Look;
  theme: Theme | undefined;
}) {
  const { t } = useTranslation('looks');
  const label = useVarLabel();
  const vars = orderedVars(look.vars);
  // Used in the code but not declared (themes plan phase 5).
  const found = Object.entries(discoverVars(look)).filter(
    ([k]) => look.vars?.[k] === undefined
  );
  return (
    <>
      {vars.map(([key, decl]) => (
        <div key={key} style={row}>
          <span style={{ ...lbl, width: 70 }} title={key}>
            {label({ key, decl })}
          </span>
          <select
            className="vs-look-var-type"
            value={decl.type}
            onChange={(e) =>
              setLookField(look.id, `vars.${key}.type`, e.target.value)
            }
            style={{ width: 70 }}
          >
            {VAR_TYPES.map((ty) => (
              <option key={ty} value={ty}>
                {t(`type.${ty}`)}
              </option>
            ))}
          </select>
          <select
            className="vs-look-var-ref"
            value={decl.ref ?? ''}
            title={t('editor.refTip')}
            onChange={(e) =>
              setLookField(look.id, `vars.${key}.ref`, e.target.value || null)
            }
            style={{ flex: 1, minWidth: 0 }}
          >
            <option value="">{t('editor.noRef')}</option>
            {theme
              ? orderedVars(theme.vars)
                  .filter(([, d]) => compatible(d.type, decl.type))
                  .map(([k]) => (
                    <option key={k} value={k}>
                      {t('editor.followsTheme', { key: k })}
                    </option>
                  ))
              : decl.ref && (
                  <option value={decl.ref}>
                    {t('editor.followsTheme', { key: decl.ref })}
                  </option>
                )}
          </select>
          <button
            type="button"
            className="vs-look-var-remove"
            title={t('editor.removeVar', { name: label({ key, decl }) })}
            aria-label={t('editor.removeVar', { name: label({ key, decl }) })}
            onClick={() => setLookField(look.id, `vars.${key}`, null)}
            style={{ ...btn, padding: 2, border: 'none', background: 'none' }}
          >
            <Trash2 size={12} />
          </button>
        </div>
      ))}
      <AddVar
        existing={look.vars}
        onAdd={(key, type) =>
          setLookField(
            look.id,
            `vars.${key}`,
            newDecl(type, nextOrder(look.vars))
          )
        }
      />
      {found.length > 0 && (
        <div style={{ color: '#888', fontSize: 11, marginTop: 6 }}>
          {t('editor.foundInCode')}
        </div>
      )}
      {found.map(([key, decl]) => (
        <div key={key} style={row}>
          <span style={{ ...lbl, width: 70 }} title={key}>
            {label({ key, decl })}
          </span>
          <span style={{ flex: 1, color: '#888' }}>
            {t(`type.${decl.type}`)}
          </span>
          <button
            type="button"
            className="vs-look-var-declare"
            title={t('editor.declareTip')}
            onClick={() =>
              setLookField(look.id, `vars.${key}`, {
                ...decl,
                order: nextOrder(look.vars),
              })
            }
            style={{ ...btn, padding: '1px 6px' }}
          >
            {t('editor.declare')}
          </button>
        </div>
      ))}
    </>
  );
}

const NO_PREF = '';
const NO_FRAME = '__none';

/** The frame a (non-frame) look is made for: no preference, none, or a
 *  frame look with values for it (user decision 2026-12-21). An element
 *  whose frame is "From look" wears it. */
function LookFrameEditor({ look }: { look: Look }) {
  const { t } = useTranslation('looks');
  const lookItems = useLookItems();
  const chooserTitle = useChooserTitle();
  const looks = useLooks();
  const themes = useThemes();
  const builtin = !look.themeId;
  const lf = look.frame ?? null;
  const target = lf?.look
    ? findFrameLook(lf.look, looks, look.themeId)
    : undefined;
  const value = !lf
    ? NO_PREF
    : lf.look === null
      ? NO_FRAME
      : (target?.id ?? NO_PREF);
  const resolved = target
    ? resolveLookVars({ ...target, vars: lookDecls(target) }, lf?.vars, themes)
    : [];
  const setVar = (k: string, v: VarValue) =>
    setLookField(look.id, `frame.vars.${k}`, v);
  return (
    <>
      <div style={section}>{t('editor.frame')}</div>
      <div style={row}>
        <span style={lbl}>{t('editor.frameLook')}</span>
        <LookChooser
          className="vs-look-frame"
          title={chooserTitle('frame')}
          disabled={builtin}
          value={value}
          items={[
            {
              key: NO_PREF,
              label: t('editor.frameNoPref'),
              hint: t('editor.frameTip'),
            },
            { key: NO_FRAME, label: t('picker.none') },
            ...lookItems('frame'),
          ]}
          onPick={(v) =>
            setLookField(
              look.id,
              'frame',
              v === NO_PREF
                ? null
                : { look: v === NO_FRAME ? null : v, vars: {} }
            )
          }
        />
      </div>
      {target && !builtin && (
        <LookVarsEditor
          resolved={resolved}
          level="element"
          onSet={setVar}
          onReset={(k) => setVar(k, null)}
          onPreview={(k, v) => previewLookField(look.id, `frame.vars.${k}`, v)}
        />
      )}
    </>
  );
}

/** The colour set a look uses (user decision 2026-12-21): the inherited one
 *  (a group's or scene's, else the theme's default), or one it names. */
function LookColoursEditor({ look }: { look: Look }) {
  const { t } = useTranslation('looks');
  const setItems = useColourSetItems();
  return (
    <>
      <div style={section}>{t('colourSet.lookSection')}</div>
      <div style={row}>
        <span style={lbl}>{t('colourSet.lookSet')}</span>
        <LookChooser
          className="vs-look-colour-set"
          title={t('colourSet.lookSet')}
          value={look.colours || SET_INHERITED}
          items={[
            {
              key: SET_INHERITED,
              label: t('colourSet.inherited'),
              hint: t('colourSet.lookSetTip'),
            },
            ...setItems,
          ]}
          onPick={(k) =>
            setLookField(look.id, 'colours', k === SET_INHERITED ? '' : k)
          }
        />
      </div>
    </>
  );
}

function LookEditor({ look }: { look: Look }) {
  const { t } = useTranslation('looks');
  const themes = useThemes();
  const layers = useComposeLayers();
  const editLook = useEditorStore((s) => s.editLook);
  const lookName = useLookName();
  const kindLabel = useKindLabel();
  const removeChooser = useRemoveChooser();
  const [showDecls, setShowDecls] = useFold('lookEditor.variables', false);
  const confirm = useConfirm();
  const builtin = !look.themeId;
  const theme = themes.find((th) => th.id === look.themeId);
  // Its declarations over the variables its code uses (phase 5).
  const decls = lookDecls(look);
  const resolved = resolveLookVars({ ...look, vars: decls }, undefined, themes);
  // A variable only found in the code is declared by its first value.
  const declared = (k: string) => !!look.vars?.[k];
  const setValue = (k: string, v: VarValue) =>
    declared(k)
      ? setLookField(look.id, `vars.${k}.value`, v)
      : setLookField(look.id, `vars.${k}`, { ...decls[k], value: v });
  // Re-read on every layer change: "used by" follows edits elsewhere.
  void layers;
  const uses = elementsUsingLooks(new Set([look.id])).length;

  const duplicate = async () => {
    const target = theme ?? (await ensureOwnTheme(t('dock.ownThemeName')));
    const copy = await duplicateLook(
      look,
      target.id,
      t('editor.copyName', { name: lookName(look) })
    );
    editLook({ kind: 'look', id: copy.id });
  };

  return (
    <>
      <Header
        title={builtin ? t('editor.builtinLook') : t('editor.look')}
        onClose={() => editLook(null)}
        help={
          <HelpButton topic="looks" anchor="editing" tip={t('dock.help')} />
        }
      />
      <div style={{ ...row, marginTop: 10 }}>
        <span style={lbl}>{t('editor.name')}</span>
        {builtin ? (
          <span>{lookName(look)}</span>
        ) : (
          <DraftText
            className="vs-look-name"
            value={look.name}
            onCommit={(v) => setLookField(look.id, 'name', v)}
          />
        )}
      </div>
      <div style={row}>
        <span style={lbl}>{t('editor.kind')}</span>
        <span>{kindLabel(look.kind)}</span>
      </div>
      {!builtin && (
        <div style={row}>
          <span style={lbl}>{t('editor.inTheme')}</span>
          <select
            className="vs-look-theme"
            value={look.themeId ?? ''}
            onChange={(e) => setLookField(look.id, 'themeId', e.target.value)}
            style={{ flex: 1, minWidth: 0 }}
          >
            {themes.map((th) => (
              <option key={th.id} value={th.id}>
                {th.name}
              </option>
            ))}
          </select>
        </div>
      )}
      <div style={{ color: '#777', marginBottom: 6 }}>
        {t('editor.usedBy', { count: uses })}
      </div>

      {look.kind === COLOUR_SET_KIND ? (
        builtin ? null : (
          <ColourSetEditor look={look} />
        )
      ) : (
        <>
          {/* A widget look draws its widget's data: seen on the widget. */}
          {look.kind === 'frame' && <Preview look={look} />}

          <div style={section}>{t('editor.values')}</div>
          {builtin ? (
            <div style={{ color: '#777' }}>{t('editor.builtinHint')}</div>
          ) : (
            <LookVarsEditor
              resolved={resolved}
              level="look"
              onSet={setValue}
              onReset={(k) => {
                if (declared(k)) setLookField(look.id, `vars.${k}.value`, null);
              }}
              onPreview={(k, v) => {
                if (declared(k))
                  previewLookField(look.id, `vars.${k}.value`, v);
              }}
            />
          )}

          {look.kind !== 'frame' && <LookFrameEditor look={look} />}
          {!builtin && <LookColoursEditor look={look} />}

          {!builtin && (
            <>
              <button
                type="button"
                className="vs-look-decls-toggle"
                onClick={() => setShowDecls((s) => !s)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#8ab',
                  padding: 0,
                  margin: '8px 0',
                  fontSize: 11,
                  cursor: 'pointer',
                }}
              >
                {showDecls ? t('editor.hideVars') : t('editor.editVars')}
              </button>
              {showDecls && <LookDeclarations look={look} theme={theme} />}
            </>
          )}

          <div style={section}>{t('cssLabel')}</div>
          <Code
            className="vs-look-editor-css"
            value={look.css}
            readOnly={builtin}
            onCommit={(v) => setLookField(look.id, 'css', v)}
          />
          <div style={section}>{t('templateLabel')}</div>
          <Code
            className="vs-look-editor-template"
            value={look.template}
            readOnly={builtin}
            onCommit={(v) => setLookField(look.id, 'template', v)}
          />
          <div style={{ color: '#888', marginTop: 4 }}>{t('codeHint')}</div>
        </>
      )}

      <div style={{ ...row, marginTop: 16, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="vs-look-duplicate"
          onClick={duplicate}
          style={btn}
        >
          {builtin ? t('editor.duplicateBuiltin') : t('editor.duplicate')}
        </button>
        {!builtin && (
          <button
            type="button"
            className="vs-look-delete"
            onClick={async () => {
              // Without elements using it nothing else asks: confirm like
              // the dock's delete does.
              if (
                uses === 0 &&
                !(await confirm({
                  title: t('selection.confirmTitle'),
                  message: t('selection.confirmOne', { name: lookName(look) }),
                  confirmLabel: t('selection.confirmLabel'),
                  danger: true,
                }))
              )
                return;
              if (await removeLooksWithUses({ lookId: look.id }, removeChooser))
                editLook(null);
            }}
            style={{ ...btn, color: '#f99' }}
          >
            {t('editor.deleteLook')}
          </button>
        )}
      </div>
    </>
  );
}

/** The panel: whatever `lookEditing` names (or nothing, when it is gone). */
export function LookEditorPanel() {
  const { t } = useTranslation('looks');
  const editing = useEditorStore((s) => s.lookEditing);
  const editLook = useEditorStore((s) => s.editLook);
  const themes = useThemes();
  const looks = useLooks();
  let body: ReactNode = null;
  if (editing?.kind === 'theme') {
    const theme = themes.find((th) => th.id === editing.id);
    if (theme) body = <ThemeEditor theme={theme} />;
  } else if (editing?.kind === 'look') {
    const look = findLook(editing.id, looks);
    if (look) body = <LookEditor look={look} />;
  }
  return (
    <div className="vs-look-editor" style={shell}>
      <div style={{ padding: '14px 16px' }}>
        {body ?? (
          <Header
            title={t('editor.gone')}
            onClose={() => editLook(null)}
            help={null}
          />
        )}
      </div>
    </div>
  );
}

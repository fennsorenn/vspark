/**
 * The look editor on the right (user decision 2026-12-16: list in the bottom
 * dock, edit on the right): a theme — its name, variables (the palette its
 * looks can follow) and per-kind defaults — or a look — its name, theme,
 * values, variables and code, with a live preview. Built-in looks are shown
 * read-only, with Duplicate.
 *
 * A trail header leads back: the element it was opened from ("Edit look"),
 * then each theme, look or colour set opened with "Edit ›" (ux-layout plan,
 * LOOKS-2/3). Escape closes it while focus is inside it (as built: like the
 * long-lived windows of plan decision 64 (a), so the compose view keeps its
 * keys while you work there). The sections fold (LOOKS-4/5).
 */
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Download, Trash2, X } from 'lucide-react';
import {
  compatible,
  findFrameLook,
  COLOUR_SET_KIND,
  COLOURS_DEFAULT,
  COLOR_SLOTS,
  colourSets,
  themeColourSetId,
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
  themeIdOf,
} from '@vspark/shared/looks';
import { useSelectionStore } from '../../store/selectionStore';
import {
  useLookEditStore,
  currentLookEntry,
  type LookEntry,
  type LookOrigin,
} from '../../store/lookEditStore';
import { HelpButton } from '../../help/HelpButton';
import { useHelpStore } from '../../help/helpStore';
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
  moveLook,
} from '../../mesh/looks';
import {
  colourSetUses,
  duplicateLook,
  elementsUsingLooks,
  type ColourSetUses,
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
import { ThemeColours, ThemeDefaults } from './ThemeDefaults';
import { ColourSetEditor } from './ColourSetEditor';
import {
  SET_INHERITED,
  useColourSetItems,
  useInheritedItem,
  useNewColourSetAction,
} from './ColourSetSection';
import { inheritedColourSetId, useSetThumbnailColours } from './colourSets';
import { EditLink } from './EditLink';
import { useComposeAll, useComposeLayers } from '../../mesh/compose';
import { useSceneNodes } from '../../mesh/nodes';
import { isTypingTarget } from '../../lib/keys';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { FoldSection } from '../FoldHeader';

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
/** A FoldSection header spanning the panel's padding. */
const foldStyle: CSSProperties = { margin: '10px -16px 4px' };
/** A FoldSection `group` inside a section. */
const groupStyle: CSSProperties = { marginTop: 4 };
/** A small label above a field inside a section (CSS, Template). */
const subLabel: CSSProperties = {
  fontSize: 11,
  color: '#999',
  margin: '4px 0',
};
/** How many standard colours the theme editor shows before "N more". */
const SLOTS_SHOWN = 9;
const SLOT_INDEX = new Map(COLOR_SLOTS.map((sl, i) => [sl.key, i]));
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
      onKeyDown={(e) => {
        if (e.key === 'Escape' && draft !== null && draft !== value) {
          // Handled here: the editor around the field stays open.
          e.preventDefault();
          setDraft(null);
        }
      }}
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

/** The name of the element the editor was opened from, if it still
 *  exists. */
function useOriginName(origin: LookOrigin | null): string | null {
  const layers = useComposeAll();
  const nodes = useSceneNodes();
  if (!origin) return null;
  if (origin.kind === 'compose_layer')
    return layers.find((l) => l.id === origin.id)?.name ?? null;
  return nodes.find((n) => n.id === origin.id)?.name ?? null;
}

/** The blue strip on top: ← one step back, the trail (the element, then
 *  each theme, look or colour set opened; the current one plain), an Esc
 *  hint and ×. */
function TrailHeader() {
  const { t } = useTranslation('looks');
  const editing = useLookEditStore((s) => s.lookEditing);
  const editLook = useLookEditStore((s) => s.editLook);
  const back = useLookEditStore((s) => s.lookEditBack);
  const goTo = useLookEditStore((s) => s.lookEditTo);
  const themes = useThemes();
  const looks = useLooks();
  const lookName = useLookName();
  const origin = editing?.origin ?? null;
  const originName = useOriginName(origin);
  const trail = editing?.trail ?? [];
  const nameOf = (e: LookEntry): string => {
    if (e.kind === 'theme')
      return (
        themes.find((th) => th.id === e.id)?.name ?? t('editor.trail.gone')
      );
    const l = findLook(e.id, looks);
    return l ? lookName(l) : t('editor.trail.gone');
  };
  /** Back to the element: close and show its Properties (selecting it
   *  again if the selection moved meanwhile). An element removed meanwhile
   *  is not selected: the editor just closes. */
  const toOrigin = () => {
    if (!origin) return;
    if (originName === null) {
      editLook(null);
      return;
    }
    const st = useSelectionStore.getState();
    if (origin.kind === 'compose_layer') {
      if (st.selectedComposeLayerId !== origin.id)
        st.selectComposeLayer(origin.id);
      else editLook(null);
    } else if (st.selectedNodeId !== origin.id) st.selectNode(origin.id);
    else editLook(null);
  };
  const plain: CSSProperties = {
    background: 'none',
    border: 'none',
    padding: 0,
    font: 'inherit',
    color: '#bcd6ff',
    cursor: 'pointer',
    textDecoration: 'underline',
    textUnderlineOffset: 2,
    overflowWrap: 'anywhere',
    textAlign: 'left',
  };
  const sep = (
    <span aria-hidden="true" style={{ color: '#7fa3d9' }}>
      ›
    </span>
  );
  const iconBtn: CSSProperties = {
    background: 'none',
    border: 'none',
    color: '#dbe8ff',
    padding: 2,
    display: 'flex',
    cursor: 'pointer',
    flexShrink: 0,
  };
  return (
    <div
      className="vs-look-trail"
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 6,
        padding: '6px 10px',
        background: '#1d3a63',
        borderBottom: '1px solid #2c5288',
        fontSize: 12,
      }}
    >
      <button
        type="button"
        className="vs-look-editor-back"
        title={t('editor.trail.back')}
        aria-label={t('editor.trail.back')}
        onClick={back}
        style={iconBtn}
      >
        <ArrowLeft size={14} />
      </button>
      <nav
        aria-label={t('editor.trail.label')}
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '2px 5px',
          lineHeight: '18px',
        }}
      >
        {origin && (
          <>
            <button
              type="button"
              className="vs-look-trail-origin"
              title={t('editor.trail.originTip', {
                name: originName ?? t('editor.trail.gone'),
              })}
              onClick={toOrigin}
              style={plain}
            >
              {originName ?? t('editor.trail.gone')}
            </button>
            {sep}
          </>
        )}
        {trail.map((e, i) => {
          const last = i === trail.length - 1;
          return (
            <span
              key={`${i}:${e.kind}:${e.id}`}
              style={{ display: 'contents' }}
            >
              {last ? (
                <span
                  aria-current="page"
                  style={{
                    color: '#fff',
                    fontWeight: 600,
                    overflowWrap: 'anywhere',
                  }}
                >
                  {nameOf(e)}
                </span>
              ) : (
                <button
                  type="button"
                  className="vs-look-trail-crumb"
                  onClick={() => goTo(i)}
                  style={plain}
                >
                  {nameOf(e)}
                </button>
              )}
              {!last && sep}
            </span>
          );
        })}
      </nav>
      <span
        title={t('editor.trail.escTip')}
        style={{
          flexShrink: 0,
          fontSize: 10,
          color: '#9fbbe6',
          border: '1px solid #3e679f',
          borderRadius: 3,
          padding: '0 4px',
          lineHeight: '16px',
          marginTop: 1,
        }}
      >
        {t('editor.trail.esc')}
      </span>
      <button
        type="button"
        className="vs-look-editor-close"
        title={t('editor.close')}
        aria-label={t('editor.close')}
        onClick={() => editLook(null)}
        style={iconBtn}
      >
        <X size={14} />
      </button>
    </div>
  );
}

/** Under the trail: what is being edited ("Editing look · Text"), its
 *  name in bold, and the help for it. */
function EditingLine({
  kind,
  title,
  help,
}: {
  kind: string;
  title: string;
  help: ReactNode;
}) {
  return (
    <div style={{ marginBottom: 8 }}>
      <div
        style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#8a9' }}
      >
        <span
          className="vs-look-editing-kind"
          style={{ flex: 1, fontSize: 11 }}
        >
          {kind}
        </span>
        {help}
      </div>
      <div
        style={{
          fontSize: 14,
          fontWeight: 700,
          overflowWrap: 'anywhere',
          marginTop: 2,
        }}
      >
        {title}
      </div>
    </div>
  );
}

// ── Theme ───────────────────────────────────────────────────────────────────

/** The standard colours as colour set `set` gives them, read-only, with
 *  "Edit ›" to the set (U111, plan decision 48 (b)): the first nine, then
 *  "N more" folded. */
function SlotsFromSet({
  set,
  slots,
}: {
  set: Look;
  slots: readonly ResolvedVar[];
}) {
  const { t } = useTranslation('looks');
  const label = useVarLabel();
  const lookName = useLookName();
  const { colours } = useSetThumbnailColours(set);
  const rows = (list: readonly ResolvedVar[]) =>
    list.map((r) => {
      const c = colours[r.key];
      return (
        <div key={r.key} className="vs-theme-slot-from-set" style={row}>
          <span style={lbl}>{label(r)}</span>
          <span
            aria-hidden
            style={{
              width: 22,
              height: 16,
              flexShrink: 0,
              borderRadius: 3,
              border: '1px solid #3a3a3a',
              background: c ?? 'transparent',
            }}
          />
          <span
            style={{
              flex: 1,
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              fontFamily: 'monospace',
              fontSize: 11,
              color: '#999',
            }}
          >
            {c ?? '—'}
          </span>
        </div>
      );
    });
  return (
    <>
      <div style={{ ...row, alignItems: 'flex-start', color: '#999' }}>
        <span className="vs-theme-slots-from" style={{ flex: 1 }}>
          {t('editor.slotsFromSet', { name: lookName(set) })}
        </span>
        <EditLink
          className="vs-theme-slots-set-edit"
          tip={t('editor.editSetTip')}
          target={{ kind: 'look', id: set.id }}
        />
      </div>
      {rows(slots.slice(0, SLOTS_SHOWN))}
      {slots.length > SLOTS_SHOWN && (
        <FoldSection
          fold="themeEditor.moreSlots"
          variant="group"
          className="vs-theme-more-slots"
          title={t('editor.moreSlots', { count: slots.length - SLOTS_SHOWN })}
          style={groupStyle}
        >
          {rows(slots.slice(SLOTS_SHOWN))}
        </FoldSection>
      )}
    </>
  );
}

function ThemeEditor({ theme }: { theme: Theme }) {
  const { t } = useTranslation('looks');
  const looks = useLooks();
  const themes = useThemes();
  const editLook = useLookEditStore((s) => s.editLook);
  const removeChooser = useRemoveChooser();
  const chooseRelease = useReleaseChooser();
  const assets = useAssets();
  const label = useVarLabel();
  const alert = useNotice();
  const confirm = useConfirm();
  const openHelp = useHelpStore((h) => h.openHelp);
  const [exporting, setExporting] = useState(false);
  const resolved: ResolvedVar[] = resolveThemeVars(theme);
  // The standard colours (by their fixed order, without their group
  // header) apart from the theme's own values (LOOKS-5). A formula still
  // reads all of them.
  const slots = resolved
    .filter((r) => SLOT_INDEX.has(r.key))
    .sort((a, b) => SLOT_INDEX.get(a.key)! - SLOT_INDEX.get(b.key)!)
    .map((r): ResolvedVar => {
      const { group: _group, ...decl } = r.decl;
      return { ...r, decl };
    });
  const own = resolved.filter((r) => !SLOT_INDEX.has(r.key));
  // U111 (plan decision 48 (b)): while a colour set gives the standard
  // colours their values — the theme's default set, else the next theme's —
  // they show read-only from it, with "Edit ›". Without any set the
  // theme's own values apply, so they stay editable.
  const slotSetId = themeColourSetId(themes, COLOURS_DEFAULT, theme.id);
  const slotSet = slotSetId
    ? colourSets(looks).find((l) => l.id === slotSetId)
    : undefined;
  const vars = (rows: readonly ResolvedVar[]) => (
    <LookVarsEditor
      resolved={rows}
      scopeFrom={resolved}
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
  );
  return (
    <>
      {/* Plan decision 52: a link only; the diagram is in the help. */}
      <button
        type="button"
        className="vs-theme-restyling-help"
        title={t('editor.restylingTip')}
        onClick={() => openHelp('looks', 'restyling')}
        style={{
          background: 'none',
          border: 'none',
          color: '#8ab',
          padding: 0,
          marginBottom: 8,
          fontSize: 11,
          cursor: 'pointer',
          textAlign: 'left',
        }}
      >
        {t('editor.restyling')}
      </button>
      <div style={row}>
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

      <FoldSection
        fold="themeEditor.values"
        defaultOpen
        className="vs-theme-values-fold"
        title={t('editor.themeVars')}
        help={
          <HelpButton
            topic="looks"
            anchor="colour-slots"
            tip={t('dock.help')}
          />
        }
        style={foldStyle}
      >
        {slotSet ? (
          <SlotsFromSet set={slotSet} slots={slots} />
        ) : (
          <>
            <div style={{ color: '#777', marginBottom: 6 }}>
              {t('editor.palerHint')}
            </div>
            {vars(slots.slice(0, SLOTS_SHOWN))}
            {slots.length > SLOTS_SHOWN && (
              <FoldSection
                fold="themeEditor.moreSlots"
                variant="group"
                className="vs-theme-more-slots"
                title={t('editor.moreSlots', {
                  count: slots.length - SLOTS_SHOWN,
                })}
                style={groupStyle}
              >
                {vars(slots.slice(SLOTS_SHOWN))}
              </FoldSection>
            )}
          </>
        )}
        <FoldSection
          fold="themeEditor.own"
          defaultOpen
          variant="group"
          className="vs-theme-own-vars"
          title={t('editor.ownVars')}
          style={groupStyle}
        >
          <div style={{ color: '#777', marginBottom: 6 }}>
            {t('editor.themeVarsHint')}
          </div>
          {vars(own)}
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
        </FoldSection>
      </FoldSection>

      <FoldSection
        fold="themeEditor.colours"
        defaultOpen
        className="vs-theme-colours-fold"
        title={t('editor.themeColours')}
        help={
          <HelpButton topic="looks" anchor="colour-sets" tip={t('dock.help')} />
        }
        style={foldStyle}
      >
        <ThemeColours theme={theme} looks={looks} themes={themes} />
      </FoldSection>

      <FoldSection
        fold="themeEditor.defaults"
        defaultOpen
        className="vs-theme-defaults-fold"
        title={t('editor.defaults')}
        style={foldStyle}
      >
        <div style={{ color: '#777', marginBottom: 6 }}>
          {t('editor.defaultsHint')}
        </div>
        <ThemeDefaults theme={theme} looks={looks} themes={themes} />
      </FoldSection>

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
            const own = looks.filter((l) => themeIdOf(l) === theme.id);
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
  const builtin = !themeIdOf(look);
  const lf = look.frame ?? null;
  const target = lf?.look
    ? findFrameLook(lf.look, looks, themeIdOf(look))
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
 *  (a group's or scene's, else the theme's default), or one it names.
 *  "Edit ›" opens the named set, or the one Inherited resolves to (plan
 *  decision 49). */
function LookColoursEditor({ look }: { look: Look }) {
  const { t } = useTranslation('looks');
  const setItems = useColourSetItems();
  const looks = useLooks();
  const themes = useThemes();
  const all = useComposeAll();
  const origin = useLookEditStore((s) => s.lookEditing?.origin ?? null);
  const inheritedItem = useInheritedItem();
  const newSet = useNewColourSetAction();
  // What Inherited gives now: the set of the group or scene around the
  // element it was opened from, else the theme's default.
  const inherited =
    (origin?.kind === 'compose_layer'
      ? inheritedColourSetId(origin.id, all)
      : null) || themeColourSetId(themes, COLOURS_DEFAULT, themeIdOf(look));
  const target = look.colours || inherited;
  const exists = !!target && colourSets(looks).some((l) => l.id === target);
  return (
    <>
      <div style={row}>
        <span style={lbl}>{t('colourSet.lookSet')}</span>
        <LookChooser
          className="vs-look-colour-set"
          title={t('colourSet.lookSet')}
          value={look.colours || SET_INHERITED}
          sets
          items={[
            inheritedItem({
              key: SET_INHERITED,
              label: t('colourSet.inherited'),
              hint: t('colourSet.lookSetTip'),
              resolvesTo: inherited,
            }),
            ...setItems,
          ]}
          actions={[
            newSet({
              themeId: themeIdOf(look),
              assign: (id) => setLookField(look.id, 'colours', id),
            }),
          ]}
          onPick={(k) =>
            setLookField(look.id, 'colours', k === SET_INHERITED ? '' : k)
          }
        />
        <EditLink
          className="vs-look-colour-set-edit"
          tip={t('editor.editSetTip')}
          target={exists ? { kind: 'look', id: target } : null}
        />
      </div>
    </>
  );
}

/** A colour set's usage line: "Used by 9 elements · 2 looks · default of
 *  Kiraya Fern" (LOOKS-12). */
function SetUsage({ uses }: { uses: ColourSetUses }) {
  const { t } = useTranslation('looks');
  const names = (list: readonly Theme[]) =>
    list.map((th) => th.name).join(', ');
  const parts = [t('editor.usedBy', { count: uses.elements })];
  if (uses.looks) parts.push(t('editor.setUsedByLooks', { count: uses.looks }));
  if (uses.defaultOf.length)
    parts.push(t('editor.setDefaultOf', { names: names(uses.defaultOf) }));
  if (uses.fallbackOf.length)
    parts.push(t('editor.setFallbackOf', { names: names(uses.fallbackOf) }));
  return <>{parts.join(' · ')}</>;
}

/** The copy of a built-in look just made by Duplicate: its Code section
 *  opens once, without changing the remembered Code fold of other looks. */
let codeOpenFor: string | null = null;

function LookEditor({ look }: { look: Look }) {
  const { t } = useTranslation('looks');
  const themes = useThemes();
  const looks = useLooks();
  const layers = useComposeLayers();
  const all = useComposeAll();
  const editLook = useLookEditStore((s) => s.editLook);
  const replaceLookEdit = useLookEditStore((s) => s.replaceLookEdit);
  const lookName = useLookName();
  const kindLabel = useKindLabel();
  const removeChooser = useRemoveChooser();
  const confirm = useConfirm();
  const builtin = !themeIdOf(look);
  const theme = themes.find((th) => th.id === themeIdOf(look));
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
  // A colour set is used by what picks it (LOOKS-12, plan decision 53).
  const isSet = look.kind === COLOUR_SET_KIND;
  const setUses = isSet
    ? colourSetUses(look.id, { layers: all, looks, themes })
    : null;
  const setPicks = setUses ? setUses.elements + setUses.looks : 0;
  // Themes whose default or fallback it is: their elements change colour
  // when it goes, so the delete confirm names them too.
  const setThemes = setUses
    ? [...new Set([...setUses.defaultOf, ...setUses.fallbackOf])]
        .map((th) => th.name)
        .join(', ')
    : '';
  // Folded sections say what is inside (LOOKS-4).
  const lf = look.frame ?? null;
  const frameTarget = lf?.look
    ? findFrameLook(lf.look, looks, themeIdOf(look))
    : undefined;
  const frameSummary = !lf
    ? t('editor.frameNoPref')
    : lf.look === null
      ? t('picker.none')
      : frameTarget
        ? lookName(frameTarget)
        : t('editor.frameNoPref');
  const undeclared = Object.keys(discoverVars(look)).filter(
    (k) => look.vars?.[k] === undefined
  ).length;
  const codeFold = builtin ? 'lookEditor.codeBuiltin' : 'lookEditor.code';
  // Read once at mount (the editor is keyed by the look), then forgotten.
  const [freshCopy] = useState(() => codeOpenFor === look.id);
  useEffect(() => {
    if (codeOpenFor === look.id) codeOpenFor = null;
  }, [look.id]);

  const duplicate = async () => {
    const target = theme ?? (await ensureOwnTheme(t('dock.ownThemeName')));
    const copy = await duplicateLook(
      look,
      target.id,
      t('editor.copyName', { name: lookName(look) })
    );
    // The copy of a built-in look is made to be changed: its code opens.
    if (builtin) codeOpenFor = copy.id;
    replaceLookEdit({ kind: 'look', id: copy.id });
  };

  return (
    <>
      <div style={row}>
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
            value={themeIdOf(look) ?? ''}
            onChange={(e) => moveLook(look.id, e.target.value)}
            style={{ flex: 1, minWidth: 0 }}
          >
            {themes.map((th) => (
              <option key={th.id} value={th.id}>
                {th.name}
              </option>
            ))}
          </select>
          <EditLink
            className="vs-look-theme-edit"
            tip={t('editor.editThemeTip')}
            target={theme ? { kind: 'theme', id: theme.id } : null}
          />
        </div>
      )}
      <div
        className="vs-look-used-by"
        style={{ color: '#777', marginBottom: 6 }}
      >
        {setUses ? (
          <SetUsage uses={setUses} />
        ) : (
          t('editor.usedBy', { count: uses })
        )}
      </div>

      {look.kind === COLOUR_SET_KIND ? (
        builtin ? null : (
          <ColourSetEditor look={look} />
        )
      ) : (
        <>
          {/* A widget look draws its widget's data: seen on the widget. */}
          {look.kind === 'frame' && <Preview look={look} />}

          <FoldSection
            fold="lookEditor.values"
            defaultOpen
            className="vs-look-values-fold"
            title={t('editor.values')}
            style={foldStyle}
          >
            {builtin ? (
              <div style={{ color: '#777' }}>{t('editor.builtinHint')}</div>
            ) : (
              <LookVarsEditor
                resolved={resolved}
                level="look"
                onSet={setValue}
                onReset={(k) => {
                  if (declared(k))
                    setLookField(look.id, `vars.${k}.value`, null);
                }}
                onPreview={(k, v) => {
                  if (declared(k))
                    previewLookField(look.id, `vars.${k}.value`, v);
                }}
              />
            )}
          </FoldSection>

          {look.kind !== 'frame' && (
            <FoldSection
              fold="lookEditor.frame"
              className="vs-look-frame-fold"
              title={t('editor.frame')}
              summary={frameSummary}
              style={foldStyle}
            >
              <LookFrameEditor look={look} />
            </FoldSection>
          )}
          {!builtin && (
            <FoldSection
              fold="lookEditor.colours"
              defaultOpen
              className="vs-look-colours-fold"
              title={t('colourSet.lookSection')}
              help={
                <HelpButton
                  topic="looks"
                  anchor="colour-sets"
                  tip={t('colourSet.help')}
                />
              }
              style={foldStyle}
            >
              <LookColoursEditor look={look} />
            </FoldSection>
          )}

          {!builtin && (
            <FoldSection
              fold="lookEditor.variables"
              className="vs-look-decls-toggle"
              title={t('editor.editVars')}
              summary={
                undeclared
                  ? t('editor.varsSummaryFound', { count: undeclared })
                  : t('editor.varsSummary')
              }
              style={foldStyle}
            >
              <LookDeclarations look={look} theme={theme} />
            </FoldSection>
          )}

          <FoldSection
            fold={codeFold}
            defaultOpen={builtin || freshCopy}
            className="vs-look-code-fold"
            title={t('editor.code')}
            summary={t('editor.codeSummary')}
            style={foldStyle}
          >
            <div style={subLabel}>{t('cssLabel')}</div>
            <Code
              className="vs-look-editor-css"
              value={look.css}
              readOnly={builtin}
              onCommit={(v) => setLookField(look.id, 'css', v)}
            />
            <div style={subLabel}>{t('templateLabel')}</div>
            <Code
              className="vs-look-editor-template"
              value={look.template}
              readOnly={builtin}
              onCommit={(v) => setLookField(look.id, 'template', v)}
            />
            <div style={{ color: '#888', marginTop: 4 }}>{t('codeHint')}</div>
          </FoldSection>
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
              // the dock's delete does. A colour set elements or looks
              // pick says so (they lose it; the remove choice is for looks
              // worn as code, which a set is not), and so does one a theme
              // has as its default or fallback.
              if (
                uses === 0 &&
                !(await confirm({
                  title: t('selection.confirmTitle'),
                  message: [
                    setPicks
                      ? t('selection.confirmSetPicked', {
                          name: lookName(look),
                          count: setPicks,
                        })
                      : t('selection.confirmOne', { name: lookName(look) }),
                    ...(setThemes
                      ? [t('selection.confirmSetThemes', { names: setThemes })]
                      : []),
                  ].join(' '),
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

/** The panel: whatever the trail's current entry names (or nothing, when
 *  it is gone), under the trail header. */
export function LookEditorPanel() {
  const { t } = useTranslation('looks');
  const editing = useLookEditStore((s) => s.lookEditing);
  const editLook = useLookEditStore((s) => s.editLook);
  const themes = useThemes();
  const looks = useLooks();
  const lookName = useLookName();
  const kindLabel = useKindLabel();
  const current = currentLookEntry(editing);
  const ref = useRef<HTMLDivElement>(null);

  // Escape closes the editor while focus is inside it; in a text field it
  // first leaves the field (a second Escape closes).
  const [inside, setInside] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onIn = (e: FocusEvent) => setInside(el.contains(e.target as Node));
    const onOut = (e: FocusEvent) =>
      setInside(!!e.relatedTarget && el.contains(e.relatedTarget as Node));
    el.addEventListener('focusin', onIn);
    el.addEventListener('focusout', onOut);
    return () => {
      el.removeEventListener('focusin', onIn);
      el.removeEventListener('focusout', onOut);
    };
  }, []);
  useEscapeKey(() => {
    const a = document.activeElement;
    if (a && a !== ref.current && isTypingTarget(a)) {
      ref.current?.focus({ preventScroll: true });
      return;
    }
    editLook(null);
  }, inside);
  // What opened it ("Edit look", "Edit ›") is gone from the page: take
  // focus, so Escape and the keyboard work here. Opened from the dock,
  // focus stays there.
  const currentKey = current ? `${current.kind}:${current.id}` : '';
  useEffect(() => {
    const a = document.activeElement;
    if (!a || a === document.body) ref.current?.focus({ preventScroll: true });
  }, [currentKey]);

  let body: ReactNode = null;
  let line: { kind: string; title: string; help: ReactNode } | null = null;
  if (current?.kind === 'theme') {
    const theme = themes.find((th) => th.id === current.id);
    if (theme) {
      body = <ThemeEditor key={theme.id} theme={theme} />;
      line = {
        kind: t('editor.trail.editingTheme'),
        title: theme.name,
        help: <HelpButton topic="looks" anchor="themes" tip={t('dock.help')} />,
      };
    }
  } else if (current?.kind === 'look') {
    const look = findLook(current.id, looks);
    if (look) {
      body = <LookEditor key={look.id} look={look} />;
      const set = look.kind === COLOUR_SET_KIND;
      line = {
        kind: set
          ? t('editor.trail.editingSet')
          : !themeIdOf(look)
            ? t('editor.trail.editingBuiltin', { kind: kindLabel(look.kind) })
            : t('editor.trail.editingLook', { kind: kindLabel(look.kind) }),
        title: lookName(look),
        help: (
          <HelpButton
            topic="looks"
            anchor={set ? 'colour-sets' : 'editing'}
            tip={t('dock.help')}
          />
        ),
      };
    }
  }
  return (
    <div
      ref={ref}
      tabIndex={-1}
      className="vs-look-editor"
      style={{ ...shell, outline: 'none' }}
    >
      <TrailHeader />
      <div style={{ padding: '10px 16px 14px' }}>
        {line ? (
          <EditingLine {...line} />
        ) : (
          <EditingLine kind="" title={t('editor.gone')} help={null} />
        )}
        {body}
      </div>
    </div>
  );
}

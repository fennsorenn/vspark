/**
 * The Settings section of a composite root's properties: one control per
 * setting of its type, read from and written straight into the parts (live
 * link, see @vspark/shared/composites). A setting whose part is gone shows as
 * unavailable. Every change is one undo step.
 */
import { useFontSuggestions } from '../fonts/fontList';
import { useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { PluginAccountSelect } from '../accounts/PluginAccountPicker';
import { useMeshDoc, useMeshSubtree } from '@fennsorenn/mesh-react';
import { useCollection } from '../../../mesh/useCollection';
import {
  extensible,
  extensionsOf,
  extensionToggleWrites,
  readSetting,
  settingVisible,
  withPx,
  writeSetting,
  type CompositeExtensionDef,
  type CompositeRootRtype,
  type CompositeSetting,
  type CompositeTypeDef,
  type CompositeView,
  type TemplateValue,
} from '@vspark/shared/composites';
import { useProjectStore } from '../../../store/projectStore';
import { useCatalogStore } from '../../../store/catalogStore';
import { HelpButton } from '../../../help/HelpButton';
import { ColorPicker } from '../../ColorPicker';
import { DraftNumber, DraftText } from '../actions/draftInputs';
import { inputStyle } from '../actions/styles';
import { triggerBases, useNameSuggestions } from '../../../mesh/names';
import { PluginFieldExtras } from '../PluginFieldExtras';
import { RecordsEditor } from '../actions/SchemaForm';
import {
  DurationInput,
  StagesControl,
  TemplateControl,
  TimerControl,
  VariableControl,
} from './CompositeControls';
import {
  commitSettingWrites,
  previewSettingWrites,
  compositeOf,
  compositeView,
  dissolveComposite,
  setCompositeDemo,
  owningCompositeId,
} from './compositeModel';
import { useAssets } from '../../../mesh/assets';
import { widgetLookSettings } from '@vspark/shared/looks';
import { WidgetLookSection, widgetLookOf } from './WidgetLookSection';
import { AssetOptions } from '../AssetOptions';

const sectionHeader: CSSProperties = {
  fontSize: 10,
  fontWeight: 700,
  color: '#888',
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  margin: '14px 0 6px',
  display: 'flex',
  alignItems: 'center',
  gap: 6,
};
const groupHeader: CSSProperties = {
  fontSize: 10,
  color: '#666',
  margin: '10px 0 4px',
};
const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  marginBottom: 6,
  fontSize: 11,
  color: '#bbb',
};
const labelCol: CSSProperties = { minWidth: 84, color: '#999' };

/** The help section about each composite type. */
const TYPE_ANCHOR: Record<string, string> = {
  alert: 'alert',
  chat_overlay: 'chat',
  chat_overlay_3d: 'chat',
  scrolling_chat: 'chat',
  goal: 'goal',
  countdown: 'countdown',
  subathon: 'subathon',
  recent_events: 'recent',
  top_supporters: 'top',
  latest_event: 'latest',
  top_supporter: 'topone',
  ad_break: 'adbreak',
};

/** Re-render whenever anything under the composite changes: its parts are
 *  its child entities and their owned graphs and clips. */
function useCompositeVersion(rtype: CompositeRootRtype, rootId: string) {
  const own = useMeshDoc(useCollection<Record<string, unknown>>(rtype), rootId);
  const a = useMeshSubtree(useCollection('compose_layer'), rootId);
  const b = useMeshSubtree(useCollection('scene_node'), rootId);
  const c = useMeshSubtree(useCollection('logic'), rootId);
  const d = useMeshSubtree(useCollection('track_clip'), rootId);
  return [own, a, b, c, d];
}

export function CompositeSettings({
  rtype,
  rootId,
}: {
  rtype: CompositeRootRtype;
  rootId: string;
}) {
  const { t } = useTranslation('composites');
  const [root] = useCompositeVersion(rtype, rootId);
  const found = compositeOf(rtype, root);
  if (!found) return null;
  const { marker, def } = found;
  const view = compositeView(rtype, rootId, marker);
  const readOther = (key: string) => {
    const other = def.settings.find((o) => o.key === key);
    return other ? readSetting(view, def, other) : undefined;
  };

  // A widget on a look: its look section replaces the Template setting, and
  // the look settings are the look's values there.
  const onLook = !!widgetLookOf(view, def);
  const lookSettings = new Set(onLook ? widgetLookSettings(def) : []);
  const shown = def.settings.filter(
    (s) => !lookSettings.has(s) && settingVisible(view, def, s)
  );
  const groups: { group: string; settings: CompositeSetting[] }[] = [];
  for (const s of shown) {
    const g = groups.find((x) => x.group === s.group);
    if (g) g.settings.push(s);
    else groups.push({ group: s.group, settings: [s] });
  }
  // Plugin sections on this type (e.g. text-to-speech on an alert) come
  // before the type's own `extensions` group (how they are waited for).
  const extensions = extensible(def) ? extensionsOf(def.type) : [];
  const preview = (s: CompositeSetting, v: unknown) =>
    previewSettingWrites(writeSetting(view, def, s, v));
  const renderGroup = ({ group, settings }: (typeof groups)[number]) => (
    <div key={group}>
      <div style={groupHeader}>{t(labelKey(def, `group.${group}`))}</div>
      {settings.map((s) =>
        onLook && s.control === 'template' ? (
          <WidgetLookSection
            key={s.key}
            view={view}
            def={def}
            name={String((root as { name?: unknown } | undefined)?.name ?? '')}
            origin={{ kind: rtype, id: rootId }}
          />
        ) : (
          <SettingRow
            key={s.key}
            setting={s}
            value={readSetting(view, def, s)}
            onValue={(v) => commitSettingWrites(writeSetting(view, def, s, v))}
            ctx={{ view, def, readOther, preview }}
          />
        )
      )}
    </div>
  );

  return (
    <div className="vs-composite-settings">
      <div style={sectionHeader}>
        {t('section')}
        <span style={{ color: '#666', fontWeight: 400, textTransform: 'none' }}>
          · {t(labelKey(def, `type.${def.type}`))}
        </span>
        <HelpButton
          topic="composites"
          anchor="settings"
          tip={t('help.settings')}
          size={11}
        />
        {TYPE_ANCHOR[def.type] && (
          <HelpButton
            topic="composites"
            anchor={TYPE_ANCHOR[def.type]}
            tip={t('help.widgets')}
            size={11}
          />
        )}
      </div>
      {def.demo && (
        <label
          style={{ ...rowStyle, margin: '2px 0 6px', cursor: 'pointer' }}
          title={t('demoTip')}
        >
          <input
            type="checkbox"
            className="vs-composite-demo"
            checked={marker.demo === true}
            onChange={(e) => setCompositeDemo(rtype, rootId, e.target.checked)}
          />
          <span style={{ fontSize: 12, color: '#ccc', flex: 1 }}>
            {t('demo')}
          </span>
          <HelpButton
            topic="composites"
            anchor="demo"
            tip={t('help.demo')}
            size={11}
          />
        </label>
      )}
      {groups.filter((g) => g.group !== 'extensions').map(renderGroup)}
      {extensions.map((ext) => (
        <ExtensionSection key={ext.id} view={view} def={def} ext={ext} />
      ))}
      {groups.filter((g) => g.group === 'extensions').map(renderGroup)}
      <div style={{ ...rowStyle, marginTop: 12 }}>
        <button
          type="button"
          className="vs-composite-dissolve"
          onClick={() => dissolveComposite(rtype, rootId)}
          title={t('dissolveTip')}
          style={{
            ...inputStyle,
            cursor: 'pointer',
            padding: '3px 10px',
          }}
        >
          {t('dissolve')}
        </button>
        <HelpButton
          topic="composites"
          anchor="dissolve"
          tip={t('help.dissolve')}
          size={11}
        />
      </div>
    </div>
  );
}

/** A plugin's section on this composite: an on/off switch, and its settings
 *  while it is on (labels in the plugin's namespace). */
function ExtensionSection({
  view,
  def,
  ext,
}: {
  view: CompositeView;
  def: CompositeTypeDef;
  ext: CompositeExtensionDef;
}) {
  const { t } = useTranslation('composites');
  const on = ext.enabled(view);
  if (on === undefined) return null;
  // Labels of the extension's rows resolve in its plugin's namespace.
  const extDef: CompositeTypeDef = { ...def, plugin: ext.plugin };
  const read = (key: string) => {
    const own = ext.settings.find((o) => o.key === key);
    if (own) return readSetting(view, def, own);
    const core = def.settings.find((o) => o.key === key);
    return core ? readSetting(view, def, core) : undefined;
  };
  const handle = ext.id.replace(/[^a-z0-9]+/g, '-');
  return (
    <div className={`vs-composite-extension vs-composite-extension-${handle}`}>
      <label
        style={{
          ...groupHeader,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          cursor: 'pointer',
        }}
      >
        <input
          type="checkbox"
          className="vs-composite-extension-toggle"
          checked={on}
          onChange={(e) =>
            commitSettingWrites(
              extensionToggleWrites(view, def, ext, e.target.checked)
            )
          }
        />
        <span style={{ flex: 1 }}>
          {t(labelKey(extDef, `group.${ext.group}`))}
        </span>
        <HelpButton
          topic="composites"
          anchor="extensions"
          tip={t('help.extensions')}
          size={11}
        />
      </label>
      {on &&
        ext.settings
          .filter((s) => !s.when || s.when(read))
          .map((s) => (
            <SettingRow
              key={s.key}
              setting={s}
              value={readSetting(view, def, s)}
              onValue={(v) =>
                commitSettingWrites(writeSetting(view, def, s, v))
              }
              ctx={{
                view,
                def: extDef,
                readOther: read,
                preview: (o, v) =>
                  previewSettingWrites(writeSetting(view, def, o, v)),
                values: () =>
                  Object.fromEntries(
                    ext.settings.map((o) => [o.key, read(o.key)])
                  ),
              }}
            />
          ))}
    </div>
  );
}

/** What the controls that reach past one field need: the composite and the
 *  other settings' values. */
interface SettingCtx {
  view: CompositeView;
  def: CompositeTypeDef;
  readOther: (key: string) => unknown;
  /** The section's settings by key (sent with a plugin command). */
  values?: () => Record<string, unknown>;
  /** Show a setting's in-flight value (a colour being dragged) to everyone,
   *  without committing it. */
  preview?: (s: CompositeSetting, v: unknown) => void;
}

/** A label key of the composite type: plugin types keep their labels (`type.`,
 *  `group.`, `setting.`, `option.`) in the plugin's namespace. */
export const labelKey = (def: CompositeTypeDef, key: string): string =>
  def.plugin ? `plugin-${def.plugin}:${key}` : key;

function SettingRow({
  setting: s,
  value,
  onValue,
  ctx,
}: {
  setting: CompositeSetting;
  value: unknown;
  onValue: (v: unknown) => void;
  ctx: SettingCtx;
}) {
  const { t } = useTranslation('composites');
  const projectId = useProjectStore((st) => st.projectId);
  if (s.control === 'records')
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        <div style={rowStyle}>
          <span style={labelCol}>
            {t(labelKey(ctx.def, `setting.${s.key}`))}
          </span>
        </div>
        {value === undefined ? (
          <span style={{ color: '#666', fontStyle: 'italic' }}>
            {t('unavailable')}
          </span>
        ) : (
          <RecordsEditor
            field={s}
            value={value}
            onValue={onValue}
            onPreview={(v) => ctx.preview?.(s, v)}
            projectId={projectId ?? ''}
            read={ctx.readOther}
            values={ctx.values ?? (() => ({}))}
          />
        )}
      </div>
    );
  return (
    <div
      style={
        s.control === 'template'
          ? { ...rowStyle, alignItems: 'flex-start' }
          : rowStyle
      }
    >
      <span style={labelCol}>{t(labelKey(ctx.def, `setting.${s.key}`))}</span>
      {value === undefined ? (
        <span style={{ color: '#666', fontStyle: 'italic' }}>
          {t('unavailable')}
        </span>
      ) : (
        <SettingControl
          setting={s}
          value={value}
          onValue={onValue}
          keyClass={`vs-composite-setting-${s.key}`}
          ctx={ctx}
        />
      )}
      {value !== undefined && (
        <PluginFieldExtras
          extras={s}
          pluginId={ctx.def.plugin}
          projectId={projectId ?? undefined}
          read={ctx.readOther}
          values={ctx.values ?? (() => ({}))}
          labelOf={(b) => t(labelKey(ctx.def, b.label))}
        />
      )}
    </div>
  );
}

function SettingControl({
  setting: s,
  value,
  onValue: onChange,
  keyClass,
  ctx,
}: {
  setting: CompositeSetting;
  value: unknown;
  onValue: (v: unknown) => void;
  /** `vs-composite-setting-<key>`: which setting, next to the shared
   *  `vs-composite-setting` handle every control carries. */
  keyClass: string;
  ctx: SettingCtx;
}) {
  const { t } = useTranslation('composites');
  const assets = useAssets();
  const names = useNameSuggestions(
    s.suggest === 'variable'
      ? { kind: 'variable', scope: '' }
      : s.suggest && s.suggest !== 'font'
        ? { kind: 'trigger' }
        : null
  );
  const fonts = useFontSuggestions(s.suggest === 'font');
  const suggestions =
    s.suggest === 'font'
      ? fonts
      : s.suggest === 'triggerBase' && names
        ? triggerBases(names as string[])
        : names;
  const accounts = useCatalogStore((st) => st.overliveAccounts);
  const projectId = useProjectStore((st) => st.projectId);
  const str = typeof value === 'string' ? value : '';

  switch (s.control) {
    case 'toggle':
      return (
        <input
          type="checkbox"
          className={`vs-composite-setting ${keyClass}`}
          checked={value === true}
          onChange={(e) => onChange(e.target.checked)}
        />
      );
    case 'duration':
      return (
        <DurationInput
          className={`vs-composite-setting ${keyClass}`}
          value={typeof value === 'number' ? value : 0}
          onCommit={onChange}
        />
      );
    case 'timer':
      return <TimerControl view={ctx.view} def={ctx.def} setting={s} />;
    case 'variable':
      return (
        <VariableControl
          view={ctx.view}
          def={ctx.def}
          setting={s}
          keyClass={keyClass}
        />
      );
    case 'stages':
      return (
        <StagesControl
          value={value}
          onValue={onChange}
          readOther={ctx.readOther}
          setting={s}
        />
      );
    case 'template':
      return (
        <TemplateControl
          setting={s}
          value={value as TemplateValue}
          onValue={onChange}
          keyClass={keyClass}
          optionLabel={(id) =>
            t(labelKey(ctx.def, `option.${s.key}.${id}`), { defaultValue: id })
          }
        />
      );
    case 'text':
      return (
        <DraftText
          className={`vs-composite-setting ${keyClass}`}
          value={str}
          onCommit={onChange}
          suggestions={suggestions}
          normalize={s.cssLength ? withPx : undefined}
          title={s.cssLength ? t('cssLengthTip') : undefined}
        />
      );
    case 'number': {
      const unit = s.unit?.(ctx.view);
      const input = (
        <DraftNumber
          className={`vs-composite-setting ${keyClass}`}
          value={typeof value === 'number' ? value : 0}
          min={s.min}
          step={s.step}
          onCommit={onChange}
        />
      );
      if (!unit) return input;
      return (
        <>
          {input}
          <span style={{ fontSize: 11, color: '#888', marginLeft: 4 }}>
            {unit}
          </span>
        </>
      );
    }
    case 'slider':
      return (
        <CompositeSlider
          setting={s}
          value={typeof value === 'number' ? value : (s.min ?? 0)}
          onValue={onChange}
          keyClass={keyClass}
        />
      );
    case 'select':
      return (
        <select
          className={`vs-composite-setting ${keyClass}`}
          value={str}
          onChange={(e) => onChange(e.target.value)}
          style={{ ...inputStyle, flex: 1 }}
        >
          {(s.options ?? []).map((o) => (
            <option key={o} value={o}>
              {t(labelKey(ctx.def, `option.${s.key}.${o === '' ? 'any' : o}`))}
            </option>
          ))}
        </select>
      );
    case 'color':
      return (
        <>
          <ColorPicker
            className={`vs-composite-setting ${keyClass}`}
            value={str}
            onChange={onChange}
            onPreview={(v) => ctx.preview?.(s, v)}
            alpha={s.alpha === true}
            width={28}
            height={20}
          />
          <DraftText
            className={`vs-composite-setting ${keyClass}`}
            value={str}
            onCommit={onChange}
          />
        </>
      );
    case 'asset': {
      const fits = assets.filter((a) =>
        s.assetKind === 'image'
          ? a.kind === 'image'
          : a.mimeType.startsWith(`${s.assetKind}/`)
      );
      return (
        <select
          className={`vs-composite-setting ${keyClass}`}
          value={str}
          onChange={(e) => onChange(e.target.value || null)}
          style={{ ...inputStyle, flex: 1, minWidth: 0 }}
        >
          <option value="">{t('noAsset')}</option>
          <AssetOptions assets={fits} />
        </select>
      );
    }
    case 'account': {
      if (s.provider && s.provider !== 'overlive')
        return (
          <PluginAccountSelect
            className={`vs-composite-setting ${keyClass}`}
            provider={s.provider}
            projectId={projectId ?? ''}
            value={str}
            onChange={onChange}
            style={{ ...inputStyle, flex: 1, minWidth: 0 }}
          />
        );
      const known = !str || accounts.some((a) => a.id === str);
      return (
        <select
          className={`vs-composite-setting ${keyClass}`}
          value={str}
          onChange={(e) => onChange(e.target.value)}
          style={{ ...inputStyle, flex: 1, minWidth: 0 }}
        >
          <option value="">{t('defaultAccount')}</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
          {!known && <option value={str}>{t('missingAccount')}</option>}
        </select>
      );
    }
  }
}

/** A range input committing once per gesture (pointer up / key up / blur),
 *  so dragging is one undo step. */
function CompositeSlider({
  setting: s,
  value,
  onValue,
  keyClass,
}: {
  setting: CompositeSetting;
  value: number;
  onValue: (v: number) => void;
  keyClass: string;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? value;
  const commit = () => {
    if (draft !== null && draft !== value) onValue(draft);
    setDraft(null);
  };
  const min = s.min ?? 0;
  const max = s.max ?? 1;
  return (
    <>
      <input
        type="range"
        className={`vs-composite-setting ${keyClass}`}
        min={min}
        max={max}
        step={s.step ?? (max - min) / 100}
        value={shown}
        onChange={(e) => setDraft(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
        style={{ flex: 1 }}
      />
      <span style={{ minWidth: 38, fontVariantNumeric: 'tabular-nums' }}>
        {s.percent ? `${Math.round(shown * 100)} %` : shown}
      </span>
    </>
  );
}

/** On a part's properties: which composite it belongs to, and that it stays
 *  where it is until that composite is dissolved. */
export function CompositePartNote({
  rtype,
  id,
}: {
  rtype: CompositeRootRtype;
  id: string;
}) {
  const { t } = useTranslation('composites');
  // Re-evaluate when the entity (its parent) changes.
  useMeshDoc(useCollection<Record<string, unknown>>(rtype), id);
  const ownerId = owningCompositeId(rtype, id);
  const owner = useMeshDoc(
    useCollection<Record<string, unknown>>(rtype),
    ownerId ?? ''
  );
  if (!ownerId || !owner) return null;
  return (
    <div
      style={{
        fontSize: 11,
        color: '#9ab',
        background: '#1c2630',
        border: '1px solid #2a3a4a',
        borderRadius: 4,
        padding: '6px 8px',
        margin: '0 0 10px',
        display: 'flex',
        alignItems: 'center',
        gap: 6,
      }}
    >
      <span style={{ flex: 1 }}>
        {t('partNote', { name: String(owner.name ?? '') })}
      </span>
      <HelpButton
        topic="composites"
        anchor="parts"
        tip={t('help.parts')}
        size={11}
      />
    </div>
  );
}

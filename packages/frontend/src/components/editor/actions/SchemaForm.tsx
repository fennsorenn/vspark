/**
 * The generated settings form of a plugin Action kind: one row per declared
 * `FormField` (@vspark/shared/actions). Built-in kinds keep their hand-written
 * forms (HotkeyForm, ChatForms). Labels and hints are i18n keys already
 * qualified with the plugin's namespace at registration.
 */
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { FormField } from '@vspark/shared/actions';
import { PluginFieldExtras } from '../PluginFieldExtras';
import type { ActionRecord } from '../../../mesh/actions';
import { DraftNumber, DraftText, SettingCheck } from './draftInputs';
import {
  AccountField,
  CooldownField,
  Field,
  RankField,
  type OnSetting,
} from './fields';
import { buttonStyle, inputStyle } from './styles';
import { HelpButton } from '../../../help/HelpButton';
import { ColorPicker } from '../../ColorPicker';
import { PluginAccountSelect } from '../accounts/PluginAccountPicker';
import { TemplateInput, listVocab } from './TemplateInput';
import { parentIdOf } from '../../../mesh/tree';

/** Read a dotted path from the settings. */
export function readPath(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const seg of path.split('.')) {
    if (typeof cur !== 'object' || cur === null) return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

/** i18n key of a select option: `option.<path>.<value>` in the field's
 *  namespace (the value itself is shown when there is no translation). */
export function optionKey(field: FormField, value: string): string {
  const ns = field.label.includes(':') ? `${field.label.split(':')[0]}:` : '';
  return `${ns}option.${field.path}.${value}`;
}

/** `vs-` handle of a generated control: shared base + per-path suffix. */
const handle = (path: string) =>
  `vs-action-schema-field vs-action-schema-field-${path.replace(/\./g, '-')}`;

/** The built-in field widgets write fixed paths (`minRank`, `cooldown.*`,
 *  `account`); re-target their writes to the declared path. */
const retarget =
  (onSetting: OnSetting, fixed: string, path: string): OnSetting =>
  (p, v, o) =>
    onSetting(path + p.slice(fixed.length), v, o);

function SchemaRow({
  field,
  value,
  onSetting,
  projectId,
  extra,
  read,
  values,
}: {
  field: FormField;
  value: unknown;
  onSetting: OnSetting;
  projectId: string;
  /** A plugin field's status circle / buttons, after the control. */
  extra?: ReactNode;
  /** The form's reader and values (a `records` field's entries see them). */
  read: (path: string) => unknown;
  values: () => Record<string, unknown>;
}) {
  const { t } = useTranslation('actions');
  const label = t(field.label);
  const hint = field.hint ? t(field.hint) : '';
  const set = (v: unknown) => onSetting(field.path, v);
  const preview = (v: unknown) => onSetting(field.path, v, { preview: true });
  const str = typeof value === 'string' ? value : '';
  const num = typeof value === 'number' ? value : (field.min ?? 0);

  switch (field.control) {
    case 'records':
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <Field label={label} hint={hint || undefined} extra={extra}>
            <span />
          </Field>
          <RecordsEditor
            field={field}
            value={value}
            onValue={set}
            onPreview={preview}
            projectId={projectId}
            read={read}
            values={values}
          />
        </div>
      );
    case 'rank':
      return (
        <RankField
          value={value}
          onSetting={retarget(onSetting, 'minRank', field.path)}
        />
      );
    case 'cooldown':
      return (
        <CooldownField
          value={value}
          onSetting={retarget(onSetting, 'cooldown', field.path)}
        />
      );
    case 'account':
      if (!field.provider || field.provider === 'overlive')
        return (
          <AccountField
            value={value}
            onSetting={retarget(onSetting, 'account', field.path)}
          />
        );
      return (
        <Field label={label} hint={hint || undefined} extra={extra}>
          <PluginAccountSelect
            className={handle(field.path)}
            provider={field.provider}
            projectId={projectId}
            value={str}
            onChange={set}
            style={inputStyle}
          />
        </Field>
      );
    case 'toggle':
      return (
        <Field label="" hint={hint || undefined} extra={extra}>
          <SettingCheck
            className={handle(field.path)}
            checked={value === true}
            label={label}
            onChange={set}
          />
        </Field>
      );
    case 'number':
    case 'slider':
    case 'duration':
      return (
        <Field label={label} hint={hint || undefined} extra={extra}>
          <DraftNumber
            className={handle(field.path)}
            value={num}
            min={field.min}
            step={field.step}
            onCommit={set}
          />
          {field.control === 'duration' && <span>{t('form.seconds')}</span>}
        </Field>
      );
    case 'select':
      return (
        <Field label={label} hint={hint || undefined} extra={extra}>
          <select
            className={handle(field.path)}
            value={str}
            onChange={(e) => set(e.target.value)}
            style={inputStyle}
          >
            {(field.options ?? []).map((o) => (
              <option key={o} value={o}>
                {t(optionKey(field, o), { defaultValue: o })}
              </option>
            ))}
          </select>
        </Field>
      );
    case 'color':
      return (
        <Field label={label} hint={hint || undefined} extra={extra}>
          <ColorPicker
            className={handle(field.path)}
            value={str}
            onChange={set}
            onPreview={preview}
            alpha={field.alpha === true}
          />
        </Field>
      );
    default: {
      // text / textarea / list: a list is kept as text (comma / newline
      // separated) and split by the kind's normalize.
      const text = Array.isArray(value) ? value.join(', ') : str;
      // A text with declared placeholders: buttons to insert them, and the
      // ones it uses that the field does not offer flagged.
      if (field.placeholders?.length && field.control !== 'list')
        return (
          <Field label={label} hint={hint || undefined} extra={extra}>
            <TemplateInput
              className={handle(field.path)}
              value={text}
              vocab={listVocab(field.placeholders)}
              onCommit={set}
            />
          </Field>
        );
      return (
        <Field label={label} hint={hint || undefined} extra={extra}>
          <DraftText
            className={handle(field.path)}
            value={text}
            onCommit={set}
          />
        </Field>
      );
    }
  }
}

/** Write `value` at dotted `path` of a copy of `obj`. */
export function withPath(
  obj: Record<string, unknown>,
  path: string,
  value: unknown
): Record<string, unknown> {
  const [head, ...rest] = path.split('.');
  const cur = obj[head!];
  return {
    ...obj,
    [head!]: rest.length
      ? withPath(
          typeof cur === 'object' && cur !== null && !Array.isArray(cur)
            ? (cur as Record<string, unknown>)
            : {},
          rest.join('.'),
          value
        )
      : value,
  };
}

/** The rows of a form (or of one `records` entry): each visible field, with
 *  a plugin field's status circle and buttons. */
function SchemaFields({
  form,
  read,
  values,
  onSetting,
  projectId,
}: {
  form: readonly FormField[];
  read: (path: string) => unknown;
  values: () => Record<string, unknown>;
  onSetting: OnSetting;
  projectId: string;
}) {
  const { t } = useTranslation('actions');
  return (
    <>
      {form
        .filter((f) => !f.when || f.when(read))
        .map((f) => (
          <SchemaRow
            key={f.path}
            field={f}
            value={read(f.path)}
            onSetting={onSetting}
            projectId={projectId}
            read={read}
            values={values}
            extra={
              <PluginFieldExtras
                extras={f}
                pluginId={f.plugin}
                projectId={projectId}
                read={read}
                values={values}
                labelOf={(b) => t(b.label)}
              />
            }
          />
        ))}
    </>
  );
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const smallButton = { ...buttonStyle, padding: '0 5px', fontSize: 10 };

/** A `records` value: a list of entries, each a card of `field.fields`.
 *  Inside an entry, the entry's own field paths read the entry and the rest
 *  the outer form; commands get the outer values with the entry's on top.
 *  Shared by plugin Action forms and composite settings. */
export function RecordsEditor({
  field,
  value,
  onValue,
  onPreview,
  projectId,
  read,
  values,
}: {
  field: Pick<FormField, 'fields' | 'newItem' | 'itemLabel' | 'addLabel'> & {
    path?: string;
  };
  value: unknown;
  onValue: (entries: Record<string, unknown>[]) => void;
  /** An entry's in-flight value (a colour being dragged); omitted, only the
   *  settled value is written. */
  onPreview?: (entries: Record<string, unknown>[]) => void;
  projectId: string;
  read: (path: string) => unknown;
  values: () => Record<string, unknown>;
}) {
  const { t } = useTranslation('actions');
  const [closed, setClosed] = useState<Set<number>>(() => new Set());
  const entries = Array.isArray(value) ? value.filter(isRecord) : [];
  const fields = field.fields ?? [];
  const own = new Set(fields.map((f) => f.path.split('.')[0]!));
  const first = fields[0]?.path;
  const move = (from: number, to: number) => {
    const next = [...entries];
    const [e] = next.splice(from, 1);
    next.splice(to, 0, e!);
    onValue(next);
  };
  return (
    <div
      className="vs-records"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
        marginLeft: 8,
      }}
    >
      {entries.map((entry, i) => {
        const readEntry = (p: string) =>
          own.has(p.split('.')[0]!) ? readPath(entry, p) : read(p);
        const entryValues = () => ({ ...values(), ...entry });
        const title = first ? readPath(entry, first) : undefined;
        const open = !closed.has(i);
        return (
          <div
            key={i}
            className="vs-records-entry"
            style={{
              border: '1px solid #2a2a3a',
              borderRadius: 4,
              padding: 4,
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <button
                type="button"
                className="vs-records-toggle"
                style={{ ...smallButton, border: 'none' }}
                aria-expanded={open}
                onClick={() =>
                  setClosed((c) => {
                    const n = new Set(c);
                    if (open) n.add(i);
                    else n.delete(i);
                    return n;
                  })
                }
              >
                {open ? '▾' : '▸'}
              </button>
              <span style={{ flex: 1, fontSize: 10, color: '#aaa' }}>
                {typeof title === 'string' && title.trim()
                  ? title
                  : t(field.itemLabel ?? 'form.records.item', { n: i + 1 })}
              </span>
              <button
                type="button"
                className="vs-records-up"
                style={smallButton}
                disabled={i === 0}
                title={t('form.records.up')}
                aria-label={t('form.records.up')}
                onClick={() => move(i, i - 1)}
              >
                ↑
              </button>
              <button
                type="button"
                className="vs-records-down"
                style={smallButton}
                disabled={i === entries.length - 1}
                title={t('form.records.down')}
                aria-label={t('form.records.down')}
                onClick={() => move(i, i + 1)}
              >
                ↓
              </button>
              <button
                type="button"
                className="vs-records-remove"
                style={smallButton}
                title={t('form.records.remove')}
                aria-label={t('form.records.remove')}
                onClick={() => {
                  onValue(entries.filter((_, j) => j !== i));
                  setClosed(new Set());
                }}
              >
                ✕
              </button>
            </div>
            {open && (
              <SchemaFields
                form={fields}
                read={readEntry}
                values={entryValues}
                projectId={projectId}
                onSetting={(p, v, o) => {
                  const next = entries.map((e, j) =>
                    j === i ? withPath(e, p, v) : e
                  );
                  if (o?.preview) onPreview?.(next);
                  else onValue(next);
                }}
              />
            )}
          </div>
        );
      })}
      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <button
          type="button"
          className="vs-records-add"
          style={buttonStyle}
          onClick={() =>
            onValue([...entries, { ...(field.newItem?.() ?? {}) }])
          }
        >
          + {t(field.addLabel ?? 'form.records.add')}
        </button>
        <HelpButton
          topic="plugins"
          anchor="records"
          tip={t('form.records.help')}
          size={11}
        />
      </div>
    </div>
  );
}

export function SchemaForm({
  form,
  action,
  onSetting,
}: {
  form: readonly FormField[];
  action: ActionRecord;
  onSetting: OnSetting;
}) {
  const projectId = parentIdOf(action);
  const s = action.settings;
  const read = (path: string) => readPath(s, path);
  // Sent with a plugin command: each field's current value by path.
  const values = () =>
    Object.fromEntries(form.map((f) => [f.path, read(f.path)]));
  return (
    <div
      className="vs-action-schema-form"
      style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
    >
      <SchemaFields
        form={form}
        read={read}
        values={values}
        onSetting={onSetting}
        projectId={projectId}
      />
    </div>
  );
}

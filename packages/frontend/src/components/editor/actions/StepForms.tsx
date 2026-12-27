/**
 * Step forms (trigger → steps model): the typed fields of a response step,
 * Send named trigger (payload rows), a plugin step's declared form — plus the
 * template inputs every step declares (decided: user, 2026-12-05 — inputs are
 * `${…}` templates over what the trigger provides). `onSetting` paths are
 * relative to the step (the editor prefixes `steps.<i>.`).
 */
import { useTranslation } from 'react-i18next';
import {
  RESPONSE_TYPES,
  stepType,
  type ActionSettings,
  type PayloadRow,
  type StepInput,
} from '@vspark/shared/actions';
import { useTriggerNames } from '../../../mesh/names';
import type { ActionRecord } from '../../../mesh/actions';
import { HelpButton } from '../../../help/HelpButton';
import { DraftNumber, DraftText, SettingCheck } from './draftInputs';
import { FieldEditor } from './FieldEditor';
import { AccountField, Field, isObj, type OnSetting } from './fields';
import { effectiveFields, type ResponseFieldValue } from './responseFields';
import { SchemaForm } from './SchemaForm';
import { TemplateInput, triggerVocab } from './TemplateInput';
import { buttonStyle } from './styles';

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const column = { display: 'flex', flexDirection: 'column', gap: 6 } as const;

export interface StepFormProps {
  action: ActionRecord;
  settings: ActionSettings;
  /** The action's trigger settings (placeholders). */
  trigger: ActionSettings | null;
  onSetting: OnSetting;
}

/** The inputs a step declares, each a template (text) or expression (number). */
export function StepInputs({
  inputs,
  settings,
  trigger,
  onSetting,
}: {
  inputs: readonly StepInput[];
  settings: ActionSettings;
  trigger: ActionSettings | null;
  onSetting: OnSetting;
}) {
  const { t } = useTranslation('actions');
  const values = isObj(settings.inputs) ? settings.inputs : {};
  return (
    <div className="vs-action-inputs" style={column}>
      {inputs.map((input) => {
        const v = str(values[input.name]);
        const empty = input.required && v.trim() === '';
        return (
          <Field
            key={input.name}
            label={t(input.label)}
            hint={
              empty
                ? t('editor.inputMissing')
                : input.type === 'number'
                  ? t('editor.expressionHint')
                  : undefined
            }
            help={{ anchor: 'placeholders', tip: t('help.placeholders') }}
          >
            <TemplateInput
              className={`vs-action-input vs-action-input-${input.name}`}
              value={v}
              vocab={triggerVocab(trigger)}
              onCommit={(nv) => onSetting(`inputs.${input.name}`, nv)}
            />
          </Field>
        );
      })}
    </div>
  );
}

function ResponseStep({ settings, onSetting }: StepFormProps) {
  const { t } = useTranslation('actions');
  const type = str(settings.type);
  const values = settings as Record<string, ResponseFieldValue>;
  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 6,
        alignItems: 'center',
      }}
    >
      {(type === 'play_sound' || type === 'play_video') && (
        <HelpButton
          topic="actions"
          anchor="media"
          tip={t('help.media')}
          size={11}
        />
      )}
      {type === 'set_behavior_enabled' && (
        <HelpButton
          topic="actions"
          anchor="behavior"
          tip={t('help.behavior')}
          size={11}
        />
      )}
      {effectiveFields(type, values).map((f) => (
        <FieldEditor
          key={f.key}
          field={f}
          value={values[f.key]}
          values={values}
          className="vs-action-field"
          onChange={(v) => onSetting(f.key, v ?? null)}
        />
      ))}
    </div>
  );
}

function ReplyStep({ settings, onSetting }: StepFormProps) {
  return <AccountField value={settings.account} onSetting={onSetting} />;
}

function ShoutoutStep({ settings, onSetting }: StepFormProps) {
  const { t } = useTranslation('actions');
  const queue = settings.queue !== false;
  const maxWait = typeof settings.maxWait === 'number' ? settings.maxWait : 30;
  return (
    <div style={column}>
      <Field label="" help={{ anchor: 'shoutout', tip: t('help.shoutout') }}>
        <SettingCheck
          className="vs-action-shoutout-queue"
          checked={queue}
          label={t('form.shoutoutQueue')}
          onChange={(v) => onSetting('queue', v)}
        />
      </Field>
      {queue && (
        <Field
          label={t('form.shoutoutMaxWait')}
          hint={t('form.shoutoutMaxWaitHint')}
        >
          <DraftNumber
            className="vs-action-shoutout-max-wait"
            value={maxWait}
            min={0}
            step={5}
            onCommit={(v) => onSetting('maxWait', v)}
          />
        </Field>
      )}
      <AccountField value={settings.account} onSetting={onSetting} />
    </div>
  );
}

function SendTriggerStep({ settings, trigger, onSetting }: StepFormProps) {
  const { t } = useTranslation('actions');
  const triggers = useTriggerNames();
  const rows: PayloadRow[] = Array.isArray(settings.payload)
    ? (settings.payload as PayloadRow[])
    : [];
  const setRows = (next: PayloadRow[]) => onSetting('payload', next);
  return (
    <div style={column}>
      <Field
        label={t('form.trigger')}
        hint={t('form.triggerHint')}
        help={{ anchor: 'trigger', tip: t('help.trigger') }}
      >
        <DraftText
          className="vs-action-trigger"
          value={str(settings.name)}
          suggestions={triggers}
          onCommit={(v) => onSetting('name', v)}
        />
      </Field>
      <Field
        label={t('form.payload')}
        help={{ anchor: 'trigger', tip: t('help.trigger') }}
      >
        <span />
      </Field>
      {rows.map((r, j) => (
        <div
          key={j}
          style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}
        >
          <DraftText
            className="vs-action-payload-key"
            value={r.key}
            width={90}
            placeholder={t('form.payloadKey')}
            onCommit={(v) =>
              setRows(rows.map((x, k) => (k === j ? { ...x, key: v } : x)))
            }
          />
          <TemplateInput
            className="vs-action-payload-value"
            value={r.value}
            vocab={triggerVocab(trigger)}
            onCommit={(v) =>
              setRows(rows.map((x, k) => (k === j ? { ...x, value: v } : x)))
            }
          />
          <button
            aria-label={t('common:actions.remove')}
            title={t('common:actions.remove')}
            type="button"
            className="vs-action-payload-remove"
            style={{ ...buttonStyle, color: '#c66' }}
            onClick={() => setRows(rows.filter((_, k) => k !== j))}
          >
            ✕
          </button>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <button
          type="button"
          className="vs-action-payload-add"
          style={buttonStyle}
          onClick={() => setRows([...rows, { key: '', value: '' }])}
        >
          + {t('form.payloadAdd')}
        </button>
        <label
          style={{
            fontSize: 11,
            color: '#aaa',
            display: 'flex',
            gap: 4,
            alignItems: 'center',
          }}
        >
          <input
            type="checkbox"
            className="vs-action-payload-forward"
            checked={settings.forward !== false}
            onChange={() => onSetting('forward', settings.forward === false)}
          />
          {t('form.payloadForward')}
        </label>
      </div>
    </div>
  );
}

/** The form of one step, by its type. */
export function StepForm(props: StepFormProps) {
  const type = str(props.settings.type);
  if (type === 'reply') return <ReplyStep {...props} />;
  if (type === 'send_trigger') return <SendTriggerStep {...props} />;
  if (type === 'shoutout') return <ShoutoutStep {...props} />;
  const def = stepType(type);
  if (def?.form)
    return (
      <SchemaForm
        form={def.form}
        action={{ ...props.action, settings: props.settings }}
        onSetting={props.onSetting}
      />
    );
  if (RESPONSE_TYPES[type]) return <ResponseStep {...props} />;
  return null;
}

/**
 * Step forms (trigger → steps model): the typed fields of a response step,
 * Reply in chat (placeholders from what the trigger provides), Send named
 * trigger, a plugin step's declared form — plus the input bindings of a step
 * that reads trigger data. `onSetting` paths are relative to the step (the
 * editor prefixes `steps.<i>.`).
 */
import { useTranslation } from 'react-i18next';
import {
  INPUT_SOURCES,
  RESPONSE_TYPES,
  replyPlaceholders,
  stepType,
  type ActionSettings,
  type PayloadField,
  type StepInput,
} from '@vspark/shared/actions';
import { useTriggerNames } from '../../../mesh/names';
import type { ActionRecord } from '../../../mesh/actions';
import { HelpButton } from '../../../help/HelpButton';
import { DraftNumber, DraftText } from './draftInputs';
import { FieldEditor } from './FieldEditor';
import { AccountField, Field, TemplateField, isObj, type OnSetting } from './fields';
import { effectiveFields, type ResponseFieldValue } from './responseFields';
import { SchemaForm } from './SchemaForm';
import { inputStyle } from './styles';

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const column = { display: 'flex', flexDirection: 'column', gap: 6 } as const;

export interface StepFormProps {
  action: ActionRecord;
  settings: ActionSettings;
  /** What the action's trigger provides (placeholders, input sources). */
  provides: readonly PayloadField[];
  onSetting: OnSetting;
}

function ResponseStep({ settings, onSetting }: StepFormProps) {
  const { t } = useTranslation('actions');
  const type = str(settings.type);
  const values = settings as Record<string, ResponseFieldValue>;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
      {(type === 'play_sound' || type === 'play_video') && <HelpButton topic="actions" anchor="media" tip={t('help.media')} size={11} />}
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

function ReplyStep({ settings, provides, onSetting }: StepFormProps) {
  const { t } = useTranslation('actions');
  return (
    <div style={column}>
      <TemplateField label={t('form.reply')} placeholders={replyPlaceholders(provides).map((p) => '${' + p + '}').join(' ')}>
        <DraftText className="vs-action-reply" value={str(settings.template)} onCommit={(v) => onSetting('template', v)} />
      </TemplateField>
      <AccountField value={settings.account} onSetting={onSetting} />
    </div>
  );
}

function SendTriggerStep({ settings, onSetting }: StepFormProps) {
  const { t } = useTranslation('actions');
  const triggers = useTriggerNames();
  return (
    <Field label={t('form.trigger')} hint={t('form.triggerHint')} help={{ anchor: 'trigger', tip: t('help.trigger') }}>
      <DraftText className="vs-action-trigger" value={str(settings.name)} suggestions={triggers} onCommit={(v) => onSetting('name', v)} />
    </Field>
  );
}

/** The form of one step, by its type. */
export function StepForm(props: StepFormProps) {
  const type = str(props.settings.type);
  if (type === 'reply') return <ReplyStep {...props} />;
  if (type === 'send_trigger') return <SendTriggerStep {...props} />;
  const def = stepType(type);
  if (def?.form)
    return <SchemaForm form={def.form} action={{ ...props.action, settings: props.settings }} onSetting={props.onSetting} />;
  if (RESPONSE_TYPES[type] && !RESPONSE_TYPES[type]!.plugin) return <ResponseStep {...props} />;
  return null;
}

/**
 * Where each input of a step comes from: a field the trigger provides, or a
 * fixed value typed here. The source is a shape setting (it rewires the
 * graph); the fixed value is a value setting.
 */
export function InputBindings({
  inputs,
  settings,
  provides,
  onSetting,
}: {
  inputs: readonly StepInput[];
  settings: ActionSettings;
  provides: readonly PayloadField[];
  onSetting: OnSetting;
}) {
  const { t } = useTranslation('actions');
  const bindings = isObj(settings.inputs) ? settings.inputs : {};
  return (
    <div className="vs-action-inputs" style={column}>
      {inputs.map((input) => {
        const b = isObj(bindings[input.name]) ? (bindings[input.name] as Record<string, unknown>) : {};
        const sources = INPUT_SOURCES[input.type].filter((p) => provides.includes(p));
        const from = sources.includes(str(b.from) as PayloadField) ? str(b.from) : '';
        const missing = input.required && !from && String(b.value ?? '').trim() === '';
        return (
          <Field key={input.name} label={t(input.label)} hint={missing ? t('editor.inputMissing') : undefined}>
            <select
              className={`vs-action-input-from vs-action-input-from-${input.name}`}
              value={from}
              onChange={(e) => onSetting(`inputs.${input.name}.from`, e.target.value)}
              style={inputStyle}
            >
              {sources.map((p) => (
                <option key={p} value={p}>
                  {t('editor.fromTrigger', { field: t(`payload.${p}`) })}
                </option>
              ))}
              <option value="">{t('editor.fixedValue')}</option>
            </select>
            {!from &&
              (input.type === 'number' ? (
                <DraftNumber
                  className={`vs-action-input-value vs-action-input-value-${input.name}`}
                  value={typeof b.value === 'number' ? b.value : 0}
                  onCommit={(v) => onSetting(`inputs.${input.name}.value`, v)}
                />
              ) : (
                <DraftText
                  className={`vs-action-input-value vs-action-input-value-${input.name}`}
                  value={str(b.value)}
                  onCommit={(v) => onSetting(`inputs.${input.name}.value`, v)}
                />
              ))}
          </Field>
        );
      })}
    </div>
  );
}

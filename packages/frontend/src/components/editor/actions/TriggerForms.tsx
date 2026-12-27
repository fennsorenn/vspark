/**
 * Settings forms of the built-in triggers (trigger → steps model). Each form
 * edits the trigger's own settings; `onSetting` paths are relative to the
 * trigger (the editor prefixes `trigger.`). Every field is a value setting
 * except the keyword combo's mode (shape).
 */
import { useTranslation } from 'react-i18next';
import { COMBO_MODES, type ActionSettings } from '@vspark/shared/actions';
import { useTriggerNames } from '../../../mesh/names';
import { SettingCheck, DraftNumber, DraftText } from './draftInputs';
import {
  AccountField,
  Field,
  TemplateField,
  isObj,
  type OnSetting,
} from './fields';
import { ShortcutRecorder } from './ShortcutRecorder';
import { HotkeyStatusNote } from './HotkeyStatusNote';
import { EMPTY_COMBO, type HotkeyCombo } from './keymap';
import { inputStyle, labelStyle } from './styles';

export interface PartFormProps {
  settings: ActionSettings;
  onSetting: OnSetting;
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown, d: number) => (typeof v === 'number' ? v : d);
const column = { display: 'flex', flexDirection: 'column', gap: 6 } as const;

function HotkeyTrigger({ settings, onSetting }: PartFormProps) {
  const { t } = useTranslation('actions');
  const combo = (
    isObj(settings.shortcut)
      ? { ...EMPTY_COMBO, ...settings.shortcut }
      : EMPTY_COMBO
  ) as HotkeyCombo;
  return (
    <div>
      <label style={labelStyle}>
        <span style={{ minWidth: 52 }}>{t('form.shortcut')}</span>
        <ShortcutRecorder
          className="vs-action-shortcut"
          combo={combo}
          onChange={(c) => onSetting('shortcut', c)}
        />
      </label>
      <HotkeyStatusNote />
    </div>
  );
}

function ChatCommandTrigger({ settings: s, onSetting }: PartFormProps) {
  const { t } = useTranslation('actions');
  return (
    <div style={column}>
      <Field label={t('form.command')}>
        <DraftText
          className="vs-action-command"
          value={str(s.command)}
          placeholder="!hug"
          onCommit={(v) => onSetting('command', v)}
        />
      </Field>
      <Field label={t('form.aliases')} hint={t('form.aliasesHint')}>
        <DraftText
          className="vs-action-aliases"
          value={str(s.aliases)}
          placeholder="cuddle, snuggle"
          onCommit={(v) => onSetting('aliases', v)}
        />
      </Field>
      <Field
        label={t('form.argsPattern')}
        hint={t('form.argsPatternHint')}
        help={{ anchor: 'patterns', tip: t('help.patterns') }}
      >
        <DraftText
          className="vs-action-args-pattern"
          value={str(s.argsPattern)}
          placeholder="^@?(?<target>\w+)$"
          onCommit={(v) => onSetting('argsPattern', v)}
        />
      </Field>
      <AccountField value={s.account} onSetting={onSetting} />
    </div>
  );
}

function ChatMessageTrigger({ settings: s, onSetting }: PartFormProps) {
  const { t } = useTranslation('actions');
  return (
    <div style={column}>
      <Field
        label={t('form.pattern')}
        hint={t('form.patternHint')}
        help={{ anchor: 'patterns', tip: t('help.patterns') }}
      >
        <DraftText
          className="vs-action-pattern"
          value={str(s.pattern)}
          placeholder={'"(?<quote>.+)" - (?<who>.+)'}
          onCommit={(v) => onSetting('pattern', v)}
        />
      </Field>
      <AccountField value={s.account} onSetting={onSetting} />
    </div>
  );
}

function KeywordsField({ settings, onSetting }: PartFormProps) {
  const { t } = useTranslation('actions');
  return (
    <Field label={t('form.keywords')} hint={t('form.keywordsHint')}>
      <DraftText
        className="vs-action-keywords"
        value={str(settings.keywords)}
        placeholder="LUL, KEKW"
        onCommit={(v) => onSetting('keywords', v)}
      />
    </Field>
  );
}

function ChatKeywordTrigger(props: PartFormProps) {
  return (
    <div style={column}>
      <KeywordsField {...props} />
      <AccountField
        value={props.settings.account}
        onSetting={props.onSetting}
      />
    </div>
  );
}

function KeywordComboTrigger(props: PartFormProps) {
  const { t } = useTranslation('actions');
  const { settings: s, onSetting } = props;
  const mode = s.mode === 'timeout' ? 'timeout' : 'threshold';
  return (
    <div style={column}>
      <KeywordsField {...props} />
      <Field
        label={t('form.mode')}
        hint={t(`comboMode.${mode}Hint`)}
        help={{ anchor: 'value-shape', tip: t('help.shape') }}
      >
        <select
          className="vs-action-combo-mode"
          value={mode}
          onChange={(e) => onSetting('mode', e.target.value)}
          style={inputStyle}
        >
          {COMBO_MODES.map((m) => (
            <option key={m} value={m}>
              {t(`comboMode.${m}`)}
            </option>
          ))}
        </select>
      </Field>
      <Field
        label={t('form.threshold')}
        help={{ anchor: 'keyword_combo', tip: t('help.combo') }}
      >
        <DraftNumber
          className="vs-action-threshold"
          value={num(s.threshold, 5)}
          min={1}
          step={1}
          onCommit={(v) => onSetting('threshold', v)}
        />
        <span>{t('form.within')}</span>
        <DraftNumber
          className="vs-action-window"
          value={num(s.window, 10)}
          min={0}
          onCommit={(v) => onSetting('window', v)}
        />
        <span>{t('form.seconds')}</span>
      </Field>
      <Field label="">
        <SettingCheck
          className="vs-action-unique"
          checked={s.uniqueChatters !== false}
          label={t('form.uniqueChatters')}
          onChange={(v) => onSetting('uniqueChatters', v)}
        />
      </Field>
      <TemplateField label={t('form.endMessage')} placeholders="${count}">
        <DraftText
          className="vs-action-end-message"
          value={str(s.endMessage)}
          onCommit={(v) => onSetting('endMessage', v)}
        />
      </TemplateField>
      <AccountField value={s.account} onSetting={onSetting} />
    </div>
  );
}

function RedemptionTrigger({ settings: s, onSetting }: PartFormProps) {
  const { t } = useTranslation('actions');
  return (
    <div style={column}>
      <Field label={t('form.reward')} hint={t('form.rewardHint')}>
        <DraftText
          className="vs-action-reward"
          value={str(s.reward)}
          onCommit={(v) => onSetting('reward', v)}
        />
      </Field>
      <Field label="">
        <SettingCheck
          className="vs-action-mark-complete"
          checked={s.markComplete === true}
          label={t('form.markComplete')}
          onChange={(v) => onSetting('markComplete', v)}
        />
      </Field>
      <AccountField value={s.account} onSetting={onSetting} />
    </div>
  );
}

function RaidTrigger({ settings: s, onSetting }: PartFormProps) {
  return <AccountField value={s.account} onSetting={onSetting} />;
}

function NamedTriggerTrigger({ settings: s, onSetting }: PartFormProps) {
  const { t } = useTranslation('actions');
  const triggers = useTriggerNames();
  return (
    <Field
      label={t('form.triggerName')}
      hint={t('form.triggerNameHint')}
      help={{ anchor: 'named_trigger', tip: t('help.namedTrigger') }}
    >
      <DraftText
        className="vs-action-trigger-name"
        value={str(s.name)}
        suggestions={triggers}
        onCommit={(v) => onSetting('name', v)}
      />
    </Field>
  );
}

/** Hand-written forms of the built-in triggers; plugin triggers declare a form. */
export const TRIGGER_FORMS: Record<string, (p: PartFormProps) => JSX.Element> =
  {
    hotkey: HotkeyTrigger,
    chat_command: ChatCommandTrigger,
    chat_message: ChatMessageTrigger,
    chat_keyword: ChatKeywordTrigger,
    keyword_combo: KeywordComboTrigger,
    redemption: RedemptionTrigger,
    raid: RaidTrigger,
    named_trigger: NamedTriggerTrigger,
  };

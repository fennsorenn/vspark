/**
 * Form fields shared by the Action kinds' settings forms (account, rank,
 * cooldown, counter, template). Every field writes one settings path
 * through `onSetting` (the row decides whether that is a value write or a
 * confirmed rebuild). The draft input primitives live in `draftInputs.tsx`.
 */
import { COOLDOWN_SCOPE, useVariableNames } from '../../../mesh/names';
import type { CSSProperties, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CHAT_RANKS } from '@vspark/shared/actions';
import { useCatalogStore } from '../../../store/catalogStore';
import { HelpButton } from '../../../help/HelpButton';
import { inputStyle, labelStyle } from './styles';
import { SettingCheck, DraftNumber, DraftText } from './draftInputs';

/** Set a setting; `{ preview: true }` is an in-flight value (a colour being
 *  dragged): shown to everyone, not committed, no undo step. */
export type OnSetting = (
  path: string,
  value: unknown,
  opts?: { preview?: boolean }
) => void;

export const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const hintStyle: CSSProperties = { fontSize: 9, color: '#666', marginLeft: 56 };

/** A labelled row: label, control(s), optional help button; optional hint
 *  line underneath. */
export function Field({
  label,
  children,
  hint,
  help,
  extra,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
  help?: { anchor: string; tip: string };
  /** Shown after the control (a plugin field's status circle / buttons). */
  extra?: ReactNode;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <label style={labelStyle}>
        <span style={{ minWidth: 52 }}>{label}</span>
        {children}
        {extra}
        {help && (
          <HelpButton
            topic="actions"
            anchor={help.anchor}
            tip={help.tip}
            size={11}
          />
        )}
      </label>
      {hint && <div style={hintStyle}>{hint}</div>}
    </div>
  );
}

/** The overlive account the action listens and replies on; empty = the
 *  project's default account. */
export function AccountField({
  value,
  onSetting,
}: {
  value: unknown;
  onSetting: OnSetting;
}) {
  const { t } = useTranslation('actions');
  const accounts = useCatalogStore((s) => s.overliveAccounts);
  const current = typeof value === 'string' ? value : '';
  const known = !current || accounts.some((a) => a.id === current);
  return (
    <Field
      label={t('form.account')}
      help={{ anchor: 'account', tip: t('help.account') }}
    >
      <select
        className="vs-action-account"
        value={current}
        onChange={(e) => onSetting('account', e.target.value)}
        style={{ ...inputStyle, maxWidth: 180 }}
      >
        <option value="">{t('form.defaultAccount')}</option>
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.label}
          </option>
        ))}
        {!known && <option value={current}>{t('form.missingAccount')}</option>}
      </select>
    </Field>
  );
}

export function RankField({
  value,
  onSetting,
}: {
  value: unknown;
  onSetting: OnSetting;
}) {
  const { t } = useTranslation('actions');
  return (
    <Field label={t('form.minRank')}>
      <select
        className="vs-action-min-rank"
        value={typeof value === 'string' ? value : 'everyone'}
        onChange={(e) => onSetting('minRank', e.target.value)}
        style={inputStyle}
      >
        {CHAT_RANKS.map((r) => (
          <option key={r} value={r}>
            {t(`rank.${r}`)}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function CooldownField({
  value,
  onSetting,
}: {
  value: unknown;
  onSetting: OnSetting;
}) {
  const { t } = useTranslation('actions');
  const cooldownGroups = useVariableNames(COOLDOWN_SCOPE);
  const cd = isObj(value) ? value : {};
  return (
    <Field
      label={t('form.cooldown')}
      help={{ anchor: 'cooldown', tip: t('help.cooldown') }}
    >
      <DraftNumber
        className="vs-action-cooldown-seconds"
        value={typeof cd.seconds === 'number' ? cd.seconds : 0}
        min={0}
        onCommit={(v) => onSetting('cooldown.seconds', v)}
      />
      <span>{t('form.seconds')}</span>
      <DraftText
        className="vs-action-cooldown-group"
        value={typeof cd.group === 'string' ? cd.group : ''}
        placeholder={t('form.cooldownGroup')}
        width={90}
        suggestions={cooldownGroups}
        onCommit={(v) => onSetting('cooldown.group', v)}
      />
    </Field>
  );
}

export function CounterField({
  value,
  onSetting,
  perUserAvailable = false,
}: {
  value: unknown;
  onSetting: OnSetting;
  /** The trigger knows the chatter, so the count can be kept per chatter. */
  perUserAvailable?: boolean;
}) {
  const { t } = useTranslation('actions');
  const sharedNames = useVariableNames('');
  const c = isObj(value) ? value : {};
  const enabled = c.enabled === true;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <Field
        label={t('form.counter')}
        help={{ anchor: 'counter', tip: t('help.counter') }}
      >
        <SettingCheck
          className="vs-action-counter-enabled"
          checked={enabled}
          label={t('form.counterEnabled')}
          onChange={(v) => onSetting('counter.enabled', v)}
        />
      </Field>
      {enabled && (
        <>
          <Field label="" hint={t('form.counterNameHint')}>
            <DraftText
              className="vs-action-counter-name"
              value={typeof c.name === 'string' ? c.name : ''}
              placeholder={t('form.counterName')}
              suggestions={sharedNames}
              onCommit={(v) => onSetting('counter.name', v)}
            />
          </Field>
          <Field label="">
            <span>{t('form.counterStep')}</span>
            <DraftNumber
              className="vs-action-counter-step"
              value={typeof c.step === 'number' ? c.step : 1}
              onCommit={(v) => onSetting('counter.step', v)}
            />
            <SettingCheck
              className="vs-action-counter-persistent"
              checked={c.persistent !== false}
              label={t('form.counterPersistent')}
              onChange={(v) => onSetting('counter.persistent', v)}
            />
          </Field>
          {perUserAvailable && (
            <Field label="" hint={t('form.counterPerUserHint')}>
              <SettingCheck
                className="vs-action-counter-per-user"
                checked={c.perUser === true}
                label={t('form.counterPerUser')}
                onChange={(v) => onSetting('counter.perUser', v)}
              />
            </Field>
          )}
        </>
      )}
    </div>
  );
}

/** A reply / message template field: the input (passed as `children`, so its
 *  `vs-` handle is written at the call site) with the placeholders it offers
 *  as a hint. */
export function TemplateField({
  label,
  placeholders,
  children,
}: {
  label: string;
  placeholders: string;
  children: ReactNode;
}) {
  const { t } = useTranslation('actions');
  return (
    <Field
      label={label}
      hint={t('form.placeholders', { list: placeholders })}
      help={{ anchor: 'placeholders', tip: t('help.placeholders') }}
    >
      {children}
    </Field>
  );
}

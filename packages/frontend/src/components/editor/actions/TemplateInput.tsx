/**
 * A template (or expression) field: commits on blur / Enter like the other
 * draft inputs; below it, the placeholders it can use (click to insert) and
 * the ones it uses that nothing fills. What is available comes from a
 * vocabulary: the action's trigger (step inputs) or a form field's declared
 * placeholder list (plugin reply texts — filled by the plugin's own node).
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  availablePlaceholders,
  placeholderStatus,
  templatePlaceholders,
  type ActionSettings,
  type PlaceholderStatus,
} from '@vspark/shared/actions';
import { inputStyle } from './styles';

const chip = {
  fontSize: 10,
  padding: '0 4px',
  borderRadius: 3,
  border: '1px solid #335',
  background: '#181828',
  cursor: 'pointer',
} as const;

/** The placeholders a template may use, and whether a name is filled. */
export interface PlaceholderVocab {
  /** `known: false` — a record: any `name.key` may be filled. */
  available: { name: string; known: boolean }[];
  status(name: string): PlaceholderStatus;
  /** i18n key of the "not filled" line (`{{list}}`). */
  missingKey: string;
}

/** What the action's trigger provides (step inputs). */
export const triggerVocab = (
  trigger: ActionSettings | null
): PlaceholderVocab => ({
  available: availablePlaceholders(trigger),
  status: (name) => placeholderStatus(trigger, name),
  missingKey: 'editor.placeholderMissing',
});

/** A declared list (a plugin form field's `placeholders`). */
export const listVocab = (names: readonly string[]): PlaceholderVocab => ({
  available: names.map((name) => ({ name, known: true })),
  status: (name) => (names.includes(name) ? 'ok' : 'missing'),
  missingKey: 'editor.placeholderUnknown',
});

export function TemplateInput({
  className,
  value,
  vocab,
  onCommit,
  placeholder,
}: {
  className: string;
  value: string;
  vocab: PlaceholderVocab;
  onCommit: (v: string) => void;
  placeholder?: string;
}) {
  const { t } = useTranslation('actions');
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = (v = draft) => {
    if (v !== value) onCommit(v);
  };
  const used = templatePlaceholders(draft);
  const missing = used.filter((p) => vocab.status(p) === 'missing');
  const maybe = used.filter((p) => vocab.status(p) === 'maybe');
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 3,
        flex: 1,
        minWidth: 0,
      }}
    >
      <input
        type="text"
        className={className}
        value={draft}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => commit()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') setDraft(value);
        }}
        style={{
          ...inputStyle,
          borderColor: missing.length ? '#c66' : undefined,
        }}
      />
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 3,
          alignItems: 'center',
        }}
      >
        {vocab.available.map((p) => (
          <button
            key={p.name}
            type="button"
            className="vs-action-placeholder"
            title={
              p.known
                ? undefined
                : t('editor.placeholderRecord', { name: p.name })
            }
            style={{ ...chip, color: p.known ? '#8ab4e8' : '#9a9ab0' }}
            onClick={() => {
              const next = `${draft}\${${p.known ? p.name : `${p.name}.`}}`;
              setDraft(next);
              if (p.known) commit(next);
            }}
          >
            {'${' + p.name + (p.known ? '' : '.…') + '}'}
          </button>
        ))}
      </div>
      {missing.length > 0 && (
        <div
          className="vs-action-placeholder-missing"
          style={{ fontSize: 10, color: '#e88' }}
        >
          {t(vocab.missingKey, {
            list: missing.map((p) => '${' + p + '}').join(' '),
          })}
        </div>
      )}
      {maybe.length > 0 && (
        <div style={{ fontSize: 10, color: '#9a9ab0' }}>
          {t('editor.placeholderMaybe', {
            list: maybe.map((p) => '${' + p + '}').join(' '),
          })}
        </div>
      )}
    </div>
  );
}

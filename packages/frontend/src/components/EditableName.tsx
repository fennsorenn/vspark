/**
 * A name that is edited where it is shown: plain text until `editing`, then a
 * text field in its place with the text selected. Enter or leaving the field
 * saves, Escape keeps the old name. An empty or unchanged name saves nothing.
 *
 * Keys typed into the field stay in it: Delete, Ctrl+C or Escape must not
 * reach the editor's shortcuts or close the window around it.
 */
import { useEffect, useRef } from 'react';
import type { CSSProperties, MouseEvent } from 'react';

interface Props {
  value: string;
  editing: boolean;
  /** Called with the trimmed new name, only when it is non-empty and differs. */
  onCommit: (name: string) => void;
  /** Editing ended (saved or cancelled). */
  onDone: () => void;
  /** Accessible name of the field, e.g. "Scene name". */
  ariaLabel: string;
  /** `vs-` handle of the field. */
  inputClassName?: string;
  /** Class of the text while not editing. */
  className?: string;
  /** Text style; the field takes the same font so the row doesn't jump. */
  style?: CSSProperties;
  /** Click on the text (not editing): rows use it to start editing. */
  onTextClick?: (e: MouseEvent<HTMLSpanElement>) => void;
  title?: string;
  /** Several lines (a description): Enter adds a line, Ctrl+Enter saves. */
  multiline?: boolean;
  placeholder?: string;
  /** Shown instead of an empty value while not editing. */
  emptyText?: string;
}

const fieldStyle: CSSProperties = {
  font: 'inherit',
  color: '#e0e0e0',
  background: '#111',
  border: '1px solid #4a6a9a',
  borderRadius: 3,
  padding: '0 4px',
  margin: '-1px 0',
  outline: 'none',
  width: '100%',
  minWidth: 0,
  boxSizing: 'border-box',
};

export function EditableName({
  value,
  editing,
  onCommit,
  onDone,
  ariaLabel,
  inputClassName,
  className,
  style,
  onTextClick,
  title,
  multiline,
  placeholder,
  emptyText,
}: Props) {
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  // Enter saves and then the field unmounts, which blurs it: save once.
  const finished = useRef(false);

  useEffect(() => {
    if (!editing) return;
    finished.current = false;
    const el = ref.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.select();
  }, [editing]);

  const finish = (save: boolean) => {
    if (finished.current) return;
    finished.current = true;
    const next = (ref.current?.value ?? '').trim();
    if (save && next !== value.trim() && (next || multiline)) onCommit(next);
    onDone();
  };

  if (!editing) {
    const empty = !value && emptyText;
    return (
      <span
        className={className}
        style={empty ? { ...style, color: '#666', fontStyle: 'italic' } : style}
        onClick={onTextClick}
        title={title}
      >
        {empty ? emptyText : value}
      </span>
    );
  }

  const common = {
    ref,
    defaultValue: value,
    'aria-label': ariaLabel,
    placeholder,
    className: inputClassName,
    onBlur: () => finish(true),
    onClick: (e: MouseEvent) => e.stopPropagation(),
    onDoubleClick: (e: MouseEvent) => e.stopPropagation(),
    onKeyDown: (e: React.KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        finish(false);
      } else if (e.key === 'Enter' && (!multiline || e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        finish(true);
      }
    },
  };
  return multiline ? (
    <textarea
      {...common}
      rows={3}
      style={{ ...style, ...fieldStyle, resize: 'vertical', padding: 4 }}
    />
  ) : (
    <input {...common} style={{ ...style, ...fieldStyle }} />
  );
}

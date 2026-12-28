import type { CSSProperties, ReactNode } from 'react';
import './ui.css';

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  /** Visible label next to the switch. Without one, pass `aria-label`. */
  label?: ReactNode;
  /** Put the label before the switch instead of after it. */
  labelFirst?: boolean;
  'aria-label'?: string;
  title?: string;
  /** Class for the input itself (e.g. a `vs-` test handle). */
  className?: string;
  style?: CSSProperties;
}

/** An on/off switch. It is a native checkbox with `role="switch"` (drawn as a
 *  track with a knob by ui.css), so `.checked`, `.click()` and the keyboard
 *  behave exactly like a checkbox. Controlled: it shows `checked` and reports
 *  the next state through `onChange`. */
export function Switch({
  checked,
  onChange,
  disabled,
  label,
  labelFirst,
  'aria-label': ariaLabel,
  title,
  className,
  style,
}: SwitchProps) {
  const input = (
    <input
      type="checkbox"
      role="switch"
      className={`ui-switch${className ? ` ${className}` : ''}`}
      checked={checked}
      aria-checked={checked}
      disabled={disabled}
      aria-label={ariaLabel}
      title={label ? undefined : title}
      onChange={(e) => onChange(e.target.checked)}
      // Rows that select on click shouldn't also select when only the
      // switch was toggled.
      onClick={(e) => e.stopPropagation()}
    />
  );
  if (label == null) {
    return style ? <span style={style}>{input}</span> : input;
  }
  return (
    <label
      className={`ui-switch-label${disabled ? ' ui-disabled' : ''}`}
      title={title}
      style={style}
      onClick={(e) => e.stopPropagation()}
    >
      {labelFirst && <span>{label}</span>}
      {input}
      {!labelFirst && <span>{label}</span>}
    </label>
  );
}

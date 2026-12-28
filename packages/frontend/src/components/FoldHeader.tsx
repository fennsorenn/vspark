import { useId } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { useFold } from '../lib/folds';
import './ui.css';

interface FoldHeaderProps {
  title: ReactNode;
  open: boolean;
  onToggle: () => void;
  /** Shown after the title in brackets, e.g. the number of items inside. */
  count?: number;
  /** A short note after the title (e.g. the current choice inside), shown
   *  while the section is closed. */
  summary?: ReactNode;
  /** `section` (default): a panel section header, upper case with a top
   *  rule. `group`: a lighter sub-group header inside a section. */
  variant?: 'section' | 'group';
  /** A HelpButton or similar, placed after the title, outside the toggle. */
  help?: ReactNode;
  /** A control on the right (e.g. a MenuButton or "+ Add"), outside the toggle. */
  action?: ReactNode;
  /** id of the element the header opens and closes (`aria-controls`). */
  controls?: string;
  /** Class for the toggle button (e.g. a `vs-` test handle). */
  className?: string;
  style?: CSSProperties;
}

/** A section header: a `<button aria-expanded>` with a caret, the title and an
 *  optional count, plus help and action slots that sit beside the button
 *  (not inside it), so clicking them never folds the section. Controlled;
 *  see `FoldSection` for one that remembers its state. */
export function FoldHeader({
  title,
  open,
  onToggle,
  count,
  summary,
  variant = 'section',
  help,
  action,
  controls,
  className,
  style,
}: FoldHeaderProps) {
  return (
    <div
      className={variant === 'group' ? 'ui-fold ui-fold-group' : 'ui-fold'}
      style={style}
    >
      <button
        type="button"
        className={`ui-fold-btn${className ? ` ${className}` : ''}`}
        aria-expanded={open}
        aria-controls={controls}
        onClick={onToggle}
      >
        <span className="ui-fold-caret" aria-hidden="true">
          ▶
        </span>
        <span>{title}</span>
        {count != null && <span className="ui-fold-count">({count})</span>}
        {summary != null && !open && (
          <span className="ui-fold-summary">{summary}</span>
        )}
      </button>
      {help}
      {action}
    </div>
  );
}

interface FoldSectionProps extends Omit<
  FoldHeaderProps,
  'open' | 'onToggle' | 'controls'
> {
  /** The key its open / closed state is remembered under (lib/folds.ts). */
  fold: string;
  defaultOpen?: boolean;
  children: ReactNode;
}

/** A FoldHeader with its body. Open / closed is remembered per `fold` in this
 *  browser (lib/folds.ts); the body is not rendered while closed. */
export function FoldSection({
  fold,
  defaultOpen = false,
  children,
  ...header
}: FoldSectionProps) {
  const [open, setOpen] = useFold(`section:${fold}`, defaultOpen);
  const bodyId = useId();
  return (
    <>
      <FoldHeader
        {...header}
        open={open}
        onToggle={() => setOpen((o) => !o)}
        controls={open ? bodyId : undefined}
      />
      {open && <div id={bodyId}>{children}</div>}
    </>
  );
}

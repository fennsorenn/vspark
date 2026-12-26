/**
 * A button that copies `text` to the clipboard and says so: for a moment it
 * shows ✓ (copied) or ✕ (the browser refused), with a matching tooltip.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';

type CopyState = 'idle' | 'copied' | 'failed';

export function CopyButton({
  text,
  className,
  label,
  title,
  style,
}: {
  text: string;
  /** The `vs-` handle. */
  className: string;
  /** Shown when idle; defaults to ⎘. */
  label?: string;
  /** Tooltip and accessible name when idle; defaults to "Copy". Make it
   *  specific ("Copy the redirect URL") when other Copy buttons are near, and
   *  keep the visible label's words in it. */
  title?: string;
  style?: CSSProperties;
}) {
  const { t } = useTranslation('common');
  const [state, setState] = useState<CopyState>('idle');
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);

  const settle = (next: CopyState) => {
    setState(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState('idle'), 1500);
  };
  const copy = () => {
    const write = navigator.clipboard?.writeText(text);
    if (!write) return settle('failed');
    write.then(
      () => settle('copied'),
      () => settle('failed')
    );
  };

  const name =
    state === 'copied'
      ? t('actions.copied')
      : state === 'failed'
        ? t('actions.copyFailed')
        : (title ?? t('actions.copy'));
  return (
    <button
      type="button"
      className={className}
      onClick={copy}
      title={name}
      aria-label={name}
      style={{
        ...style,
        ...(state === 'copied' ? { color: '#7fd17f' } : {}),
        ...(state === 'failed' ? { color: '#e88' } : {}),
      }}
    >
      {state === 'copied'
        ? label
          ? `✓ ${t('actions.copied')}`
          : '✓'
        : state === 'failed'
          ? '✕'
          : (label ?? '⎘')}
    </button>
  );
}

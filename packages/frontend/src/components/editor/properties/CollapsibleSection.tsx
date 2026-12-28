import type React from 'react';
import { useFold } from '../../../lib/folds';
import { sectionHeader } from './styles';

/** A section header that toggles its children open/closed. Reuses the flat
 *  `sectionHeader` look with a disclosure caret. Open / closed is remembered
 *  per `fold` (lib/folds.ts), the same for every node. */
export function CollapsibleSection({
  fold,
  title,
  count,
  defaultCollapsed = true,
  extra,
  children,
}: {
  /** The key its open / closed state is remembered under. */
  fold: string;
  title: string;
  count?: number;
  defaultCollapsed?: boolean;
  /** Optional node rendered after the title (e.g. a HelpButton). It receives
   *  a stopPropagation wrapper so clicks don't toggle open/closed. */
  extra?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useFold(`section:${fold}`, !defaultCollapsed);
  return (
    <>
      <div
        onClick={() => setOpen((o) => !o)}
        style={{
          ...sectionHeader,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          cursor: 'pointer',
          userSelect: 'none',
        }}
      >
        <span
          style={{
            fontSize: 9,
            color: '#666',
            display: 'inline-block',
            transform: open ? 'rotate(90deg)' : 'none',
            transition: 'transform 120ms',
          }}
        >
          ▶
        </span>
        <span>
          {title}
          {count != null ? ` (${count})` : ''}
        </span>
        {extra && (
          <span
            onClick={(e) => e.stopPropagation()}
            style={{ display: 'inline-flex', alignItems: 'center' }}
          >
            {extra}
          </span>
        )}
      </div>
      {open && children}
    </>
  );
}

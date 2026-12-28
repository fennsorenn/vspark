import type { ReactNode } from 'react';

/** A small heading for a group of rows inside a Properties section (e.g.
 *  "Idle animation" or "Motion filter"), with an optional count and help. */
export function SubHeading({
  children,
  count,
  help,
}: {
  children: ReactNode;
  count?: number;
  help?: ReactNode;
}) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        fontSize: 11,
        color: '#8a8a8a',
        paddingTop: 6,
      }}
    >
      <span>
        {children}
        {count != null && ` (${count})`}
      </span>
      {help}
    </div>
  );
}

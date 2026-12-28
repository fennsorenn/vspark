import type { CSSProperties, ReactNode } from 'react';
import '../../ui.css';

/** Width of the label column of the avatar and behavior panels (wide enough
 *  for the German labels). */
export const LABEL_COL = 104;
const GAP = 8;

export const labelStyle: CSSProperties = {
  fontSize: 12,
  color: '#b0b0b0',
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  minWidth: 0,
  overflowWrap: 'anywhere',
  lineHeight: 1.25,
};

/** One row of a label column: the label (and optional help) on the left,
 *  the control on the right. */
export function LabelRow({
  label,
  help,
  title,
  className,
  children,
}: {
  label?: ReactNode;
  help?: ReactNode;
  /** Tooltip for the whole row. */
  title?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={className}
      title={title}
      style={{
        display: 'grid',
        gridTemplateColumns: `${LABEL_COL}px minmax(0, 1fr)`,
        alignItems: 'center',
        gap: GAP,
        minHeight: 24,
      }}
    >
      <span style={labelStyle}>
        {label}
        {help}
      </span>
      {/* ui-label-row-ctl lets the controls shrink to the column instead of
          widening the panel (an input's natural width is wider). */}
      <div
        className="ui-label-row-ctl"
        style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: 6 }}
      >
        {children}
      </div>
    </div>
  );
}

/** Content lined up with the control column of the rows above (hints,
 *  chips, links under a field). */
export function UnderControl({
  children,
  style,
}: {
  children: ReactNode;
  style?: CSSProperties;
}) {
  return (
    <div style={{ paddingLeft: LABEL_COL + GAP, minWidth: 0, ...style }}>
      {children}
    </div>
  );
}

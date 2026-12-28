import type { CSSProperties, ReactNode } from 'react';
import { FoldSection } from '../../FoldHeader';

/** One section of the Properties panel: the shared folding header
 *  (components/FoldHeader.tsx), drawn edge to edge across the panel's
 *  padding, with its body below. Open / closed is remembered per `fold` under
 *  `section:<fold>` (lib/folds.ts), the same for every node. The toggle gets
 *  the `vs-section-<fold>` handle (dots become dashes). */
export function PropSection({
  fold,
  title,
  count,
  help,
  action,
  defaultOpen = true,
  bodyStyle,
  children,
}: {
  fold: string;
  title: ReactNode;
  count?: number;
  help?: ReactNode;
  action?: ReactNode;
  defaultOpen?: boolean;
  /** Style of the body wrapper (a column with a small gap by default). */
  bodyStyle?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <FoldSection
      fold={fold}
      title={title}
      count={count}
      help={help}
      action={action}
      defaultOpen={defaultOpen}
      className={`vs-section-${fold.replace(/[^a-zA-Z0-9]+/g, '-')}`}
      style={{ margin: '8px -14px 4px' }}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          paddingBottom: 8,
          ...bodyStyle,
        }}
      >
        {children}
      </div>
    </FoldSection>
  );
}

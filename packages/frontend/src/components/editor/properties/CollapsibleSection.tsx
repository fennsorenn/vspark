import type React from 'react';
import { PropSection } from './PropSection';

/** A folding section with the shared, accessible header (PropSection),
 *  open / closed remembered per `fold` (lib/folds.ts), the same for every
 *  node. Kept for the behavior panels' sections; its body is laid out as
 *  before (plain block). */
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
  /** Optional node rendered after the title (e.g. a HelpButton), outside
   *  the toggle so clicking it doesn't fold the section. */
  extra?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <PropSection
      fold={fold}
      title={title}
      count={count}
      defaultOpen={!defaultCollapsed}
      help={extra}
      bodyStyle={{ display: 'block', paddingBottom: 4 }}
    >
      {children}
    </PropSection>
  );
}

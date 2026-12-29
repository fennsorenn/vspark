/**
 * The clip and logic icons on a tree row (stage and compose trees): shown
 * while the row's element has track clips or logic graphs, with the count in
 * the tooltip. A click opens where they are listed — the row decides where
 * (`onOpen`). The counts come from one per-tree `useOwnedCounts` map, not a
 * subscription per row.
 */
import { Clapperboard, Workflow } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { OwnedCounts } from '../../mesh/hooks';

export type OwnedSection = 'clips' | 'logic';

/** The width the badges take after a name (16px each, 1px gap, plus the
 *  row's 4px gap), for the row's `--sg-badges-w` (sceneGraph.css). */
export function ownedBadgesWidth(counts: OwnedCounts | undefined): string {
  const n = (counts?.clips ? 1 : 0) + (counts?.logic ? 1 : 0);
  return n ? `${n * 17 + 4}px` : '0px';
}

export function OwnedBadges({
  counts,
  onOpen,
}: {
  counts: OwnedCounts | undefined;
  onOpen: (section: OwnedSection) => void;
}) {
  const { t } = useTranslation('sceneGraph');
  if (!counts || (!counts.clips && !counts.logic)) return null;
  const badge = (section: OwnedSection, count: number) => {
    const label = t(section === 'clips' ? 'owned.clips' : 'owned.logic', {
      count,
    });
    const Icon = section === 'clips' ? Clapperboard : Workflow;
    return (
      <button
        type="button"
        className={`vs-row-${section}-badge sg-badge`}
        title={label}
        aria-label={label}
        onClick={(e) => {
          e.stopPropagation();
          onOpen(section);
        }}
      >
        <Icon size={11} aria-hidden />
      </button>
    );
  };
  return (
    <span className="sg-badges">
      {counts.clips > 0 && badge('clips', counts.clips)}
      {counts.logic > 0 && badge('logic', counts.logic)}
    </span>
  );
}

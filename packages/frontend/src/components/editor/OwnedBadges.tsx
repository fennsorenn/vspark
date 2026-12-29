/**
 * The clip and logic counts of a tree row (stage and compose trees). An
 * unselected row shows them compactly as icons after its name (`OwnedBadges`,
 * only while it has track clips or logic graphs; the count is in the
 * tooltip); the selected row spells them out on a line of its own
 * (`OwnedLinks`, "1 clip · no logic"). A click opens where they are listed — the row decides where
 * (`onOpen`). The counts come from one per-tree `useOwnedCounts` map, not a
 * subscription per row.
 */
import { Clapperboard, Workflow } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { OwnedCounts } from '../../mesh/ownedCounts';

export type OwnedSection = 'clips' | 'logic';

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

/** "1 clip · no logic" on its own line under the selected row: each part a
 *  link that opens where they are listed. One line; what doesn't fit is cut
 *  off. `classPrefix` names the handles: `<prefix>-clips-link`,
 *  `<prefix>-logic-link`. */
export function OwnedLinks({
  counts,
  onOpen,
  classPrefix,
  title,
  style,
}: {
  counts: OwnedCounts | undefined;
  onOpen: (section: OwnedSection) => void;
  classPrefix: string;
  /** Tooltip of the links: where they lead. */
  title: string;
  style?: React.CSSProperties;
}) {
  const { t } = useTranslation('compose');
  const link = (section: OwnedSection, label: string) => (
    <button
      type="button"
      className={`${classPrefix}-${section}-link cl-link`}
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        onOpen(section);
      }}
    >
      {label}
    </button>
  );
  return (
    <span
      className="cl-links-line"
      style={{
        display: 'flex',
        flexWrap: 'nowrap',
        overflow: 'hidden',
        whiteSpace: 'nowrap',
        alignItems: 'baseline',
        columnGap: 4,
        fontSize: 11,
        color: '#b8cdea',
        ...style,
      }}
    >
      {link(
        'clips',
        t('compose:tree.clipCount', { count: counts?.clips ?? 0 })
      )}
      <span aria-hidden="true">·</span>
      {link(
        'logic',
        t('compose:tree.logicCount', { count: counts?.logic ?? 0 })
      )}
    </span>
  );
}

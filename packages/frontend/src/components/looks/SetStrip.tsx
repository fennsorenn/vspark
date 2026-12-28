/**
 * A colour set drawn as a one-row strip of its palette colours (ux-layout
 * plan, LOOKS-8): in a colour set chooser's button and its tiles. A set
 * following a plugin's picture shows the colours it has right now; a
 * dynamic set carries a small "Dynamic" tag (user decision 2026-12-22).
 */
import { useTranslation } from 'react-i18next';
import type { Look } from '@vspark/shared/looks';
import { PALETTE } from './ColourSetEditor';
import { useSetThumbnailColours } from './colourSets';

export function SetStrip({
  look,
  width,
  height,
  tag = true,
}: {
  look: Look;
  width: number;
  height: number;
  /** Show the "Dynamic" tag on a dynamic set (left out where it does not
   *  fit; the tooltip still says it). */
  tag?: boolean;
}) {
  const { t } = useTranslation('looks');
  const { colours, dynamic } = useSetThumbnailColours(look);
  return (
    <span
      aria-hidden
      className="vs-set-strip"
      style={{
        position: 'relative',
        display: 'inline-flex',
        width,
        height,
        flexShrink: 0,
        borderRadius: 3,
        overflow: 'hidden',
        border: '1px solid #3a3a3a',
        boxSizing: 'border-box',
        background: colours.backdrop ?? 'transparent',
      }}
    >
      {PALETTE.map((k) => (
        <span
          key={k}
          data-colour={k}
          style={{ flex: 1, background: colours[k] ?? 'transparent' }}
        />
      ))}
      {dynamic && tag && (
        <span
          style={{
            position: 'absolute',
            right: 2,
            top: '50%',
            transform: 'translateY(-50%)',
            padding: '0 4px',
            borderRadius: 999,
            background: 'rgba(0, 0, 0, 0.72)',
            color: '#fff',
            font: '600 9px/14px system-ui, sans-serif',
          }}
        >
          {t('colourSet.modes.dynamic')}
        </span>
      )}
    </span>
  );
}

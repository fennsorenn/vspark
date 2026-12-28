/**
 * The canvas legend (plan ux-layout-b-bundles B16, LOGIC-10): what a wire's
 * shape and colour mean, the glow, and the two states of an input. Sits
 * bottom-left beside the zoom controls; folds, and remembers that (decision
 * 46). Shapes match the handles (SignalNodeCard PortRow): a moment is a
 * filled square on a solid wire, a value a hollow diamond on a dashed wire
 * (decision 44 keeps the diamonds).
 */
import { useTranslation } from 'react-i18next';
import { Panel } from '@xyflow/react';
import { SIGNAL_TYPE_COLORS } from '@vspark/shared/signal';
import { useFold } from '../../../lib/folds';
import { HelpButton } from '../../../help/HelpButton';

/** The common types the legend names; the rest are counted. */
export const LEGEND_TYPES = [
  'Trigger',
  'String',
  'Float',
  'Bool',
  'Account',
  'ComposeLayer',
  'SceneNode',
  'SpawnRef',
] as const;

const OTHER_TYPES = (
  Object.keys(SIGNAL_TYPE_COLORS) as (keyof typeof SIGNAL_TYPE_COLORS)[]
).filter(
  (k) => k !== 'Any' && !(LEGEND_TYPES as readonly string[]).includes(k)
);

function Wire({ value }: { value: boolean }) {
  const c = '#aaa';
  return (
    <svg width={44} height={12} aria-hidden style={{ flexShrink: 0 }}>
      <line
        x1={2}
        y1={6}
        x2={34}
        y2={6}
        stroke={c}
        strokeWidth={value ? 1.5 : 2}
        strokeDasharray={value ? '4 3' : undefined}
      />
      {value ? (
        <rect
          x={36}
          y={2.5}
          width={6}
          height={6}
          fill="none"
          stroke={c}
          strokeWidth={1.5}
          transform="rotate(45 39 5.5)"
        />
      ) : (
        <rect x={35} y={2} width={8} height={8} rx={1.5} fill={c} />
      )}
    </svg>
  );
}

const rowStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
};

export function GraphLegend() {
  const { t } = useTranslation('signalGraph');
  const [open, setOpen] = useFold('logic.legend', true);
  return (
    <Panel position="bottom-left" style={{ marginLeft: 56 }}>
      <div
        className="vs-logic-legend nodrag nopan"
        style={{
          background: '#141420ee',
          border: '1px solid #2a2a4a',
          borderRadius: 6,
          fontSize: 11,
          color: '#aaa',
          maxWidth: 340,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', paddingRight: 6 }}>
          <button
            type="button"
            className="vs-logic-legend-toggle"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              flex: 1,
              background: 'none',
              border: 'none',
              color: '#999',
              cursor: 'pointer',
              fontSize: 11,
              fontWeight: 600,
              padding: '5px 10px',
              textAlign: 'left',
            }}
          >
            <span aria-hidden>{open ? '▾' : '▸'}</span>
            {t('legend.title')}
          </button>
          {open && (
            <HelpButton
              topic="logic"
              anchor="node-cards"
              tip={t('help.legend')}
            />
          )}
        </div>
        {open && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 5,
              padding: '0 10px 8px',
            }}
          >
            <div style={rowStyle}>
              <Wire value={false} />
              {t('legend.moment')}
            </div>
            <div style={rowStyle}>
              <Wire value />
              {t('legend.value')}
            </div>
            <div style={{ color: '#888' }}>{t('legend.colour')}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '3px 10px' }}>
              {LEGEND_TYPES.map((type) => (
                <span
                  key={type}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <span
                    aria-hidden
                    style={{
                      width: 9,
                      height: 9,
                      borderRadius: 2,
                      background: SIGNAL_TYPE_COLORS[type],
                    }}
                  />
                  {t(`legend.type.${type}`)}
                </span>
              ))}
              {OTHER_TYPES.length > 0 && (
                <span
                  title={OTHER_TYPES.join(', ')}
                  style={{ color: '#666', cursor: 'help' }}
                >
                  {t('legend.more', { count: OTHER_TYPES.length })}
                </span>
              )}
            </div>
            <div style={rowStyle}>
              <span
                aria-hidden
                style={{
                  width: 34,
                  height: 3,
                  marginLeft: 2,
                  borderRadius: 2,
                  background: '#4ade80',
                  boxShadow: '0 0 6px #4ade80',
                  flexShrink: 0,
                }}
              />
              {t('legend.glow')}
            </div>
            <div style={rowStyle}>
              <span
                aria-hidden
                style={{
                  fontFamily: 'monospace',
                  fontSize: 10,
                  border: '1px solid #333',
                  borderRadius: 3,
                  padding: '0 5px',
                  color: '#ccc',
                  background: '#0e0e1a',
                  flexShrink: 0,
                }}
              >
                3 s
              </span>
              {t('legend.field')}
            </div>
            <div style={rowStyle}>
              <span
                aria-hidden
                style={{ fontStyle: 'italic', color: '#777', flexShrink: 0 }}
              >
                ← {t('legend.sourceExample')}
              </span>
              {t('legend.source')}
            </div>
          </div>
        )}
      </div>
    </Panel>
  );
}

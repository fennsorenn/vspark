/**
 * The prompt on an empty, editable graph (plan ux-layout-b-bundles B16,
 * LOGIC-3; decision 43): what to do first, and three common triggers to
 * click into place. It goes away as soon as the graph has a node. The
 * backdrop lets drops from the palette through; only the buttons take clicks.
 */
import { useTranslation } from 'react-i18next';
import type { NodeKindMeta } from '@vspark/shared/signal';

/** Decided (user, 2026-12-28, decision 43): chat message, raid, hotkey. */
export const STARTER_KINDS = [
  'overlive_chat_message',
  'overlive_raid',
  'system_hotkey',
] as const;

export function StartPrompt({
  kindMap,
  onPlace,
}: {
  kindMap: Map<string, NodeKindMeta>;
  onPlace: (kind: string) => void;
}) {
  const { t } = useTranslation('signalGraph');
  const starters = STARTER_KINDS.filter((k) => kindMap.has(k));
  return (
    <div
      className="vs-logic-start"
      style={{
        position: 'absolute',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        pointerEvents: 'none',
        zIndex: 5,
      }}
    >
      <div
        style={{
          maxWidth: 380,
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 8,
          color: '#aaa',
          fontSize: 12,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 14,
            fontWeight: 600,
            color: '#ddd',
          }}
        >
          {t('start.title')}
        </div>
        <div style={{ color: '#888', lineHeight: 1.45 }}>{t('start.body')}</div>
        {starters.length > 0 && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              marginTop: 4,
              pointerEvents: 'auto',
            }}
          >
            {starters.map((kind) => (
              <button
                key={kind}
                type="button"
                className="vs-logic-start-trigger"
                onClick={() => onPlace(kind)}
                title={kindMap.get(kind)?.display?.description ?? kind}
                style={{
                  background: '#1a1a2a',
                  border: `1px solid ${kindMap.get(kind)?.display?.color ?? '#2a2a4a'}`,
                  borderRadius: 5,
                  color: '#ddd',
                  cursor: 'pointer',
                  fontSize: 12,
                  padding: '6px 14px',
                  minWidth: 220,
                }}
              >
                {t(`start.trigger.${kind}`)}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

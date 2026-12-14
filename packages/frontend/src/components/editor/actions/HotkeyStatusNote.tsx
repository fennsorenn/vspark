import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useServerStatus } from '../../../mesh/runtime';
import { retryHotkeyHook } from '../../../mesh/hotkeyCommands';
import { HelpButton } from '../../../help/HelpButton';

/** Why hotkeys don't fire, when the server's global keyboard hook failed
 *  (or only half works, under Wayland) — with a Retry. Nothing while it runs
 *  normally or no hotkey is set up yet. */
export function HotkeyStatusNote() {
  const { t } = useTranslation('actions');
  const status = useServerStatus('hotkeys', 'main') as
    | { state?: string; message?: string | null; warning?: string | null }
    | undefined;
  const [busy, setBusy] = useState(false);
  if (!status) return null;
  const failed = status.state === 'failed';
  const wayland = status.state === 'running' && status.warning === 'wayland';
  if (!failed && !wayland) return null;
  return (
    <div
      className="vs-hotkey-status"
      role="status"
      style={{
        marginTop: 6,
        padding: '6px 8px',
        borderRadius: 4,
        fontSize: 11,
        lineHeight: 1.4,
        background: failed ? '#3a1d1d' : '#33301a',
        border: `1px solid ${failed ? '#6b2b2b' : '#5c5326'}`,
        color: failed ? '#f0b4b4' : '#e8dca0',
        display: 'flex',
        alignItems: 'flex-start',
        gap: 6,
      }}
    >
      <div style={{ flex: 1 }}>
        {failed ? t('hotkeyStatus.failed') : t('hotkeyStatus.wayland')}
        {failed && status.message && (
          <div style={{ color: '#c99', marginTop: 2, wordBreak: 'break-word' }}>
            {t('hotkeyStatus.reason', { message: status.message })}
          </div>
        )}
      </div>
      {failed && (
        <button
          className="vs-hotkey-retry"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await retryHotkeyHook();
            } finally {
              setBusy(false);
            }
          }}
          style={{
            background: '#2a2a2a',
            border: '1px solid #555',
            color: '#eee',
            borderRadius: 4,
            padding: '2px 8px',
            cursor: busy ? 'default' : 'pointer',
            fontSize: 11,
          }}
        >
          {busy ? t('hotkeyStatus.retrying') : t('hotkeyStatus.retry')}
        </button>
      )}
      <HelpButton
        topic="actions"
        anchor="hotkey-trouble"
        tip={t('hotkeyStatus.help')}
      />
    </div>
  );
}

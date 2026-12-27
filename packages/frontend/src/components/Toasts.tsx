/**
 * The toast stack — transient notices, bottom-right, above everything.
 *
 * Mounted once next to {@link ./DialogProvider} so every surface (editor,
 * viewer, home) shares one stack. Unlike the dialogs it sits beside, a toast
 * asks nothing and blocks nothing: it reports something that already happened,
 * most often a mesh write the authority refused (see
 * {@link ../mesh/writeFeedback}).
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useToastStore, type Toast } from '../store/toastStore';

export function Toasts() {
  const toasts = useToastStore((s) => s.toasts);

  if (toasts.length === 0) return null;

  return (
    <div
      // Announced politely: a refused write matters, but not enough to
      // interrupt whatever a screen reader is currently on.
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        right: 16,
        bottom: 16,
        zIndex: 10000,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        // The stack is an overlay, not a surface: only the cards take pointer
        // events, so it never swallows a click meant for the editor beneath.
        pointerEvents: 'none',
        maxWidth: 'min(420px, calc(100vw - 32px))',
      }}
    >
      {toasts.map((toast) => (
        <ToastCard key={toast.id} toast={toast} />
      ))}
    </div>
  );
}

function ToastCard({ toast }: { toast: Toast }) {
  const { t } = useTranslation('misc');
  const dismiss = useToastStore((s) => s.dismiss);
  const pin = useToastStore((s) => s.pin);
  const [open, setOpen] = useState(false);
  return (
    <div
      className={`vs-toast vs-toast-${toast.kind}`}
      style={{
        pointerEvents: 'auto',
        display: 'flex',
        alignItems: 'flex-start',
        gap: 8,
        padding: '10px 12px',
        borderRadius: 6,
        background: '#1f2430',
        border: `1px solid ${toast.kind === 'error' ? '#b91c1c' : '#374151'}`,
        borderLeft: `3px solid ${toast.kind === 'error' ? '#ef4444' : '#60a5fa'}`,
        color: '#e5e7eb',
        fontSize: 12,
        lineHeight: 1.45,
        boxShadow: '0 6px 20px rgba(0,0,0,0.45)',
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <span style={{ wordBreak: 'break-word' }}>{toast.message}</span>
        {toast.detail && (
          <div style={{ marginTop: 4 }}>
            <button
              className="vs-toast-details"
              aria-expanded={open}
              onClick={() => {
                // Reading the details must not race the auto-dismiss timer.
                if (!open) pin(toast.id);
                setOpen(!open);
              }}
              style={{
                background: 'none',
                border: 'none',
                color: '#93c5fd',
                cursor: 'pointer',
                padding: 0,
                fontSize: 11,
              }}
            >
              {open ? t('toast.hideDetails') : t('toast.showDetails')}
            </button>
            {open && (
              <pre
                style={{
                  margin: '4px 0 0',
                  padding: '6px 8px',
                  background: '#111827',
                  borderRadius: 4,
                  color: '#d1d5db',
                  fontSize: 11,
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  maxHeight: 160,
                  overflow: 'auto',
                  userSelect: 'text',
                }}
              >
                {toast.detail}
              </pre>
            )}
          </div>
        )}
      </div>
      {toast.action && (
        <button
          className="vs-toast-action"
          onClick={() => {
            toast.action!.run();
            dismiss(toast.id);
          }}
          style={{
            background: 'none',
            border: '1px solid #4b5563',
            borderRadius: 4,
            color: '#93c5fd',
            cursor: 'pointer',
            padding: '1px 8px',
            fontSize: 12,
            flexShrink: 0,
          }}
        >
          {toast.action.label}
        </button>
      )}
      <button
        className="vs-toast-dismiss"
        title={t('toast.dismiss')}
        aria-label={t('toast.dismiss')}
        onClick={() => dismiss(toast.id)}
        style={{
          background: 'none',
          border: 'none',
          color: '#9ca3af',
          cursor: 'pointer',
          padding: 0,
          lineHeight: 1,
          fontSize: 14,
          flexShrink: 0,
        }}
      >
        ×
      </button>
    </div>
  );
}

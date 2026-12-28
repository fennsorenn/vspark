import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useAssistantStore } from '../../store/assistantStore';
import {
  sendAssistantMessage,
  sendAssistantReset,
} from '../../hooks/useWsSync';
import { FloatingWindow } from '../FloatingWindow';

/**
 * Floating chat window for the in-app Assistant, on the shared
 * FloatingWindow shell. Escape closes it while focus is inside it; in attach
 * mode the first Escape only ends attach mode (AttachOverlay). Sends user turns to the backend agent over WS and renders
 * the streamed transcript (assistant text + tool-call activity).
 */
export function AssistantWindow() {
  const { t } = useTranslation('assistant');
  const open = useAssistantStore((s) => s.open);
  const streaming = useAssistantStore((s) => s.streaming);
  const entries = useAssistantStore((s) => s.entries);
  const available = useAssistantStore((s) => s.available);
  const closeAssistant = useAssistantStore((s) => s.closeAssistant);
  const setAvailable = useAssistantStore((s) => s.setAvailable);
  const clear = useAssistantStore((s) => s.clear);
  const pushUser = useAssistantStore((s) => s.pushUser);
  const attachMode = useAssistantStore((s) => s.attachMode);
  const attachments = useAssistantStore((s) => s.attachments);
  const setAttachMode = useAssistantStore((s) => s.setAttachMode);
  const removeAttachment = useAssistantStore((s) => s.removeAttachment);
  const clearAttachments = useAssistantStore((s) => s.clearAttachments);

  const input = useAssistantStore((s) => s.draft);
  const setInput = useAssistantStore((s) => s.setDraft);
  const listRef = useRef<HTMLDivElement | null>(null);

  // Probe once on mount whether an LLM endpoint is configured, so the whole AI
  // surface (incl. the TopBar toggle) can stay hidden until one is provided.
  useEffect(() => {
    if (available !== null) return;
    fetch('/api/config')
      .then((r) => r.json())
      .then((j) =>
        setAvailable(
          Boolean(j?.data?.assistant?.enabled && j?.data?.assistant?.baseUrl)
        )
      )
      .catch(() => setAvailable(false));
  }, [available, setAvailable]);

  // Auto-scroll to the newest entry.
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [entries]);

  if (!open) return null;

  const submit = () => {
    const text = input.trim();
    if (!text || streaming) return;
    const atts = attachments.length ? attachments : undefined;
    pushUser(atts ? `${text}\n📎 ${atts.map((a) => a.name).join(', ')}` : text);
    sendAssistantMessage(text, atts);
    setInput('');
    clearAttachments();
    setAttachMode(false);
  };

  return (
    <FloatingWindow
      id="assistant"
      title={t('title')}
      icon={<span style={{ fontSize: 13 }}>🤖</span>}
      headerExtra={
        <button
          type="button"
          className="ui-win-btn vs-assistant-clear"
          onClick={clear}
          aria-label={t('clear')}
          title={t('clear')}
        >
          ⟲
        </button>
      }
      onClose={closeAssistant}
      help={{ topic: 'assistant', anchor: 'how-to-use', tip: t('helpTip') }}
      defaultPlace={(vw) => ({ x: vw - 440, y: 80 })}
      width={420}
      height={520}
      zIndex={9400}
      className="vs-assistant-window"
      closeClassName="vs-assistant-close"
      bodyStyle={{
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        background: '#1b1b1b',
      }}
    >
      {/* Transcript */}
      <div
        ref={listRef}
        style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 10 }}
      >
        {available === false && (
          <div style={{ ...bubble, background: '#3a2a1a', color: '#fbbf24' }}>
            {t('notConfigured')}
          </div>
        )}
        {entries.length === 0 && available !== false && (
          <div style={{ color: '#777', fontSize: 12, padding: 8 }}>
            {t('emptyHint')}
          </div>
        )}
        {entries.map((e) => {
          if (e.kind === 'user')
            return (
              <div key={e.id} style={{ ...bubble, ...userBubble }}>
                {e.text}
              </div>
            );
          if (e.kind === 'assistant')
            return (
              <div key={e.id} style={{ ...bubble, ...asstBubble }}>
                {e.text}
              </div>
            );
          if (e.kind === 'error')
            return (
              <div
                key={e.id}
                style={{ ...bubble, background: '#3a1a1a', color: '#f87171' }}
              >
                {e.text}
              </div>
            );
          // tool entry: a phrase for what the assistant did (the tool's
          // own name stays in the tooltip), and why it failed.
          const reason =
            e.ok === false && e.result
              ? e.result.split('\n')[0]!.slice(0, 160)
              : null;
          return (
            <div key={e.id} style={{ margin: '2px 0' }}>
              <div style={toolRow} title={e.toolName}>
                <span style={{ color: e.ok === false ? '#f87171' : '#4ade80' }}>
                  {e.ok === undefined ? '…' : e.ok ? '✓' : '✗'}
                </span>
                <span style={{ color: '#9aa', fontSize: 11 }}>
                  {t(`tools.${e.toolName}`, {
                    defaultValue: (e.toolName ?? '').replace(/_/g, ' '),
                  })}
                </span>
              </div>
              {reason && (
                <div
                  style={{
                    color: '#c88',
                    fontSize: 11,
                    padding: '0 6px 0 22px',
                  }}
                >
                  {t('toolFailed', { reason })}
                </div>
              )}
            </div>
          );
        })}
        {streaming && (
          <div style={{ color: '#777', fontSize: 12, padding: 6 }}>
            {t('working')}
          </div>
        )}
      </div>

      {/* Attachment chips */}
      {attachments.length > 0 && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 4,
            padding: '6px 8px 0',
          }}
        >
          {attachments.map((a) => (
            <span
              key={`${a.kind}:${a.id}`}
              title={`${a.kind}: ${a.name}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                background: '#1e3a5f',
                color: '#cfe6ff',
                border: '1px solid #3b6ea5',
                borderRadius: 10,
                padding: '1px 6px',
                fontSize: 11,
                maxWidth: 160,
              }}
            >
              <span
                style={{
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {a.kind === 'asset'
                  ? '🖼'
                  : a.kind === 'scene_node'
                    ? '🧊'
                    : '🗂'}{' '}
                {a.name}
              </span>
              <button
                aria-label={t('common:actions.remove')}
                title={t('common:actions.remove')}
                onClick={() => removeAttachment(a.id)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#9cc',
                  cursor: 'pointer',
                  padding: 0,
                  fontSize: 12,
                  lineHeight: 1,
                }}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Input */}
      <div
        style={{
          display: 'flex',
          gap: 6,
          padding: 8,
          borderTop: '1px solid #3a3a3a',
        }}
      >
        <button
          className="vs-assistant-attach"
          onClick={() => setAttachMode(!attachMode)}
          title={t('attachTip')}
          style={{
            background: attachMode ? '#2563eb' : '#2a2a2a',
            color: attachMode ? '#fff' : '#ccc',
            border: '1px solid #3a3a3a',
            borderRadius: 5,
            padding: '0 10px',
            cursor: 'pointer',
            fontSize: 14,
          }}
        >
          📎
        </button>
        <textarea
          className="vs-assistant-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder={t('placeholder')}
          rows={2}
          style={{
            flex: 1,
            resize: 'none',
            background: '#111',
            color: '#ddd',
            border: '1px solid #333',
            borderRadius: 5,
            padding: '6px 8px',
            fontSize: 12,
            fontFamily: 'inherit',
          }}
        />
        <button
          className="vs-assistant-send"
          onClick={submit}
          disabled={streaming || !input.trim()}
          style={{
            background: streaming || !input.trim() ? '#2a2a2a' : '#2563eb',
            color: '#fff',
            border: 'none',
            borderRadius: 5,
            padding: '0 14px',
            cursor: streaming || !input.trim() ? 'default' : 'pointer',
            fontSize: 12,
          }}
        >
          {t('send')}
        </button>
      </div>
      <button
        className="vs-assistant-reset"
        onClick={() => {
          sendAssistantReset();
          clear();
        }}
        style={{
          background: 'transparent',
          color: '#666',
          border: 'none',
          fontSize: 10,
          padding: '0 0 6px',
          cursor: 'pointer',
        }}
      >
        {t('resetConversation')}
      </button>
    </FloatingWindow>
  );
}

const bubble: React.CSSProperties = {
  borderRadius: 8,
  padding: '7px 10px',
  margin: '4px 0',
  fontSize: 12.5,
  whiteSpace: 'pre-wrap',
  wordBreak: 'break-word',
};
const userBubble: React.CSSProperties = {
  background: '#1e3a5f',
  color: '#dbeafe',
  marginLeft: 40,
};
const asstBubble: React.CSSProperties = {
  background: '#262626',
  color: '#e5e5e5',
  marginRight: 24,
};
const toolRow: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  padding: '2px 6px',
};

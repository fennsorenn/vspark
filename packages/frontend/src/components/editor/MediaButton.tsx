import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { ExternalLink, Mic } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useMediaStore } from '../../store/mediaStore';
import { useAllBehaviors } from '../../mesh/behaviorReads';
import { useSceneNodes } from '../../mesh/nodes';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { HelpButton } from '../../help/HelpButton';
import { parentIdOf } from '../../mesh/tree';

/** The behavior kinds the Media window serves (MediaInputWindow resolves
 *  only these, and only enabled ones). */
const MEDIA_KINDS = new Set(['lipsync_processor', 'mediapipe_tracker']);

/** Whether the open project has an enabled lip sync or camera tracking
 *  behavior: the only things the Media window serves. */
export function useProjectUsesMedia(): boolean {
  const behaviors = useAllBehaviors();
  const nodes = useSceneNodes();
  return useMemo(() => {
    const ids = new Set(nodes.map((n) => n.id));
    return behaviors.some(
      (b) => b.enabled && MEDIA_KINDS.has(b.kind) && ids.has(parentIdOf(b))
    );
  }, [behaviors, nodes]);
}

interface Props {
  projectId: string | null;
  /** The plain top-bar button look, shared with the other bar buttons. */
  barBtn: CSSProperties;
}

/**
 * The top bar's Media split button. The left half toggles the Media window;
 * while this tab's microphone or camera runs it shows a red dot and opens a
 * small popover instead (Show / Hide window, Stop all). The right half opens
 * the Media page in a new tab. The button only shows while the project has a
 * lip sync or camera tracking behavior, or while capture still runs.
 */
export function MediaButton({ projectId, barBtn }: Props) {
  const { t } = useTranslation('topbar');
  const mediaOpen = useMediaStore((s) => s.mediaModalOpen);
  const setMediaOpen = useMediaStore((s) => s.setMediaModalOpen);
  const capture = useMediaStore((s) => s.mediaCapture);
  const stopAll = useMediaStore((s) => s.stopMediaCapture);
  const uses = useProjectUsesMedia();
  const running = capture.mic || capture.camera;
  const [popover, setPopover] = useState<{ x: number; y: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  // The popover is about running capture; when it stops, it goes.
  useEffect(() => {
    if (!running) setPopover(null);
  }, [running]);

  if (!uses && !running) return null;

  const onClick = () => {
    if (!running) {
      setMediaOpen(!mediaOpen);
      return;
    }
    if (popover) {
      setPopover(null);
      return;
    }
    const r = btnRef.current?.getBoundingClientRect();
    if (r) setPopover({ x: r.left, y: r.bottom + 6 });
  };

  return (
    <div style={{ display: 'flex' }}>
      <button
        ref={btnRef}
        className="vs-topbar-media"
        style={{
          ...barBtn,
          background: mediaOpen ? '#1a3a2a' : '#2a2a2a',
          border: `1px solid ${mediaOpen ? '#4ade80' : '#3a3a3a'}`,
          color: mediaOpen ? '#4ade80' : '#ccc',
          borderRadius: '5px 0 0 5px',
        }}
        // The open popover closes on a mousedown outside it, which would
        // include this button; let the click below close it instead.
        onMouseDown={(e) => {
          if (popover) e.stopPropagation();
        }}
        onClick={onClick}
        title={running ? t('media.runningTip') : t('media.title')}
        aria-haspopup={running ? 'dialog' : undefined}
        aria-expanded={running ? popover != null : undefined}
      >
        {running ? (
          <span
            role="img"
            aria-label={t('media.dot')}
            style={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              background: '#f87171',
              flexShrink: 0,
            }}
          />
        ) : (
          <Mic size={14} aria-hidden />
        )}
        {t('media.label')}
      </button>
      <button
        className="vs-topbar-media-newtab"
        style={{
          ...barBtn,
          borderLeft: 'none',
          borderRadius: '0 5px 5px 0',
          padding: '3px 7px',
        }}
        onClick={() =>
          projectId && window.open(`/media-input/${projectId}`, '_blank')
        }
        title={t('media.openNewTab')}
        aria-label={t('media.openNewTab')}
      >
        <ExternalLink size={13} aria-hidden />
      </button>
      {popover && (
        <MediaPopover
          at={popover}
          anchor={btnRef}
          windowOpen={mediaOpen}
          onToggleWindow={() => {
            setMediaOpen(!mediaOpen);
            setPopover(null);
          }}
          onStopAll={() => {
            stopAll();
            setPopover(null);
          }}
          onClose={() => setPopover(null)}
        />
      )}
    </div>
  );
}

const popBtn: CSSProperties = {
  background: '#2a2a2a',
  border: '1px solid #3a3a3a',
  color: '#ccc',
  borderRadius: 5,
  padding: '4px 10px',
  cursor: 'pointer',
  fontSize: 12,
};

/** "Media is running": Show / Hide window and Stop all. Escape or a click
 *  outside closes it. */
function MediaPopover({
  at,
  anchor,
  windowOpen,
  onToggleWindow,
  onStopAll,
  onClose,
}: {
  at: { x: number; y: number };
  anchor: React.RefObject<HTMLButtonElement | null>;
  windowOpen: boolean;
  onToggleWindow: () => void;
  onStopAll: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation('topbar');
  const ref = useRef<HTMLDivElement>(null);
  const firstRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEscapeKey(() => {
    onClose();
    anchor.current?.focus();
  });

  useEffect(() => {
    firstRef.current?.focus();
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node))
        closeRef.current();
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, []);

  const width = 300;
  const left = Math.max(8, Math.min(at.x, window.innerWidth - width - 8));
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={t('media.running.title')}
      style={{
        position: 'fixed',
        top: at.y,
        left,
        width,
        zIndex: 1000,
        background: '#1e1e1e',
        border: '1px solid #3a3a3a',
        borderRadius: 8,
        boxShadow: '0 8px 24px rgba(0,0,0,.5)',
        padding: 14,
        fontSize: 13,
        color: '#ddd',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        boxSizing: 'border-box',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <strong style={{ flex: 1 }}>{t('media.running.title')}</strong>
        <HelpButton
          topic="behaviors"
          anchor="media-button"
          tip={t('media.running.help')}
          size={13}
        />
      </div>
      <span style={{ fontSize: 12, color: '#9a9a9a', lineHeight: 1.4 }}>
        {t('media.running.text')}
      </span>
      <div style={{ display: 'flex', gap: 8 }}>
        <button
          ref={firstRef}
          type="button"
          className="vs-topbar-media-popover-window"
          style={popBtn}
          onClick={onToggleWindow}
        >
          {windowOpen ? t('media.running.hide') : t('media.running.show')}
        </button>
        <button
          type="button"
          className="vs-topbar-media-stop-all"
          style={{ ...popBtn, color: '#f87171' }}
          onClick={onStopAll}
        >
          {t('media.running.stopAll')}
        </button>
      </div>
    </div>
  );
}

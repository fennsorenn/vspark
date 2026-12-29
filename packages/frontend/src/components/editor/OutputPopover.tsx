/**
 * The top bar's Output button and its popover: the one place to get the
 * stream into OBS. The button shows the state of the project's OBS
 * connection; the popover has an OBS status row (with a link to the
 * connection in Settings › Accounts), a row per compose scene (Add to OBS,
 * Open, Copy link) and a row per camera (Open, Copy link).
 *
 * Add to OBS here always adds into OBS's current scene; the choice of a new
 * OBS scene stays in the compose scene's settings (AddToObsSection).
 */
import { useMemo, useRef, useState, useEffect } from 'react';
import type { CSSProperties, RefObject } from 'react';
import { ExternalLink, MonitorPlay } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useWindowsStore } from '../../store/windowsStore';
import { useServerStatuses } from '../../mesh/runtime';
import { useComposeScenes } from '../../mesh/compose';
import { useSceneNodes } from '../../mesh/nodes';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { HelpButton } from '../../help/HelpButton';
import { CopyButton } from '../CopyButton';
import { useAddToObs } from './AddToObsSection';

/** The project's OBS link as the top bar shows it: no connection set up, one
 *  that is up, or one that is down (connecting, reconnecting, failed). */
export type ObsLink =
  | { state: 'none' }
  | { state: 'connected' }
  | { state: 'offline'; status: string; message: string | null };

/** The state of the open project's OBS connection, from its mesh status
 *  documents. Any connection up counts as connected. */
export function useObsLink(projectId: string | null): ObsLink {
  const statuses = useServerStatuses('obs_connection');
  return useMemo(() => {
    const mine = Object.values(statuses).filter(
      (d) => d.projectId === projectId
    );
    if (mine.length === 0) return { state: 'none' };
    if (mine.some((d) => d.status === 'connected'))
      return { state: 'connected' };
    const d = mine[0];
    return {
      state: 'offline',
      status: typeof d.status === 'string' ? d.status : 'disconnected',
      message: typeof d.message === 'string' && d.message ? d.message : null,
    };
  }, [statuses, projectId]);
}

const TINT: Record<
  ObsLink['state'],
  { bg: string; border: string; icon: string; color: string }
> = {
  none: { bg: '#2a2a2a', border: '#3a3a3a', icon: '#888', color: '#ccc' },
  connected: {
    bg: '#1a3a2a',
    border: '#2f6b4a',
    icon: '#4ade80',
    color: '#ccc',
  },
  offline: {
    bg: '#2a1f0a',
    border: '#8a5a12',
    icon: '#f59e0b',
    color: '#f5b04a',
  },
};

interface Props {
  projectId: string | null;
  /** The plain top-bar button look, shared with the other bar buttons. */
  barBtn: CSSProperties;
}

/** The top bar's Output button; a click toggles the Output popover. */
export function OutputButton({ projectId, barBtn }: Props) {
  const { t } = useTranslation('topbar');
  const link = useObsLink(projectId);
  const [popover, setPopover] = useState<{ x: number; y: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const tint = TINT[link.state];

  const onClick = () => {
    if (popover) {
      setPopover(null);
      return;
    }
    const r = btnRef.current?.getBoundingClientRect();
    if (r) setPopover({ x: r.right, y: r.bottom + 6 });
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className="vs-topbar-output"
        style={{
          ...barBtn,
          background: tint.bg,
          border: `1px solid ${tint.border}`,
          color: tint.color,
          whiteSpace: 'nowrap',
        }}
        // The open popover closes on a mousedown outside it, which would
        // include this button; let the click below close it instead.
        onMouseDown={(e) => {
          if (popover) e.stopPropagation();
        }}
        onClick={onClick}
        title={t('output.title')}
        aria-haspopup="dialog"
        aria-expanded={popover != null}
      >
        <MonitorPlay size={14} color={tint.icon} aria-hidden />
        {link.state === 'connected'
          ? t('output.labelConnected')
          : link.state === 'offline'
            ? t('output.labelOffline')
            : t('output.label')}
        <span style={{ color: '#888', fontSize: 10 }} aria-hidden>
          ▾
        </span>
      </button>
      {popover && (
        <OutputPopover
          at={popover}
          anchor={btnRef}
          projectId={projectId}
          link={link}
          onClose={() => setPopover(null)}
        />
      )}
    </>
  );
}

const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  padding: '6px 8px',
  border: '1px solid #2a2a2a',
  borderRadius: 6,
};

const smallBtn: CSSProperties = {
  background: '#2a2a2a',
  border: '1px solid #3a3a3a',
  color: '#ccc',
  borderRadius: 5,
  padding: '2px 8px',
  height: 24,
  boxSizing: 'border-box',
  cursor: 'pointer',
  fontSize: 12,
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  textDecoration: 'none',
  flexShrink: 0,
  whiteSpace: 'nowrap',
};

const sectionLabel: CSSProperties = {
  fontSize: 11,
  color: '#888',
  textTransform: 'uppercase',
  letterSpacing: '.05em',
};

const linkButton: CSSProperties = {
  background: 'none',
  border: 'none',
  color: '#7cb7ff',
  cursor: 'pointer',
  padding: 0,
  textDecoration: 'underline',
  fontSize: 12,
  flexShrink: 0,
};

const nameStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const caption: CSSProperties = { color: '#888', fontSize: 12 };

const WIDTH = 380;

/** The Output popover. Escape or a click outside closes it. */
function OutputPopover({
  at,
  anchor,
  projectId,
  link,
  onClose,
}: {
  at: { x: number; y: number };
  anchor: RefObject<HTMLButtonElement | null>;
  projectId: string | null;
  link: ObsLink;
  onClose: () => void;
}) {
  const { t } = useTranslation('topbar');
  const openAccounts = useWindowsStore((s) => s.openAccounts);
  const composeScenes = useComposeScenes();
  const nodes = useSceneNodes();
  // This project's own cameras: a placed object from a peer belongs to
  // the peer's project.
  const cameras = useMemo(
    () => nodes.filter((n) => n.kind === 'camera' && n.projectId === projectId),
    [nodes, projectId]
  );
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEscapeKey(() => {
    onClose();
    anchor.current?.focus();
  });

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node))
        closeRef.current();
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, []);

  const origin = window.location.origin;
  // Right-aligned under the button, kept on screen.
  const left = Math.max(
    8,
    Math.min(at.x - WIDTH, window.innerWidth - WIDTH - 8)
  );

  const status =
    link.state === 'connected'
      ? { dot: '#4ade80', bg: '#1a3a2a', text: t('output.obs.connected') }
      : link.state === 'offline'
        ? {
            dot: '#f59e0b',
            bg: '#2a1f0a',
            text: t(`output.obs.status.${link.status}`, {
              defaultValue: t('output.obs.status.disconnected'),
            }),
          }
        : { dot: '#666', bg: '#242424', text: t('output.obs.none') };

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={t('output.heading')}
      className="vs-topbar-output-popover"
      style={{
        position: 'fixed',
        top: at.y,
        left,
        width: WIDTH,
        maxHeight: `calc(100vh - ${at.y + 16}px)`,
        overflowY: 'auto',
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
        <strong style={{ flex: 1 }}>{t('output.heading')}</strong>
        <HelpButton
          topic="obs"
          anchor="output-button"
          tip={t('output.help')}
          size={13}
        />
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '8px 10px',
          background: status.bg,
          borderRadius: 6,
        }}
      >
        <span
          aria-hidden
          style={{
            width: 8,
            height: 8,
            borderRadius: '50%',
            background: status.dot,
            flexShrink: 0,
          }}
        />
        <span style={{ flex: 1, minWidth: 0 }}>
          {status.text}
          {link.state === 'offline' && link.message && (
            <span
              style={{
                display: 'block',
                fontSize: 11,
                color: '#9a9a9a',
                overflowWrap: 'anywhere',
              }}
            >
              {link.message}
            </span>
          )}
        </span>
        <button
          type="button"
          className="vs-output-obs-connection"
          style={linkButton}
          onClick={() => {
            openAccounts();
            onClose();
          }}
        >
          {link.state === 'none'
            ? t('output.obs.setup')
            : t('output.obs.connection')}
        </button>
      </div>

      <div style={sectionLabel}>{t('output.composeScenes')}</div>
      {composeScenes.length === 0 ? (
        <span style={caption}>{t('output.noComposeScenes')}</span>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {composeScenes.map((scene) => (
            <ComposeSceneRow
              key={scene.id}
              scene={scene}
              connected={link.state === 'connected'}
              url={`${origin}/viewer/${projectId ?? ''}/compose/${scene.id}`}
            />
          ))}
        </div>
      )}

      <div style={sectionLabel}>{t('output.cameras')}</div>
      {cameras.length === 0 ? (
        <span style={caption}>{t('output.noCameras')}</span>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {cameras.map((cam) => (
            <div key={cam.id} style={rowStyle}>
              <span style={nameStyle} title={cam.name}>
                {cam.name}{' '}
                <span style={caption}>· {t('output.cameraOnly')}</span>
              </span>
              <OpenLink
                url={`${origin}/viewer/${projectId ?? ''}/${cam.id}`}
                name={cam.name}
              />
              <CopyButton
                text={`${origin}/viewer/${projectId ?? ''}/${cam.id}`}
                className="vs-output-copy-link"
                label={t('output.copyLink')}
                title={t('output.copyLinkOf', { name: cam.name })}
                style={smallBtn}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Opens a viewer link in a new tab. */
function OpenLink({ url, name }: { url: string; name: string }) {
  const { t } = useTranslation('topbar');
  return (
    <a
      className="vs-output-open-link"
      href={url}
      target="_blank"
      rel="noreferrer"
      title={t('output.openOf', { name })}
      aria-label={t('output.openOf', { name })}
      style={smallBtn}
    >
      <ExternalLink size={12} aria-hidden />
      {t('output.open')}
    </a>
  );
}

/** One compose scene: Add to OBS (into OBS's current scene), Open and Copy
 *  link, with OBS's answer under the row. */
function ComposeSceneRow({
  scene,
  connected,
  url,
}: {
  scene: { id: string; name: string; config?: Record<string, unknown> };
  connected: boolean;
  url: string;
}) {
  const { t } = useTranslation('topbar');
  const { t: tc } = useTranslation('compose');
  const { busy, result, add, resultText } = useAddToObs(scene);
  const disabled = !connected || busy;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={rowStyle}>
        <span style={nameStyle} title={scene.name}>
          {scene.name}
        </span>
        <button
          type="button"
          className="vs-output-add-to-obs"
          disabled={disabled}
          title={
            connected
              ? t('output.addToObsTip', { name: scene.name })
              : t('output.addToObsOffline')
          }
          onClick={() => void add()}
          style={{
            ...smallBtn,
            background: '#2563eb',
            border: '1px solid #2563eb',
            color: '#fff',
            opacity: disabled ? 0.45 : 1,
            cursor: disabled ? 'default' : 'pointer',
          }}
        >
          {busy ? tc('addToObs.adding') : tc('addToObs.button')}
        </button>
        <OpenLink url={url} name={scene.name} />
        <CopyButton
          text={url}
          className="vs-output-copy-link"
          label={t('output.copyLink')}
          title={t('output.copyLinkOf', { name: scene.name })}
          style={smallBtn}
        />
      </div>
      {result && (
        <div
          className="vs-output-add-to-obs-result"
          role="status"
          style={{
            fontSize: 11,
            color: result.ok ? '#4ade80' : '#e06c6c',
            lineHeight: 1.4,
            padding: '0 8px',
          }}
        >
          {resultText(result)}
        </div>
      )}
    </div>
  );
}

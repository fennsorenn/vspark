/**
 * What a plugin shows beside one of its form fields (`FieldExtras`): a status
 * circle (`plugin_status` document — a download's progress, then a check) and
 * small buttons that run the plugin's commands with the form's values. Used by
 * the Action step form (SchemaForm) and plugin sections of composite settings.
 * Audio a command returns plays in this tab only, whatever the editor's sound
 * switch says: the user asked for it here, by clicking.
 */
import { useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { useMesh, useMeshDoc } from '@fennsorenn/mesh-react';
import { useCollection } from '../../mesh/useCollection';
import type {
  FieldButton,
  FieldButtonIcon,
  FieldExtras,
} from '@vspark/shared/actions';
import type { PluginStatusDoc } from '@vspark/shared/types';
import { runPluginCommand } from '../../mesh/pluginCommands';
import { playSoundCue } from '../../mesh/soundCues';
import { useToastStore } from '../../store/toastStore';
import i18n from '../../i18n';

const SIZE = 18;
const ACCENT = '#4fa3ff';

const box: CSSProperties = {
  width: SIZE,
  height: SIZE,
  padding: 0,
  border: 'none',
  background: 'transparent',
  color: '#bbb',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  flex: '0 0 auto',
};

/** `key` in the plugin's namespace, unless qualified already. */
const pluginKey = (pluginId: string, key: string) =>
  key.includes(':') ? key : `plugin-${pluginId}:${key}`;

function Icon({ icon }: { icon: FieldButtonIcon }) {
  const common = {
    width: 12,
    height: 12,
    viewBox: '0 0 12 12',
    'aria-hidden': true,
  } as const;
  if (icon === 'play')
    return (
      <svg {...common}>
        <path d="M3 1.5v9l7.5-4.5z" fill="currentColor" />
      </svg>
    );
  if (icon === 'download')
    return (
      <svg {...common}>
        <path
          d="M6 1v7M3 5.5 6 8.5l3-3M1.5 10.5h9"
          stroke="currentColor"
          strokeWidth="1.5"
          fill="none"
        />
      </svg>
    );
  return (
    <svg {...common}>
      <path
        d="M10 6a4 4 0 1 1-1.2-2.85M10 1.5V4H7.5"
        stroke="currentColor"
        strokeWidth="1.5"
        fill="none"
      />
    </svg>
  );
}

/** A ring: filled to `progress` (0..1), or a spinning arc when unknown. */
function Ring({ progress }: { progress?: number }) {
  const r = 6.5;
  const c = 2 * Math.PI * r;
  const known = typeof progress === 'number';
  return (
    <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden>
      <circle cx="8" cy="8" r={r} stroke="#444" strokeWidth="2" fill="none" />
      <circle
        cx="8"
        cy="8"
        r={r}
        stroke={ACCENT}
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
        strokeDasharray={known ? `${c * progress!} ${c}` : `${c * 0.25} ${c}`}
        transform="rotate(-90 8 8)"
      >
        {!known && (
          <animateTransform
            attributeName="transform"
            type="rotate"
            from="-90 8 8"
            to="270 8 8"
            dur="1s"
            repeatCount="indefinite"
          />
        )}
      </circle>
    </svg>
  );
}

function Check() {
  return (
    <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden>
      <path
        d="M2.5 7.5 5.5 10.5 11.5 3.5"
        stroke="#5fcf80"
        strokeWidth="2"
        fill="none"
      />
    </svg>
  );
}

function Alert() {
  return (
    <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden>
      <circle cx="7" cy="7" r="6" fill="#d9534f" />
      <path d="M7 3.5v4.5M7 9.6v1" stroke="#fff" strokeWidth="1.6" />
    </svg>
  );
}

interface Ctx {
  pluginId: string;
  projectId: string;
  /** The form's current values, sent with a command. */
  values: () => Record<string, unknown>;
}

/** Run a command; play returned audio here; toast an error. */
function useRun({ pluginId, projectId, values }: Ctx) {
  const { t } = useTranslation('plugins');
  const peer = useMesh();
  const [busy, setBusy] = useState(false);
  const run = async (command: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const reply = await runPluginCommand({
        pluginId,
        command,
        projectId,
        values: values(),
        locale: i18n.language,
      });
      if (!reply.ok) {
        const e = reply.error ?? 'unknown';
        useToastStore.getState().push(
          'error',
          t(pluginKey(pluginId, e), {
            defaultValue: t(`fieldControl.error.${e}`, {
              defaultValue: t('fieldControl.failed', { error: e }),
            }),
          })
        );
      } else if (reply.audio) {
        const cueId = `local-${Date.now().toString(36)}`;
        playSoundCue(
          {
            id: projectId,
            projectId,
            cueId,
            audio: reply.audio,
            ...(typeof reply.volume === 'number'
              ? { volume: reply.volume }
              : {}),
          },
          (ref) => peer.blobs.fetch(ref)
        );
      }
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

function StatusCircle({ statusId, ctx }: { statusId: string; ctx: Ctx }) {
  const { t } = useTranslation('plugins');
  const doc = useMeshDoc(
    useCollection<PluginStatusDoc>('plugin_status'),
    `${ctx.pluginId}:${statusId}`
  );
  const { busy, run } = useRun(ctx);
  if (!doc) return null;
  const pct =
    typeof doc.progress === 'number'
      ? Math.round(doc.progress * 100)
      : undefined;
  const tip = doc.message
    ? t(pluginKey(ctx.pluginId, doc.message), { defaultValue: doc.message })
    : doc.state === 'busy' && pct !== undefined
      ? t('fieldControl.busyPercent', { percent: pct })
      : t(`fieldControl.state.${doc.state}`);
  const action =
    doc.action && doc.state !== 'busy' && !busy ? doc.action : undefined;
  const face =
    doc.state === 'busy' || busy ? (
      <Ring
        progress={busy && doc.state !== 'busy' ? undefined : doc.progress}
      />
    ) : doc.state === 'ready' ? (
      <Check />
    ) : doc.state === 'error' ? (
      <Alert />
    ) : (
      <Icon icon="download" />
    );
  return (
    <button
      type="button"
      className={`vs-plugin-field-status vs-plugin-field-status-${doc.state}`}
      title={tip}
      aria-label={tip}
      disabled={!action}
      onClick={() => action && void run(action)}
      style={{ ...box, cursor: action ? 'pointer' : 'default' }}
    >
      {face}
    </button>
  );
}

function CommandButton({
  button,
  label,
  ctx,
}: {
  button: FieldButton;
  label: string;
  ctx: Ctx;
}) {
  const { busy, run } = useRun(ctx);
  return (
    <button
      type="button"
      className={`vs-plugin-field-button vs-plugin-field-button-${button.id.replace(/[^A-Za-z0-9_-]+/g, '-')}`}
      title={label}
      aria-label={label}
      disabled={busy}
      onClick={() => void run(button.id)}
      style={{
        ...box,
        cursor: busy ? 'progress' : 'pointer',
        border: '1px solid #444',
        borderRadius: 4,
      }}
    >
      {busy ? <Ring /> : <Icon icon={button.icon} />}
    </button>
  );
}

/** The circle and buttons of one field; nothing when it declares neither. */
export function PluginFieldExtras({
  extras,
  pluginId,
  projectId,
  read,
  values,
  labelOf,
}: {
  extras: FieldExtras;
  pluginId: string | undefined;
  projectId: string | undefined;
  read: (path: string) => unknown;
  values: () => Record<string, unknown>;
  /** The translated tooltip of a button (its label key resolved). */
  labelOf: (button: FieldButton) => string;
}) {
  if (!pluginId || !projectId || (!extras.status && !extras.buttons?.length))
    return null;
  const statusId = extras.status?.(read);
  const buttons = (extras.buttons ?? []).filter((b) => !b.when || b.when(read));
  const ctx: Ctx = { pluginId, projectId, values };
  return (
    <span
      className="vs-plugin-field-extras"
      style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
    >
      {statusId && <StatusCircle statusId={statusId} ctx={ctx} />}
      {buttons.map((b) => (
        <CommandButton key={b.id} button={b} label={labelOf(b)} ctx={ctx} />
      ))}
    </span>
  );
}

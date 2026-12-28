/**
 * Project export / import on the Home page: the export panel of a project
 * card (data / assets / secrets switches) and the header's Import button.
 * The files travel as mesh blobs (mesh/projectArchive.ts).
 */
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProjectArchiveReply } from '@vspark/shared/types';
import type { BlobRef } from '@fennsorenn/mesh';
import { HelpButton } from '../help/HelpButton';
import {
  exportProjectFile,
  importProjectFile,
  offerFile,
  saveBlob,
} from '../mesh/projectArchive';

/** All the archive UI needs of a project. */
type ProjectRef = { id: string; name: string };

const KNOWN_ERRORS = new Set([
  'offline',
  'not_found',
  'nothing_selected',
  'not_an_archive',
  'newer_version',
  'no_target_project',
  'too_large',
]);

/** The translated text of a failed `project_archive` reply. */
export function useArchiveErrorText() {
  const { t } = useTranslation('home');
  return (reply: Pick<ProjectArchiveReply, 'error' | 'message'>) =>
    reply.error && KNOWN_ERRORS.has(reply.error)
      ? t(`archive.error.${reply.error}`)
      : t('archive.error.failed', {
          message: reply.message ?? reply.error ?? '',
        });
}

const btn: React.CSSProperties = {
  background: '#2563eb',
  color: '#fff',
  border: 'none',
  borderRadius: 6,
  padding: '6px 14px',
  cursor: 'pointer',
  fontSize: 13,
  fontWeight: 500,
};
const secondary: React.CSSProperties = { ...btn, background: '#2a2a2a' };
const hint: React.CSSProperties = {
  fontSize: 12,
  color: '#888',
  lineHeight: 1.4,
};

function Switch(props: {
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint: string;
  className: string;
}) {
  return (
    <label
      style={{
        display: 'flex',
        gap: 8,
        alignItems: 'flex-start',
        opacity: props.disabled ? 0.5 : 1,
        cursor: props.disabled ? 'default' : 'pointer',
      }}
    >
      <input
        type="checkbox"
        className={`vs-project-export-switch ${props.className}`}
        checked={props.checked}
        disabled={props.disabled}
        onChange={(e) => props.onChange(e.target.checked)}
        style={{ marginTop: 3 }}
      />
      <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ fontSize: 13, color: '#ddd' }}>{props.label}</span>
        <span style={hint}>{props.hint}</span>
      </span>
    </label>
  );
}

/** The export panel inside a project card. */
export function ExportProjectPanel({
  project,
  onClose,
}: {
  project: ProjectRef;
  onClose: () => void;
}) {
  const { t } = useTranslation('home');
  const errorText = useArchiveErrorText();
  const [data, setData] = useState(true);
  const [assets, setAssets] = useState(true);
  // Secrets are off by default (user decision 2026-12-13).
  const [secrets, setSecrets] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const out = await exportProjectFile(
        project.id,
        { data, assets, secrets: data && secrets },
        (phase, f) =>
          setStatus(
            phase === 'packing'
              ? t('archive.export.packing')
              : t('archive.export.downloading', {
                  percent: Math.round(f * 100),
                })
          )
      );
      if ('blob' in out) {
        saveBlob(out.blob, out.filename);
        setStatus(t('archive.export.done', { filename: out.filename }));
      } else {
        setStatus(null);
        setError(errorText(out));
      }
    } catch (e) {
      setStatus(null);
      setError(
        errorText({ message: e instanceof Error ? e.message : String(e) })
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="vs-project-export-panel"
      style={{
        marginTop: 12,
        paddingTop: 12,
        borderTop: '1px solid #2a2a2a',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={{ fontWeight: 600, fontSize: 13 }}>
          {t('archive.export.title', { name: project.name })}
        </span>
        <HelpButton
          topic="overview"
          anchor="export-import"
          tip={t('help.archive')}
          size={14}
        />
      </div>
      <Switch
        className="vs-project-export-data"
        checked={data}
        onChange={setData}
        label={t('archive.export.data')}
        hint={t('archive.export.dataHint')}
      />
      <Switch
        className="vs-project-export-assets"
        checked={assets}
        onChange={setAssets}
        label={t('archive.export.assets')}
        hint={t('archive.export.assetsHint')}
      />
      <Switch
        className="vs-project-export-secrets"
        checked={data && secrets}
        disabled={!data}
        onChange={setSecrets}
        label={t('archive.export.secrets')}
        hint={t('archive.export.secretsHint')}
      />
      {!data && assets && (
        <div style={hint}>{t('archive.export.assetPackNote')}</div>
      )}
      {status && <div style={{ fontSize: 12, color: '#9cf' }}>{status}</div>}
      {error && <div style={{ fontSize: 12, color: '#f88' }}>{error}</div>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button
          style={btn}
          className="vs-project-export-start"
          disabled={busy || (!data && !assets)}
          onClick={start}
        >
          {t('archive.export.start')}
        </button>
        <button
          style={secondary}
          className="vs-project-export-cancel"
          onClick={onClose}
        >
          {t('archive.export.cancel')}
        </button>
      </div>
    </div>
  );
}

/** The header's Import button, its progress and the asset-pack target
 *  question. `onImported` gets the project the file went into. `label` and
 *  `className` replace the button's text and `vs-project-import` handle (the
 *  empty Home offers a second one). */
export function ImportProjectButton({
  projects,
  onImported,
  style,
  label,
  className = 'vs-project-import',
}: {
  projects: ProjectRef[];
  onImported: (reply: ProjectArchiveReply, message: string) => void;
  style?: React.CSSProperties;
  label?: string;
  className?: string;
}) {
  const { t } = useTranslation('home');
  const errorText = useArchiveErrorText();
  const input = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<BlobRef | null>(null);
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);

  const finish = (reply: ProjectArchiveReply, ref: BlobRef) => {
    if (reply.ok) {
      setPending(null);
      setStatus(null);
      onImported(
        reply,
        reply.kind === 'assets'
          ? t('archive.import.doneAssets', {
              count: reply.assetCount ?? 0,
              name: reply.projectName ?? '',
            })
          : t('archive.import.done', { name: reply.projectName ?? '' })
      );
    } else if (reply.error === 'no_target_project') {
      // An asset pack: ask where its files go; the file stays offered.
      setStatus(null);
      setPending(ref);
      setTarget(projects[0]?.id ?? '');
    } else {
      setStatus(null);
      setError(errorText(reply));
    }
  };

  const run = async (ref: BlobRef, targetProjectId?: string) => {
    setBusy(true);
    setStatus(t('archive.import.importing'));
    try {
      finish(await importProjectFile(ref, targetProjectId), ref);
    } catch (e) {
      setStatus(null);
      setError(
        errorText({ message: e instanceof Error ? e.message : String(e) })
      );
    } finally {
      setBusy(false);
    }
  };

  const picked = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setPending(null);
    setBusy(true);
    try {
      const ref = await offerFile(file, (f) =>
        setStatus(t('archive.import.reading', { percent: Math.round(f * 100) }))
      );
      if (!ref) {
        setStatus(null);
        setError(errorText({ error: 'offline' }));
        setBusy(false);
        return;
      }
      await run(ref);
    } catch (e) {
      setStatus(null);
      setError(
        errorText({ message: e instanceof Error ? e.message : String(e) })
      );
      setBusy(false);
    }
  };

  return (
    <div style={{ position: 'relative' }}>
      <input
        ref={input}
        type="file"
        accept=".vspark,application/zip"
        className="vs-project-import-file"
        style={{ display: 'none' }}
        onChange={(e) => {
          void picked(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <button
        style={style ?? secondary}
        className={className}
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        {label ?? t('header.import')}
      </button>
      {(status || error || pending) && (
        <div
          style={{
            position: 'absolute',
            right: 0,
            top: 'calc(100% + 8px)',
            width: 320,
            background: '#1e1e1e',
            border: '1px solid #2a2a2a',
            borderRadius: 8,
            padding: 14,
            zIndex: 10,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          {status && (
            <div style={{ fontSize: 12, color: '#9cf' }}>{status}</div>
          )}
          {error && (
            <div style={{ fontSize: 12, color: '#f88' }}>
              {error}{' '}
              <button
                aria-label={t('common:actions.dismiss')}
                title={t('common:actions.dismiss')}
                style={{ ...secondary, padding: '2px 8px', marginLeft: 6 }}
                className="vs-project-import-dismiss"
                onClick={() => setError(null)}
              >
                ×
              </button>
            </div>
          )}
          {pending && (
            <>
              <div style={{ fontSize: 13 }}>
                {t('archive.import.pickTarget')}
              </div>
              <select
                className="vs-project-import-target"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                style={{
                  background: '#2a2a2a',
                  border: '1px solid #3a3a3a',
                  borderRadius: 6,
                  color: '#fff',
                  padding: '6px 8px',
                }}
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  style={btn}
                  className="vs-project-import-add"
                  disabled={busy || !target}
                  onClick={() => void run(pending, target)}
                >
                  {t('archive.import.addAssets')}
                </button>
                <button
                  style={secondary}
                  className="vs-project-import-cancel"
                  onClick={() => setPending(null)}
                >
                  {t('archive.import.cancel')}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

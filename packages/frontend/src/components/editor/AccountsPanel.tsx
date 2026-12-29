/**
 * AccountsPanel (Settings window → Accounts tab) — per-project Twitch +
 * StreamElements account management.
 *
 * Sections:
 *   1. Twitch Apps — register dev.twitch.tv apps (with walkthrough). One project may
 *      hold multiple. App rows hold {clientId, clientSecret, redirectUri}.
 *   2. Login Accounts — list of connected Twitch + SE accounts with status pills.
 *      Twitch accounts are created via OAuth popup; SE accounts via JWT form.
 *      Each row has a "Reconnect" button when the account is in error/needs_reauth.
 *
 * Storage caveat: credentials are stored plaintext today. See ARCHITECTURE.md →
 * Future Features → Multi-user usage.
 */
import { useEffect, useRef, useState } from 'react';
import { errorMessage, notifyError } from '../../lib/notify';
import { CopyButton } from '../CopyButton';
import { PluginAccountsSection } from './PluginAccountsSection';
import { Circle } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../../api/client';
import { useCatalogStore } from '../../store/catalogStore';
import { HelpButton } from '../../help/HelpButton';
import { useConfirm } from '../DialogProvider';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import type {
  OverliveAppCredentialRecord,
  OverliveAccountRecord,
  OverliveAccountStatus,
  ObsConnectionRecord,
  ObsConnectionStatus,
} from '../../api/client';
import {
  useServerStatuses,
  withLiveStatus,
  type StatusDoc,
} from '../../mesh/runtime';
import { useProjects, type ProjectDoc } from '../../mesh/projects';

/** How long an OBS Test waits for the reconnect to report back. */
const OBS_TEST_TIMEOUT_MS = 12_000;

export function AccountsPanel() {
  const { t } = useTranslation('accounts');
  const { projectId } = useParams<{ projectId: string }>();
  const confirm = useConfirm();
  const setStoreAccounts = useCatalogStore((s) => s.setOverliveAccounts);
  const [apps, setApps] = useState<OverliveAppCredentialRecord[]>([]);
  const [accounts, _setAccounts] = useState<OverliveAccountRecord[]>([]);
  // Mirror modal-local accounts into the editor store so Account port dropdowns
  // update without waiting for the next Editor mount.
  const setAccounts = (
    next:
      | OverliveAccountRecord[]
      | ((prev: OverliveAccountRecord[]) => OverliveAccountRecord[])
  ) => {
    _setAccounts((prev) => {
      const resolved =
        typeof next === 'function'
          ? (next as (p: OverliveAccountRecord[]) => OverliveAccountRecord[])(
              prev
            )
          : next;
      setStoreAccounts(resolved);
      return resolved;
    });
  };
  const [busy, setBusy] = useState(false);
  const [showAppWalkthrough, setShowAppWalkthrough] = useState(false);
  const [showSeForm, setShowSeForm] = useState(false);
  const [pendingTwitchAppPick, setPendingTwitchAppPick] = useState(false);
  // The copy-from picker's choices: every other project.
  const otherProjects = useProjects().filter((p) => p.id !== projectId);
  // OBS connections and accounts are REST records; their live status is a
  // server_status document, laid over them where the pills render.
  const obsConnections = useCatalogStore((s) => s.obsConnections);
  const obsStatus = useServerStatuses('obs_connection');
  const accountStatus = useServerStatuses('overlive_account');
  const obsShown = obsConnections.map((c) =>
    withLiveStatus(c, obsStatus[c.id])
  );
  const setObsConnections = useCatalogStore((s) => s.setObsConnections);
  // null = closed; 'new' = add form; a record = editing it.
  const [obsForm, setObsForm] = useState<ObsConnectionRecord | 'new' | null>(
    null
  );

  const OBS_STATUS_LABEL: Record<ObsConnectionStatus, { color: string }> = {
    connected: { color: '#4ade80' },
    connecting: { color: '#facc15' },
    reconnecting: { color: '#facc15' },
    disconnected: { color: '#888' },
    error: { color: '#f87171' },
  };

  // Build status label map using translated strings
  const STATUS_LABEL: Record<
    OverliveAccountStatus,
    { text: string; color: string }
  > = {
    connected: { text: t('status.connected'), color: '#4ade80' },
    connecting: { text: t('status.connecting'), color: '#facc15' },
    reconnecting: { text: t('status.reconnecting'), color: '#facc15' },
    disconnected: { text: t('status.disconnected'), color: '#888' },
    error: { text: t('status.error'), color: '#f87171' },
    needs_reauth: { text: t('status.needs_reauth'), color: '#f87171' },
  };

  const refresh = async () => {
    if (!projectId) return;
    try {
      const [a, b, c] = await Promise.all([
        api.getOverliveAppCredentials(projectId),
        api.getOverliveAccounts(projectId),
        api.getObsConnections(projectId),
      ]);
      setApps(a);
      setAccounts(b);
      setObsConnections(c);
    } catch {
      /* non-fatal */
    }
  };

  useEffect(() => {
    refresh();
    // Listen for the OAuth popup's success message so we can refresh
    // immediately rather than waiting for the next poll.
    const handler = (e: MessageEvent) => {
      const d = e.data as
        | { source?: string; payload?: { ok?: boolean } }
        | undefined;
      if (d?.source !== 'overlive-oauth') return;
      if (d.payload?.ok) refresh();
      else
        notifyError(
          t('alerts.oauthFailedTitle'),
          (d.payload as { message?: string } | undefined)?.message
        );
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  if (!projectId) return null;

  // ─── Handlers ─────────────────────────────────────────────────────────────

  const startTwitchOAuthFor = async (
    appCredentialId: string,
    accountId?: string
  ) => {
    if (!projectId) return;
    setPendingTwitchAppPick(false);
    setBusy(true);
    try {
      const { authorizeUrl } = await api.startTwitchOAuth({
        projectId,
        appCredentialId,
        ...(accountId ? { accountId } : {}),
      });
      const popup = window.open(
        authorizeUrl,
        'overlive-twitch-oauth',
        'width=600,height=720,popup=yes'
      );
      if (!popup) notifyError(t('alerts.popupBlocked'));
    } catch (e) {
      notifyError(t('alerts.oauthError'), e);
    } finally {
      setBusy(false);
    }
  };

  const handleAddTwitchAccount = async () => {
    if (apps.length === 0) {
      setShowAppWalkthrough(true);
      return;
    }
    if (apps.length === 1) {
      await startTwitchOAuthFor(apps[0]!.id);
      return;
    }
    setPendingTwitchAppPick(true);
  };

  const handleReconnect = async (acc: OverliveAccountRecord) => {
    if (acc.platform !== 'twitch') return;
    if (!acc.appCredentialId) {
      notifyError(t('alerts.noAppCredential'));
      return;
    }
    await startTwitchOAuthFor(acc.appCredentialId, acc.id);
  };

  const handleDeleteAccount = async (acc: OverliveAccountRecord) => {
    if (
      !(await confirm({
        message: t('alerts.removeAccountConfirm', { label: acc.label }),
        confirmLabel: t('common:actions.remove'),
        danger: true,
      }))
    )
      return;
    try {
      await api.deleteOverliveAccount(acc.id);
      setAccounts((prev) => prev.filter((x) => x.id !== acc.id));
    } catch (e) {
      notifyError(t('alerts.removeAccountFailed'), e);
    }
  };

  const handleSetDefault = async (acc: OverliveAccountRecord) => {
    if (acc.isDefault) return;
    try {
      await api.setDefaultOverliveAccount(acc.id);
      // Local state: flip the radio. The backend already did the atomic
      // swap; we mirror it so the UI updates immediately without a refetch.
      setAccounts((prev) =>
        prev.map((x) => ({ ...x, isDefault: x.id === acc.id }))
      );
    } catch (e) {
      notifyError(t('alerts.setDefaultFailed'), e);
    }
  };

  const handleSaveObs = async (input: {
    id?: string;
    label: string;
    host: string;
    port: number;
    password?: string;
  }) => {
    if (!projectId) return;
    try {
      if (input.id) {
        const upd = await api.updateObsConnection(input.id, input);
        setObsConnections(
          obsConnections.map((c) => (c.id === upd.id ? upd : c))
        );
      } else {
        const created = await api.createObsConnection(projectId, input);
        setObsConnections([...obsConnections, created]);
      }
      setObsForm(null);
    } catch (e) {
      notifyError(t('obs.saveFailed'), e);
    }
  };

  /** A Test in flight or its outcome, shown under the connection until the
   *  next test. The backend reconnects and reports the result as a live
   *  status document, so "testing" ends at the first status change after
   *  the request (or after OBS_TEST_TIMEOUT_MS without one). */
  const [obsTest, setObsTest] = useState<
    | { id: string; phase: 'testing'; before: StatusDoc | undefined }
    | { id: string; phase: 'ok' }
    | { id: string; phase: 'fail'; message: string }
    | null
  >(null);
  const obsStatusRef = useRef(obsStatus);
  obsStatusRef.current = obsStatus;

  /** A plain sentence for why the connection failed. */
  const obsFailText = (reason?: unknown, message?: unknown): string => {
    const raw = typeof message === 'string' ? message : '';
    const why = /ECONNREFUSED/.test(raw)
      ? t('obs.testReason.refused')
      : /ENOTFOUND|EAI_AGAIN/.test(raw)
        ? t('obs.testReason.hostNotFound')
        : reason === 'closed' && !raw
          ? t('obs.testReason.closed')
          : raw || t('obs.testReason.noAnswer');
    return t('obs.testFailed', { reason: why });
  };

  const handleTestObs = async (conn: ObsConnectionRecord) => {
    setObsTest({ id: conn.id, phase: 'testing', before: obsStatus[conn.id] });
    try {
      await api.testObsConnection(conn.id);
    } catch (e) {
      setObsTest({
        id: conn.id,
        phase: 'fail',
        message: errorMessage(t('obs.testFailedPlain'), e).message,
      });
    }
  };

  // Settle a running test on the connection's next status change.
  const testingId = obsTest?.phase === 'testing' ? obsTest.id : null;
  useEffect(() => {
    if (obsTest?.phase !== 'testing') return;
    const doc = obsStatus[obsTest.id];
    if (!doc || doc === obsTest.before) return;
    if (doc.status === 'connected') setObsTest({ id: obsTest.id, phase: 'ok' });
    else if (doc.status !== 'connecting')
      setObsTest({
        id: obsTest.id,
        phase: 'fail',
        message: obsFailText(doc.reason, doc.message),
      });
  }, [obsStatus, obsTest]); // eslint-disable-line react-hooks/exhaustive-deps

  // No status change in time: judge by where the connection is now.
  useEffect(() => {
    if (!testingId) return;
    const h = setTimeout(() => {
      const doc = obsStatusRef.current[testingId];
      setObsTest((cur) =>
        cur?.phase !== 'testing' || cur.id !== testingId
          ? cur
          : doc?.status === 'connected'
            ? { id: testingId, phase: 'ok' }
            : {
                id: testingId,
                phase: 'fail',
                message: obsFailText(doc?.reason, doc?.message),
              }
      );
    }, OBS_TEST_TIMEOUT_MS);
    return () => clearTimeout(h);
  }, [testingId]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleDeleteObs = async (conn: ObsConnectionRecord) => {
    if (
      !(await confirm({
        message: t('obs.removeConfirm', { label: conn.label }),
        confirmLabel: t('common:actions.remove'),
        danger: true,
      }))
    )
      return;
    try {
      await api.deleteObsConnection(conn.id);
      setObsConnections(obsConnections.filter((c) => c.id !== conn.id));
    } catch (e) {
      notifyError(t('obs.removeFailed'), e);
    }
  };

  const handleDeleteApp = async (app: OverliveAppCredentialRecord) => {
    const usingCount = accounts.filter(
      (a) => a.appCredentialId === app.id
    ).length;
    const extra =
      usingCount > 0
        ? `\n\n${t('alerts.removeAppInUse', { n: usingCount })}`
        : '';
    if (
      !(await confirm({
        message: `${t('alerts.removeAppConfirm', { label: app.label })}${extra}`,
        confirmLabel: t('common:actions.remove'),
        danger: true,
      }))
    )
      return;
    try {
      await api.deleteOverliveAppCredential(app.id);
      setApps((prev) => prev.filter((x) => x.id !== app.id));
    } catch (e) {
      notifyError(t('alerts.removeAppFailed'), e);
    }
  };

  // ─── Render ───────────────────────────────────────────────────────────────

  return (
    <div className="vs-accounts-panel">
      <div style={panelHeaderStyle}>
        <h2
          style={{
            margin: 0,
            fontSize: 16,
            color: '#fff',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          {t('title')}
          <HelpButton
            topic="streaming"
            anchor="what"
            tip={t('help.streamAccounts')}
          />
        </h2>
      </div>

      {/* Twitch Apps section */}
      <section style={sectionStyle}>
        <div style={sectionHeaderStyle}>
          <span>{t('twitchApps.heading')}</span>
          <button
            style={primaryBtnStyle}
            onClick={() => setShowAppWalkthrough(true)}
            disabled={busy}
          >
            {t('twitchApps.registerApp')}
          </button>
        </div>
        {apps.length === 0 ? (
          <div style={emptyStateStyle}>{t('twitchApps.empty')}</div>
        ) : (
          apps.map((app) => (
            <div key={app.id} style={rowStyle}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={rowTitleStyle}>{app.label}</div>
                <div style={rowSubStyle}>
                  <code
                    style={{
                      background: '#0a0a0a',
                      padding: '1px 4px',
                      borderRadius: 3,
                      color: '#9a9a9a',
                    }}
                  >
                    {app.clientId}
                  </code>{' '}
                  ·{' '}
                  {t('twitchApps.accountCount', {
                    n: accounts.filter((a) => a.appCredentialId === app.id)
                      .length,
                  })}
                </div>
              </div>
              <button
                style={dangerBtnStyle}
                onClick={() => handleDeleteApp(app)}
                title={t('accounts.removeTitle')}
              >
                ×
              </button>
            </div>
          ))
        )}
      </section>

      {/* Login Accounts section */}
      <section style={sectionStyle}>
        <div style={sectionHeaderStyle}>
          <span>{t('accounts.heading')}</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              style={primaryBtnStyle}
              onClick={handleAddTwitchAccount}
              disabled={busy}
            >
              {t('accounts.addTwitch')}
            </button>
            <button
              style={primaryBtnStyle}
              onClick={() => setShowSeForm(true)}
              disabled={busy}
            >
              {t('accounts.addStreamElements')}
            </button>
          </div>
        </div>
        {accounts.length === 0 ? (
          <div style={emptyStateStyle}>
            {t('accounts.emptyGeneral')}{' '}
            {apps.length === 0
              ? t('accounts.emptyNoApp')
              : t('accounts.emptyHasApp')}
          </div>
        ) : (
          accounts.map((rawAcc) => {
            const acc = withLiveStatus(rawAcc, accountStatus[rawAcc.id]);
            const status = STATUS_LABEL[acc.status];
            const needsReauth =
              acc.status === 'error' || acc.status === 'needs_reauth';
            return (
              <div key={acc.id} style={rowStyle}>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    marginRight: 8,
                  }}
                >
                  {acc.platform === 'twitch' ? (
                    <Circle size={12} fill="#a970ff" color="#a970ff" />
                  ) : (
                    <Circle size={12} fill="#43b581" color="#43b581" />
                  )}
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={rowTitleStyle}>
                    {acc.label}
                    {acc.broadcasterLogin &&
                      acc.broadcasterLogin !== acc.label && (
                        <span
                          style={{
                            color: '#666',
                            fontWeight: 400,
                            marginLeft: 6,
                          }}
                        >
                          ({acc.broadcasterLogin})
                        </span>
                      )}
                  </div>
                  <div style={rowSubStyle}>
                    <span style={{ color: status.color }}>● {status.text}</span>
                    {acc.statusReason && (
                      <span style={{ color: '#888', marginLeft: 6 }}>
                        ·{' '}
                        {t(`reasons.${acc.statusReason}`, {
                          defaultValue: t('reasons.unknown'),
                        })}
                      </span>
                    )}
                  </div>
                  {acc.statusMessage && (
                    <div
                      style={{
                        fontSize: 10,
                        color: '#888',
                        marginTop: 2,
                        fontStyle: 'italic',
                      }}
                    >
                      {acc.statusMessage}
                    </div>
                  )}
                </div>
                {needsReauth && acc.platform === 'twitch' && (
                  <button
                    style={primaryBtnStyle}
                    onClick={() => handleReconnect(acc)}
                    disabled={busy}
                  >
                    {t('accounts.reconnect')}
                  </button>
                )}
                <label
                  title={t('accounts.defaultTitle')}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: 11,
                    color: acc.isDefault ? '#9146ff' : '#777',
                    cursor: 'pointer',
                    marginRight: 4,
                  }}
                >
                  <input
                    type="radio"
                    name="overlive-default-account"
                    checked={Boolean(acc.isDefault)}
                    onChange={() => handleSetDefault(acc)}
                    style={{ accentColor: '#9146ff', cursor: 'pointer' }}
                  />
                  {t('accounts.default')}
                </label>
                <button
                  style={dangerBtnStyle}
                  onClick={() => handleDeleteAccount(acc)}
                  title={t('accounts.removeTitle')}
                >
                  ×
                </button>
              </div>
            );
          })
        )}
      </section>

      {/* Accounts of plugin providers (e.g. Spotify) — mesh documents */}
      {projectId && <PluginAccountsSection projectId={projectId} />}

      {/* OBS Connections section (obs-websocket power tier) */}
      <section style={sectionStyle}>
        <div style={sectionHeaderStyle}>
          <span
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            {t('obs.heading')}
            <HelpButton
              topic="obs"
              anchor="obs-websocket"
              tip={t('obs.help')}
            />
          </span>
          <button
            style={primaryBtnStyle}
            onClick={() => setObsForm('new')}
            disabled={busy}
          >
            {t('obs.add')}
          </button>
        </div>
        {obsConnections.length === 0 ? (
          <div style={emptyStateStyle}>{t('obs.empty')}</div>
        ) : (
          obsShown.map((conn) => (
            <div key={conn.id} style={rowStyle}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={rowTitleStyle}>
                  {conn.label}
                  <span
                    style={{ color: '#666', fontWeight: 400, marginLeft: 6 }}
                  >
                    ({conn.host}:{conn.port})
                  </span>
                </div>
                <div style={rowSubStyle}>
                  <span style={{ color: OBS_STATUS_LABEL[conn.status].color }}>
                    ● {t(`status.${conn.status}`)}
                  </span>
                  {conn.statusMessage && (
                    <span style={{ color: '#888', marginLeft: 6 }}>
                      · {conn.statusMessage}
                    </span>
                  )}
                </div>
                {obsTest?.id === conn.id && obsTest.phase !== 'testing' && (
                  <div
                    className="vs-obs-test-result"
                    role="status"
                    style={{
                      ...rowSubStyle,
                      color: obsTest.phase === 'ok' ? '#4ade80' : '#f87171',
                    }}
                  >
                    {obsTest.phase === 'ok' ? t('obs.testOk') : obsTest.message}
                  </div>
                )}
              </div>
              <button
                className="vs-obs-test"
                style={secondaryBtnStyle}
                disabled={
                  obsTest?.id === conn.id && obsTest.phase === 'testing'
                }
                onClick={() => handleTestObs(conn)}
              >
                {obsTest?.id === conn.id && obsTest.phase === 'testing'
                  ? t('obs.testing')
                  : t('obs.test')}
              </button>
              <button
                style={secondaryBtnStyle}
                onClick={() => setObsForm(conn)}
              >
                {t('obs.edit')}
              </button>
              <button
                style={dangerBtnStyle}
                onClick={() => handleDeleteObs(conn)}
                title={t('accounts.removeTitle')}
              >
                ×
              </button>
            </div>
          ))
        )}
      </section>

      {/* Footer note */}
      <div
        style={{
          fontSize: 11,
          color: '#555',
          textAlign: 'center',
          padding: '8px 16px 14px',
        }}
      >
        {t('footer')}
      </div>

      {/* Sub-dialogs */}
      {showAppWalkthrough && (
        <RegisterAppDialog
          projectId={projectId}
          otherProjects={otherProjects}
          onCancel={() => setShowAppWalkthrough(false)}
          onCreated={(app) => {
            setApps((prev) => [...prev, app]);
            setShowAppWalkthrough(false);
          }}
          onCopied={(rows) => {
            setApps((prev) => [...prev, ...rows]);
            setShowAppWalkthrough(false);
          }}
        />
      )}
      {showSeForm && (
        <RegisterSeAccountDialog
          projectId={projectId}
          onCancel={() => setShowSeForm(false)}
          onCreated={(acc) => {
            setAccounts((prev) => [...prev, acc]);
            setShowSeForm(false);
          }}
        />
      )}
      {pendingTwitchAppPick && (
        <PickAppDialog
          apps={apps}
          onCancel={() => setPendingTwitchAppPick(false)}
          onPick={(id) => startTwitchOAuthFor(id)}
        />
      )}
      {obsForm && (
        <ObsConnectionDialog
          existing={obsForm === 'new' ? null : obsForm}
          onCancel={() => setObsForm(null)}
          onSave={handleSaveObs}
        />
      )}
    </div>
  );
}

// ─── OBS connection dialog ───────────────────────────────────────────────────

function ObsConnectionDialog({
  existing,
  onCancel,
  onSave,
}: {
  existing: ObsConnectionRecord | null;
  onCancel: () => void;
  onSave: (input: {
    id?: string;
    label: string;
    host: string;
    port: number;
    /** Omitted = keep the stored password. */
    password?: string;
  }) => void | Promise<void>;
}) {
  const { t } = useTranslation('accounts');
  useEscapeKey(onCancel);
  const [label, setLabel] = useState(existing?.label ?? 'OBS');
  const [host, setHost] = useState(existing?.host ?? 'localhost');
  const [port, setPort] = useState(String(existing?.port ?? 4455));
  // The stored password is never sent to the browser. The field starts empty
  // and is only submitted once the user types in it.
  const [password, setPassword] = useState('');
  const [passwordTouched, setPasswordTouched] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleSave = async () => {
    if (!label.trim() || !host.trim()) {
      notifyError(t('obs.allRequired'));
      return;
    }
    setBusy(true);
    try {
      await onSave({
        ...(existing ? { id: existing.id } : {}),
        label: label.trim(),
        host: host.trim(),
        port: Number(port) || 4455,
        ...(passwordTouched || !existing ? { password } : {}),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={subOverlayStyle}
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div style={subModalStyle}>
        <div style={headerStyle}>
          <h3 style={{ margin: 0, fontSize: 15, color: '#fff' }}>
            {existing ? t('obs.editTitle') : t('obs.addTitle')}
          </h3>
          <button
            style={closeBtnStyle}
            onClick={onCancel}
            aria-label={t('common:actions.close')}
            title={t('common:actions.close')}
          >
            ×
          </button>
        </div>
        <div
          style={{
            padding: '12px 16px',
            color: '#bbb',
            fontSize: 12,
            lineHeight: 1.6,
          }}
        >
          {t('obs.hint')}
        </div>
        <div
          style={{
            padding: '4px 16px 12px',
            display: 'grid',
            gridTemplateColumns: '110px 1fr',
            gap: '8px 10px',
            alignItems: 'center',
          }}
        >
          <label style={labelStyle}>{t('obs.fields.label')}</label>
          <input
            style={inputStyle}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
          <label style={labelStyle}>{t('obs.fields.host')}</label>
          <input
            style={inputStyle}
            value={host}
            onChange={(e) => setHost(e.target.value)}
          />
          <label style={labelStyle}>{t('obs.fields.port')}</label>
          <input
            style={inputStyle}
            value={port}
            onChange={(e) => setPort(e.target.value)}
            inputMode="numeric"
          />
          <label style={labelStyle}>{t('obs.fields.password')}</label>
          <input
            style={inputStyle}
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setPasswordTouched(true);
            }}
            type="password"
            autoComplete="off"
            placeholder={
              existing?.hasPassword ? t('obs.fields.passwordUnchanged') : ''
            }
          />
        </div>
        <div
          style={{
            padding: '4px 16px 16px',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 8,
          }}
        >
          <button style={secondaryBtnStyle} onClick={onCancel} disabled={busy}>
            {t('obs.cancel')}
          </button>
          <button style={primaryBtnStyle} onClick={handleSave} disabled={busy}>
            {t('obs.save')}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Register App dialog ─────────────────────────────────────────────────────

function RegisterAppDialog({
  projectId,
  otherProjects,
  onCancel,
  onCreated,
  onCopied,
}: {
  projectId: string;
  otherProjects: ProjectDoc[];
  onCancel: () => void;
  onCreated: (app: OverliveAppCredentialRecord) => void;
  onCopied: (rows: OverliveAppCredentialRecord[]) => void;
}) {
  const { t } = useTranslation('accounts');
  useEscapeKey(onCancel);
  const [label, setLabel] = useState(t('registerApp.fields.labelPlaceholder'));
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [redirectUri, setRedirectUri] = useState(
    () => `${window.location.origin}/api/auth/twitch/callback`
  );
  const [busy, setBusy] = useState(false);
  const [copySource, setCopySource] = useState<string>('');

  const handleCreate = async () => {
    if (
      !label.trim() ||
      !clientId.trim() ||
      !clientSecret.trim() ||
      !redirectUri.trim()
    ) {
      notifyError(t('registerApp.allRequired'));
      return;
    }
    setBusy(true);
    try {
      const app = await api.createOverliveAppCredential(projectId, {
        label: label.trim(),
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim(),
        redirectUri: redirectUri.trim(),
      });
      onCreated(app);
    } catch (e) {
      notifyError(t('registerApp.createFailed'), e);
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!copySource) return;
    setBusy(true);
    try {
      const rows = await api.copyOverliveAppCredentialsFromProject(
        projectId,
        copySource
      );
      if (rows.length === 0) notifyError(t('registerApp.copyEmpty'));
      else onCopied(rows);
    } catch (e) {
      notifyError(t('registerApp.copyFailed'), e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={subOverlayStyle}
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div style={{ ...subModalStyle, maxWidth: 580 }}>
        <div style={headerStyle}>
          <h3 style={{ margin: 0, fontSize: 15, color: '#fff' }}>
            {t('registerApp.title')}
          </h3>
          <button
            style={closeBtnStyle}
            onClick={onCancel}
            aria-label={t('common:actions.close')}
            title={t('common:actions.close')}
          >
            ×
          </button>
        </div>

        {otherProjects.length > 0 && (
          <div
            style={{ padding: '10px 16px', borderBottom: '1px solid #2a2a2a' }}
          >
            <label
              style={{
                fontSize: 11,
                color: '#888',
                display: 'block',
                marginBottom: 4,
              }}
            >
              {t('registerApp.copyFromProject')}
            </label>
            <div style={{ display: 'flex', gap: 6 }}>
              <select
                value={copySource}
                onChange={(e) => setCopySource(e.target.value)}
                style={inputStyle}
              >
                <option value="">{t('registerApp.selectProject')}</option>
                {otherProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <button
                style={primaryBtnStyle}
                onClick={handleCopy}
                disabled={!copySource || busy}
              >
                {t('registerApp.copy')}
              </button>
            </div>
          </div>
        )}

        <ol
          style={{
            padding: '12px 18px 4px 32px',
            margin: 0,
            color: '#bbb',
            fontSize: 12,
            lineHeight: 1.6,
          }}
        >
          <li>
            {t('registerApp.instructions.step1Open')}{' '}
            <a
              href="https://dev.twitch.tv/console/apps"
              target="_blank"
              rel="noreferrer"
              style={linkStyle}
            >
              {t('registerApp.instructions.step1Link')}
            </a>{' '}
            {t('registerApp.instructions.step1Click')}{' '}
            <strong>{t('registerApp.instructions.step1Action')}</strong>.
          </li>
          <li>
            {t('registerApp.instructions.step2Set')}{' '}
            <strong>{t('registerApp.instructions.step2Field')}</strong>{' '}
            {t('registerApp.instructions.step2To')}{' '}
            <code style={codeStyle}>{redirectUri}</code>{' '}
            <CopyButton
              className="vs-twitch-redirect-copy"
              text={redirectUri}
              label={t('common:actions.copy')}
              title={t('registerApp.copyRedirect')}
              style={{
                background: '#2a2a2a',
                border: '1px solid #3a3a3a',
                color: '#ccc',
                borderRadius: 4,
                padding: '1px 8px',
                fontSize: 11,
                cursor: 'pointer',
              }}
            />
          </li>
          <li>
            {t('registerApp.instructions.step3Choose')}{' '}
            <strong>{t('registerApp.instructions.step3Field')}</strong>:{' '}
            <em>{t('registerApp.instructions.step3Value')}</em>{' '}
            {t('registerApp.instructions.step3Note')}
          </li>
          <li>
            {t('registerApp.instructions.step4Save')}{' '}
            <strong>{t('registerApp.instructions.step4Manage')}</strong>
            {t('registerApp.instructions.step4Copy')}{' '}
            <strong>{t('registerApp.instructions.step4ClientId')}</strong>{' '}
            {t('registerApp.instructions.step4Below')}{' '}
            <strong>{t('registerApp.instructions.step4NewSecret')}</strong>{' '}
            {t('registerApp.instructions.step4For')}{' '}
            <strong>{t('registerApp.instructions.step4ClientSecret')}</strong>.
          </li>
        </ol>

        <div
          style={{
            padding: '8px 16px 12px',
            display: 'grid',
            gridTemplateColumns: '110px 1fr',
            gap: '8px 10px',
            alignItems: 'center',
          }}
        >
          <label style={labelStyle}>{t('registerApp.fields.label')}</label>
          <input
            style={inputStyle}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={t('registerApp.fields.labelPlaceholder')}
          />
          <label style={labelStyle}>{t('registerApp.fields.clientId')}</label>
          <input
            style={inputStyle}
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            placeholder={t('registerApp.fields.clientIdPlaceholder')}
            autoComplete="off"
          />
          <label style={labelStyle}>
            {t('registerApp.fields.clientSecret')}
          </label>
          <input
            style={inputStyle}
            value={clientSecret}
            onChange={(e) => setClientSecret(e.target.value)}
            placeholder={t('registerApp.fields.clientSecretPlaceholder')}
            type="password"
            autoComplete="off"
          />
          <label style={labelStyle}>
            {t('registerApp.fields.redirectUri')}
          </label>
          <input
            style={inputStyle}
            value={redirectUri}
            onChange={(e) => setRedirectUri(e.target.value)}
          />
        </div>

        <div
          style={{
            padding: '4px 16px 16px',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 8,
          }}
        >
          <button style={secondaryBtnStyle} onClick={onCancel} disabled={busy}>
            {t('registerApp.cancel')}
          </button>
          <button
            style={primaryBtnStyle}
            onClick={handleCreate}
            disabled={busy}
          >
            {t('registerApp.save')}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── SE Account dialog ──────────────────────────────────────────────────────

function RegisterSeAccountDialog({
  projectId,
  onCancel,
  onCreated,
}: {
  projectId: string;
  onCancel: () => void;
  onCreated: (acc: OverliveAccountRecord) => void;
}) {
  const { t } = useTranslation('accounts');
  useEscapeKey(onCancel);
  const [label, setLabel] = useState('StreamElements');
  const [jwt, setJwt] = useState('');
  const [channelId, setChannelId] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSave = async () => {
    if (!label.trim() || !jwt.trim() || !channelId.trim()) {
      notifyError(t('registerSe.allRequired'));
      return;
    }
    setBusy(true);
    try {
      const acc = await api.createOverliveAccount(projectId, {
        platform: 'streamelements',
        label: label.trim(),
        credentials: { jwt: jwt.trim(), channelId: channelId.trim() },
        broadcasterId: channelId.trim(),
      });
      onCreated(acc);
    } catch (e) {
      notifyError(t('registerSe.saveFailed'), e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={subOverlayStyle}
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div style={subModalStyle}>
        <div style={headerStyle}>
          <h3 style={{ margin: 0, fontSize: 15, color: '#fff' }}>
            {t('registerSe.title')}
          </h3>
          <button
            style={closeBtnStyle}
            onClick={onCancel}
            aria-label={t('common:actions.close')}
            title={t('common:actions.close')}
          >
            ×
          </button>
        </div>
        <div
          style={{
            padding: '12px 16px',
            color: '#bbb',
            fontSize: 12,
            lineHeight: 1.6,
          }}
        >
          {t('registerSe.hint')}{' '}
          <a
            href="https://streamelements.com/dashboard/account/channels"
            target="_blank"
            rel="noreferrer"
            style={linkStyle}
          >
            {t('registerSe.hintLink')}
          </a>
          .
        </div>
        <div
          style={{
            padding: '4px 16px 12px',
            display: 'grid',
            gridTemplateColumns: '110px 1fr',
            gap: '8px 10px',
            alignItems: 'center',
          }}
        >
          <label style={labelStyle}>{t('registerSe.fields.label')}</label>
          <input
            style={inputStyle}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
          <label style={labelStyle}>{t('registerSe.fields.jwt')}</label>
          <input
            style={inputStyle}
            value={jwt}
            onChange={(e) => setJwt(e.target.value)}
            type="password"
            autoComplete="off"
          />
          <label style={labelStyle}>{t('registerSe.fields.channelId')}</label>
          <input
            style={inputStyle}
            value={channelId}
            onChange={(e) => setChannelId(e.target.value)}
            autoComplete="off"
          />
        </div>
        <div
          style={{
            padding: '4px 16px 16px',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 8,
          }}
        >
          <button style={secondaryBtnStyle} onClick={onCancel} disabled={busy}>
            {t('registerSe.cancel')}
          </button>
          <button style={primaryBtnStyle} onClick={handleSave} disabled={busy}>
            {t('registerSe.save')}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── App picker (when multiple Twitch apps exist) ────────────────────────────

function PickAppDialog({
  apps,
  onCancel,
  onPick,
}: {
  apps: OverliveAppCredentialRecord[];
  onCancel: () => void;
  onPick: (id: string) => void;
}) {
  const { t } = useTranslation('accounts');
  useEscapeKey(onCancel);
  return (
    <div
      style={subOverlayStyle}
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div style={{ ...subModalStyle, maxWidth: 420 }}>
        <div style={headerStyle}>
          <h3 style={{ margin: 0, fontSize: 15, color: '#fff' }}>
            {t('pickApp.title')}
          </h3>
          <button
            style={closeBtnStyle}
            onClick={onCancel}
            aria-label={t('common:actions.close')}
            title={t('common:actions.close')}
          >
            ×
          </button>
        </div>
        <div style={{ padding: '8px 0' }}>
          {apps.map((app) => (
            <div
              key={app.id}
              style={{ ...rowStyle, cursor: 'pointer' }}
              onClick={() => onPick(app.id)}
            >
              <div style={{ flex: 1 }}>
                <div style={rowTitleStyle}>{app.label}</div>
                <div style={rowSubStyle}>
                  <code style={{ color: '#9a9a9a' }}>{app.clientId}</code>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────

const panelHeaderStyle: React.CSSProperties = {
  padding: '0 0 12px',
  borderBottom: '1px solid #2a2a2a',
};
const subOverlayStyle: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(0,0,0,0.5)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 1100,
};
const subModalStyle: React.CSSProperties = {
  background: '#1c1c1c',
  border: '1px solid #333',
  borderRadius: 8,
  width: '90%',
  maxWidth: 480,
  fontFamily: 'system-ui, sans-serif',
};
const headerStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '12px 16px',
  borderBottom: '1px solid #2a2a2a',
};
const closeBtnStyle: React.CSSProperties = {
  background: 'none',
  border: 'none',
  color: '#777',
  cursor: 'pointer',
  fontSize: 20,
  padding: 0,
  lineHeight: 1,
};
export const sectionStyle: React.CSSProperties = {
  padding: '12px 16px',
  borderBottom: '1px solid #2a2a2a',
};
export const sectionHeaderStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  fontSize: 11,
  fontWeight: 700,
  color: '#888',
  textTransform: 'uppercase',
  letterSpacing: 0.5,
  marginBottom: 8,
};
export const emptyStateStyle: React.CSSProperties = {
  fontSize: 12,
  color: '#666',
  fontStyle: 'italic',
  padding: '8px 0',
};
export const rowStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '8px 10px',
  borderRadius: 4,
  margin: '2px 0',
  background: '#202020',
};
export const rowTitleStyle: React.CSSProperties = {
  fontSize: 13,
  color: '#e0e0e0',
  fontWeight: 500,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};
export const rowSubStyle: React.CSSProperties = {
  fontSize: 11,
  color: '#777',
  marginTop: 2,
};
export const primaryBtnStyle: React.CSSProperties = {
  background: '#2563eb',
  border: 'none',
  color: '#fff',
  borderRadius: 4,
  padding: '4px 10px',
  cursor: 'pointer',
  fontSize: 12,
  fontWeight: 500,
};
export const secondaryBtnStyle: React.CSSProperties = {
  background: '#2a2a2a',
  border: '1px solid #3a3a3a',
  color: '#ccc',
  borderRadius: 4,
  padding: '4px 10px',
  cursor: 'pointer',
  fontSize: 12,
};
export const dangerBtnStyle: React.CSSProperties = {
  background: 'none',
  border: 'none',
  color: '#666',
  cursor: 'pointer',
  fontSize: 14,
  padding: '2px 6px',
  lineHeight: 1,
};
export const labelStyle: React.CSSProperties = {
  fontSize: 11,
  color: '#888',
  textAlign: 'right',
};
export const inputStyle: React.CSSProperties = {
  background: '#0e0e0e',
  border: '1px solid #2a2a2a',
  color: '#e0e0e0',
  borderRadius: 3,
  padding: '5px 8px',
  fontSize: 12,
  fontFamily: 'inherit',
};
const linkStyle: React.CSSProperties = {
  color: '#4a90d9',
  textDecoration: 'none',
};
export const codeStyle: React.CSSProperties = {
  background: '#0a0a0a',
  padding: '1px 4px',
  borderRadius: 3,
  color: '#9a9a9a',
  fontSize: 11,
};

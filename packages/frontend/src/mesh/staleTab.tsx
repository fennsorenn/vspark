/**
 * "This page is out of date": shown when the tab's own server refuses the
 * mesh link because their versions differ (mesh protocol or models version,
 * see `VersionMsg` in @fennsorenn/mesh). Typical case: vspark was updated and
 * restarted while this page stayed open. Nothing is exchanged with the server
 * until the page is reloaded, so the notice covers the page.
 *
 * Rendered into its own root so it also shows when the app never rendered
 * (boot waits for subscriptions that a refused link never answers).
 */
import ReactDOM from 'react-dom/client';
import { useTranslation } from 'react-i18next';
import type { MeshPeer } from '@fennsorenn/mesh';

/** Watch the peer's link to `serverPeerId`; show the notice once it is
 *  refused. Returns a stop function. */
export function watchStaleTab(
  peer: MeshPeer,
  serverPeerId: string
): () => void {
  let root: ReactDOM.Root | null = null;
  const check = () => {
    const stale = peer.status().incompatible.some((i) => i.id === serverPeerId);
    if (stale && !root) {
      const el = document.createElement('div');
      document.body.appendChild(el);
      root = ReactDOM.createRoot(el);
      root.render(<StaleTabNotice />);
    }
  };
  check();
  return peer.onStatus(check);
}

function StaleTabNotice() {
  const { t } = useTranslation('common');
  return (
    <div
      role="alertdialog"
      aria-labelledby="vs-stale-tab-title"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100000,
        background: 'rgba(10, 12, 16, 0.85)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: 'sans-serif',
      }}
    >
      <div
        style={{
          maxWidth: 420,
          padding: 24,
          borderRadius: 8,
          background: '#1e2128',
          color: '#e8e8ea',
          boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
        }}
      >
        <h2 id="vs-stale-tab-title" style={{ marginTop: 0, fontSize: 18 }}>
          {t('staleTab.title')}
        </h2>
        <p style={{ lineHeight: 1.5 }}>{t('staleTab.body')}</p>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <button
            className="vs-stale-tab-reload"
            onClick={() => window.location.reload()}
            style={{ padding: '6px 14px', cursor: 'pointer' }}
          >
            {t('staleTab.reload')}
          </button>
          <a
            className="vs-stale-tab-help"
            href="/docs/multiplayer#versions"
            target="_blank"
            rel="noreferrer"
            style={{ color: '#8ab4ff' }}
          >
            {t('staleTab.help')}
          </a>
        </div>
      </div>
    </div>
  );
}

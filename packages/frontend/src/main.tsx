import React from 'react';
import ReactDOM from 'react-dom/client';
import { MeshProvider } from '@fennsorenn/mesh-react';
import App from './App';
import i18n from './i18n';
import { initMeshPeer, pluginsSubscribed } from './mesh/peer';
import { watchStaleTab } from './mesh/staleTab';
import { startPreviewSmoothing } from './previewSmoother';
import { loadPlugins } from './plugins/loader';
import type { PluginDoc } from '@vspark/shared/types';
// Registers the dev-only `dev_facecal()` console command (face heuristic calibration).
import './components/FaceCalibrationWindow';

const root = ReactDOM.createRoot(document.getElementById('root')!);

/** The mesh peer is the app's store, so it exists before the first render:
 *  components reach collections synchronously instead of handling a window
 *  where there is none. Creating it only needs the server's identity; until
 *  that answers, say so and keep trying. */
async function boot(): Promise<void> {
  for (;;) {
    try {
      const { peer, serverPeerId, collections } = await initMeshPeer();
      // A server of another version refuses the link: say so (also while the
      // boot below waits for subscriptions that will never answer).
      watchStaleTab(peer, serverPeerId);
      // Plugin kinds / response types / composites must be registered before
      // the first render reads the registries. Failures are logged, not fatal.
      const plugins = collections.plugin!;
      await loadPlugins({
        serverPeerId,
        ready: pluginsSubscribed,
        all: () => plugins.all() as unknown as PluginDoc[],
        observe: (cb) => plugins.observe('**', cb),
      });
      startPreviewSmoothing(peer);
      root.render(
        <React.StrictMode>
          <MeshProvider peer={peer}>
            <App />
          </MeshProvider>
        </React.StrictMode>
      );
      return;
    } catch {
      root.render(
        <p style={{ fontFamily: 'sans-serif', padding: 24 }}>
          {i18n.t('common:connecting')}
        </p>
      );
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

void boot();

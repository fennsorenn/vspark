import react from '@vitejs/plugin-react';
import istanbul from 'vite-plugin-istanbul';
import { defineConfig, type ProxyOptions, type PluginOption } from 'vite';
import type { ServerResponse } from 'http';
import type { Socket } from 'net';
import { fileURLToPath, URL } from 'url';

function shared(file: string) {
  return fileURLToPath(new URL(`../shared/src/${file}`, import.meta.url));
}

// Port overrides let a second frontend instance proxy to a second backend for
// two-peer multiplayer testing (see .vscode/launch.json "Multiplayer …" configs).
const devPort = Number(process.env.VITE_DEV_PORT) || 5173;
const backendPort = Number(process.env.VITE_BACKEND_PORT) || 3001;

// Keep `vite` alive when the proxy target hiccups: the backend restarting
// (ECONNREFUSED) or a client/socket dropping mid-request or mid-WS-stream
// (ECONNRESET / EPIPE / "socket has been ended") surfaces as a proxy `error`
// event. Without a handler that swallows it, the error bubbles up as an uncaught
// exception and kills the whole dev server. Log it once, best-effort close the
// client side, and carry on.
const resilientProxy: ProxyOptions['configure'] = (proxy) => {
  proxy.on('error', (err: NodeJS.ErrnoException, _req, target) => {
    console.warn(`[vite proxy] ${err.code ?? err.message} → :${backendPort}`);
    try {
      if (target && 'writeHead' in target) {
        const res = target as ServerResponse;
        if (!res.headersSent)
          res.writeHead(502, { 'content-type': 'text/plain' });
        res.end('proxy error');
      } else if (target && 'destroy' in target) {
        (target as Socket).destroy();
      }
    } catch {
      /* socket already gone — nothing to clean up */
    }
  });
};

// Vendored Live2D Cubism Web Framework (git submodule). tsc resolves the
// `@cubism/framework/*` specifiers to ambient declarations (src/types/
// cubism-framework.d.ts); Vite resolves them to the real submodule source here
// for the actual bundle.
function cubism(sub: string) {
  return fileURLToPath(
    new URL(`./vendor/CubismWebFramework/src/${sub}`, import.meta.url)
  );
}

export default defineConfig({
  // ES-module workers: the Live2D worker imports the Cubism framework
  // dynamically, after the Core is loaded (the IIFE default can't split code).
  worker: { format: 'es' },
  // The dev server compiles for `esnext`, which passes the shared models'
  // standard decorators (`@model`, `@field`) through untouched, and browsers
  // can't parse them yet. es2022 makes esbuild lower them (the build already
  // targets es2020).
  esbuild: { target: 'es2022' },
  // Istanbul instrumentation for e2e code coverage. Gated on COVERAGE so it
  // NEVER touches the production build — only the e2e coverage run sets it
  // (see e2e/playwright.config.ts). Coverage shows up on window.__coverage__.
  plugins: [
    react(),
    ...(process.env.COVERAGE
      ? [
          istanbul({
            include: 'src/*',
            extension: ['.ts', '.tsx'],
            requireEnv: false,
          }) as PluginOption,
        ]
      : []),
  ],
  server: {
    port: devPort,
    host: '0.0.0.0',
    proxy: {
      '/api': {
        target: `http://localhost:${backendPort}`,
        // Pass the browser's address on: mesh enrollment decides "same
        // machine or pairing code" by it, and every proxied request would
        // otherwise look local.
        xfwd: true,
        configure: resilientProxy,
      },
      '/ws': {
        target: `ws://localhost:${backendPort}`,
        ws: true,
        configure: resilientProxy,
      },
      '/mesh': {
        target: `ws://localhost:${backendPort}`,
        ws: true,
        configure: resilientProxy,
      },
      '/uploads': {
        target: `http://localhost:${backendPort}`,
        configure: resilientProxy,
      },
      // A plugin's editor files (shared / ui entries, locales, help).
      '/plugin-files': {
        target: `http://localhost:${backendPort}`,
        configure: resilientProxy,
      },
    },
  },
  build: {
    outDir: '../../packages/backend/dist/public',
    emptyOutDir: true,
  },
  resolve: {
    // One React, also for packages linked from another checkout (mesh-react
    // brings its own there): hooks throw when there are two.
    dedupe: ['react', 'react-dom'],
    // More-specific aliases must come before less-specific ones.
    alias: [
      {
        find: '@vspark/shared/clipPlayback',
        replacement: shared('clipPlayback.ts'),
      },
      { find: '@vspark/shared/spawn', replacement: shared('spawn.ts') },
      {
        find: '@vspark/shared/idMap',
        replacement: shared('idMap.ts'),
      },
      { find: /^@cubism\/framework\/(.*)/, replacement: cubism('$1') },
      {
        find: '@vspark/shared/signal_types',
        replacement: shared('signal_types.ts'),
      },
      { find: '@vspark/shared/signal', replacement: shared('signal.ts') },
      {
        find: '@vspark/shared/node_decorators',
        replacement: shared('node_decorators.ts'),
      },
      { find: '@vspark/shared/node', replacement: shared('node.ts') },
      { find: '@vspark/shared/inference', replacement: shared('inference.ts') },
      {
        find: '@vspark/shared/infer_nodes',
        replacement: shared('infer_nodes.ts'),
      },
      { find: '@vspark/shared/schema', replacement: shared('schema.ts') },
      { find: '@vspark/shared/arkit', replacement: shared('arkit_tables.ts') },
      {
        find: '@vspark/shared/paramPaths',
        replacement: shared('paramPaths.ts'),
      },
      {
        find: '@vspark/shared/cameraEffects',
        replacement: shared('cameraEffects.ts'),
      },
      {
        find: '@vspark/shared/feedValidation',
        replacement: shared('feedValidation.ts'),
      },
      { find: '@vspark/shared/style_rig', replacement: shared('style_rig.ts') },
      {
        find: '@vspark/shared/blendshapeLimits',
        replacement: shared('blendshapeLimits.ts'),
      },
      {
        find: '@vspark/shared/emotionDetection',
        replacement: shared('emotionDetection.ts'),
      },
      {
        find: '@vspark/shared/trackingMix',
        replacement: shared('trackingMix.ts'),
      },
      { find: '@vspark/shared/sync', replacement: shared('sync.ts') },
      { find: '@vspark/shared/models', replacement: shared('models.ts') },
      {
        find: '@vspark/shared/orderKeys',
        replacement: shared('orderKeys.ts'),
      },
      {
        find: '@vspark/shared/legacyMesh',
        replacement: shared('legacyMesh.ts'),
      },
      { find: '@vspark/shared/live2d', replacement: shared('live2d.ts') },
      { find: '@vspark/shared/actions', replacement: shared('actions.ts') },
      {
        find: '@vspark/shared/composites',
        replacement: shared('composites.ts'),
      },
      {
        find: '@vspark/shared/variables',
        replacement: shared('variables.ts'),
      },
      { find: '@vspark/shared/visemes', replacement: shared('visemes.ts') },
      {
        find: '@vspark/shared/mediaPlayback',
        replacement: shared('mediaPlayback.ts'),
      },
      {
        find: '@vspark/shared/audioOutput',
        replacement: shared('audioOutput.ts'),
      },
      {
        find: '@vspark/shared/videoOutput',
        replacement: shared('videoOutput.ts'),
      },
      {
        find: '@vspark/shared/looks',
        replacement: shared('looks.ts'),
      },
      {
        find: '@vspark/shared/placement',
        replacement: shared('placement.ts'),
      },
      { find: '@vspark/shared', replacement: shared('types.ts') },
    ],
  },
});

import { build } from 'esbuild';
import { copyFileSync, existsSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Must mirror the exports map in ../shared/package.json one-for-one.
// esbuild's alias matching is prefix-based, so a missing subpath entry
// gets greedily caught by the bare `@vspark/shared` alias below and
// appended onto types.ts — esbuild then tries to read types.ts as a
// directory and the build fails.
const SHARED_ALIAS = {
  '@vspark/shared/signal_types': '../shared/src/signal_types.ts',
  '@vspark/shared/signal': '../shared/src/signal.ts',
  '@vspark/shared/node_decorators': '../shared/src/node_decorators.ts',
  '@vspark/shared/node': '../shared/src/node.ts',
  '@vspark/shared/inference': '../shared/src/inference.ts',
  '@vspark/shared/infer_nodes': '../shared/src/infer_nodes.ts',
  '@vspark/shared/schema': '../shared/src/schema.ts',
  '@vspark/shared/arkit': '../shared/src/arkit_tables.ts',
  '@vspark/shared/paramPaths': '../shared/src/paramPaths.ts',
  '@vspark/shared/cameraEffects': '../shared/src/cameraEffects.ts',
  '@vspark/shared/feedValidation': '../shared/src/feedValidation.ts',
  '@vspark/shared/sync': '../shared/src/sync.ts',
  '@vspark/shared/models': '../shared/src/models.ts',
  '@vspark/shared/orderKeys': '../shared/src/orderKeys.ts',
  '@vspark/shared/legacyMesh': '../shared/src/legacyMesh.ts',
  '@vspark/shared/clipPlayback': '../shared/src/clipPlayback.ts',
  '@vspark/shared/spawn': '../shared/src/spawn.ts',
  '@vspark/shared/mediaPlayback': '../shared/src/mediaPlayback.ts',
  '@vspark/shared/audioOutput': '../shared/src/audioOutput.ts',
  '@vspark/shared/videoOutput': '../shared/src/videoOutput.ts',
  '@vspark/shared/looks': '../shared/src/looks.ts',
  '@vspark/shared/placement': '../shared/src/placement.ts',
  '@vspark/shared/idMap': '../shared/src/idMap.ts',
  '@vspark/shared/style_rig': '../shared/src/style_rig.ts',
  '@vspark/shared/blendshapeLimits': '../shared/src/blendshapeLimits.ts',
  '@vspark/shared/trackingMix': '../shared/src/trackingMix.ts',
  '@vspark/shared/live2d': '../shared/src/live2d.ts',
  '@vspark/shared/actions': '../shared/src/actions.ts',
  '@vspark/shared/composites': '../shared/src/composites.ts',
  '@vspark/shared/variables': '../shared/src/variables.ts',
  '@vspark/shared/visemes': '../shared/src/visemes.ts',
  '@vspark/shared/emotionDetection': '../shared/src/emotionDetection.ts',
  '@vspark/shared': '../shared/src/types.ts',
};

const COMMON = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  tsconfig: 'tsconfig.json',
  // Native addon for global hotkeys: node-gyp-build loads its per-platform
  // .node prebuild relative to its own package dir, so it can't be inlined.
  // Kept external and required at runtime from node_modules (staged by
  // scripts/stageKeyHook.mjs); the HotkeyManager loads it with a guarded
  // dynamic import and reports a failure if it can't be resolved.
  // sharp (picture decoding for colour sets) likewise: its binding and
  // libvips come as per-platform packages it loads from beside itself
  // (staged by scripts/stageSharp.mjs; loaded in src/pictures/colours.ts).
  external: ['uiohook-napi', 'sharp'],
  alias: SHARED_ALIAS,
  define: { 'import.meta.url': '__importMetaUrl' },
  banner: {
    js: `const __importMetaUrl = require('url').pathToFileURL(__filename).href;`,
  },
};

// Bundle all TS/JS into a single CJS file. sqlite-wasm is pure JS; the native
// addons (uiohook-napi, sharp) are external, see COMMON.
await build({
  ...COMMON,
  entryPoints: ['src/index.ts'],
  outfile: 'dist/bundle.cjs',
});

// Standalone stdio MCP server (the `vspark-mcp` bin) for external AI clients.
await build({
  ...COMMON,
  entryPoints: ['src/mcp/stdio.ts'],
  outfile: 'dist/mcp-stdio.cjs',
});

// Copy the sqlite-wasm .wasm file next to the bundle.
// Location varies: package root in local installs, dist/ subdir in pnpm store.
const wasmCandidates = [
  join(__dirname, 'node_modules/node-sqlite3-wasm/node-sqlite3-wasm.wasm'),
  join(__dirname, 'node_modules/node-sqlite3-wasm/dist/node-sqlite3-wasm.wasm'),
];
const wasmSrc = wasmCandidates.find(existsSync);
if (!wasmSrc)
  throw new Error('Could not locate node-sqlite3-wasm.wasm in node_modules');
mkdirSync('dist', { recursive: true });
copyFileSync(wasmSrc, 'dist/node-sqlite3-wasm.wasm');

console.log('Bundle complete: dist/bundle.cjs + dist/node-sqlite3-wasm.wasm');

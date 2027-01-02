import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'url';

// Resolve `@vspark/shared/*` to the monorepo source, mirroring vite.config.ts.
// Keep this list in sync with vite.config.ts's resolve.alias — the frontend
// imports shared subpaths that aren't installed as a node_modules dependency,
// so without these aliases vitest can't resolve them (e.g. @vspark/shared/sync).
const shared = (file: string) =>
  fileURLToPath(new URL(`../shared/src/${file}`, import.meta.url));

// Vendored Live2D Cubism Web Framework (git submodule) — mirror vite.config.ts's
// alias so a test that transitively imports Live2DRuntime (which dynamically
// imports `@cubism/framework/*`) can resolve the specifier instead of failing to
// load the whole module graph.
const cubism = (sub: string) =>
  fileURLToPath(
    new URL(`./vendor/CubismWebFramework/src/${sub}`, import.meta.url)
  );

export default defineConfig({
  plugins: [react()],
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
  test: {
    include: ['test/**/*.test.{ts,tsx}'],
    environment: 'jsdom',
    setupFiles: ['../shared/test/setup.ts', './test/setup.ts'],
    coverage: {
      provider: 'istanbul',
      include: ['src/**/*.{ts,tsx}'],
      // Exclude R3F/WebGL render paths — these are exercised by the e2e tier
      // (Playwright/WebGL) and cannot be meaningfully instrumented under jsdom.
      // Also exclude the process entrypoint (main.tsx) and ambient type declarations.
      exclude: [
        'src/main.tsx',
        '**/*.d.ts',
        // R3F canvas and scene components
        'src/components/editor/Viewport.tsx',
        'src/components/Avatar.tsx',
        'src/components/Scene.tsx',
        'src/components/SafeEnvironment.tsx',
        'src/components/editor/CameraCanvas.tsx',
        'src/components/editor/FittedOrthoCamera.tsx',
        'src/components/editor/ComposeSceneInteractions.tsx',
        'src/pages/ViewerPage.tsx',
        // Three.js / WebGL render utilities
        'src/components/editor/DepthEdgeEffect.ts',
        'src/components/editor/GodRaysEffectFixed.ts',
        'src/components/editor/videoFx.ts',
        'src/components/editor/materialOverrides.ts',
        'src/animPreview.ts',
        'src/animRegistry.ts',
        'src/calibration.ts',
        'src/modelThumb.ts',
        'src/poseFilter.ts',
        'src/particleUtils.ts',
        'src/previewSmoother.ts',
      ],
      reporter: ['text-summary', 'json-summary'],
      // Ratchet gate (Phase 7): set just below achieved numbers so coverage
      // can't silently regress. Raise these as coverage grows.
      // Achieved on 2026-06-16: statements 11.69%, branches 10.16%,
      // functions 12.56%, lines 11.73%.
      thresholds: {
        statements: 10,
        branches: 9,
        functions: 11,
        lines: 10,
      },
    },
  },
});

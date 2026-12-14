#!/usr/bin/env node
/**
 * Stage the global keyboard hook into a release directory.
 *
 *   node packages/backend/scripts/stageKeyHook.mjs <releaseDir> <platform>
 *
 * `uiohook-napi` is a native addon: its `.node` prebuild is loaded by
 * `node-gyp-build` relative to the package dir, so it can't be inlined into
 * bundle.cjs. bundle.mjs marks it external and the HotkeyManager loads it with
 * a guarded `import()`, which Node resolves from bundle.cjs's directory — so
 * the package has to sit in `<releaseDir>/node_modules/`. Without it,
 * `system_hotkey` nodes never fire and the editor shows the hook as failed.
 *
 * Copies the package (its `dist/`, license and only the prebuild for
 * `<platform>`) and its one dependency, `node-gyp-build`. The prebuilds are
 * N-API, so they load in the Node runtime the release ships.
 */
import { cpSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Release platform → node-gyp-build's prebuild folder. */
const PREBUILD_FOR = {
  'win-x64': 'win32-x64',
  'win-arm64': 'win32-arm64',
  'linux-x64': 'linux-x64',
  'linux-arm64': 'linux-arm64',
  'darwin-x64': 'darwin-x64',
  'darwin-arm64': 'darwin-arm64',
};

const [releaseDir, platform] = process.argv.slice(2);
const prebuild = PREBUILD_FOR[platform];
if (!releaseDir || !prebuild) {
  console.error(
    `usage: stageKeyHook.mjs <releaseDir> <platform>  (platform: ${Object.keys(PREBUILD_FOR).join(', ')})`
  );
  process.exit(2);
}

const backendDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = (name, from) =>
  dirname(
    createRequire(join(from, 'package.json')).resolve(`${name}/package.json`)
  );

const hookSrc = pkgDir('uiohook-napi', backendDir);
const gypSrc = pkgDir('node-gyp-build', hookSrc);
const modules = join(resolve(releaseDir), 'node_modules');

// pnpm links packages out of its store — copy the real files, not the links.
const copy = (src, dest) =>
  cpSync(src, dest, { recursive: true, dereference: true });

const hookDest = join(modules, 'uiohook-napi');
rmSync(hookDest, { recursive: true, force: true });
mkdirSync(join(hookDest, 'prebuilds'), { recursive: true });
for (const f of ['package.json', 'LICENSE', 'dist'])
  if (existsSync(join(hookSrc, f))) copy(join(hookSrc, f), join(hookDest, f));
copy(
  join(hookSrc, 'prebuilds', prebuild),
  join(hookDest, 'prebuilds', prebuild)
);

const gypDest = join(modules, 'node-gyp-build');
rmSync(gypDest, { recursive: true, force: true });
copy(gypSrc, gypDest);

// Releases before the switch shipped node-global-key-listener (and its
// WinKeyServer.exe) here; drop it from a staged tree if present.
for (const old of ['node-global-key-listener', 'sudo-prompt'])
  rmSync(join(modules, old), { recursive: true, force: true });

const addon = join(hookDest, 'prebuilds', prebuild, 'uiohook-napi.node');
console.log(
  `[stageKeyHook] ${platform}: uiohook-napi + node-gyp-build → ${modules} ` +
    `(${prebuild}, ${(statSync(addon).size / 1e3).toFixed(0)} kB)`
);

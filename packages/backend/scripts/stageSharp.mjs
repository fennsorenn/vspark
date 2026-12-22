#!/usr/bin/env node
/**
 * Stage sharp (picture decoding for colour sets) into a release directory.
 *
 *   node packages/backend/scripts/stageSharp.mjs <releaseDir> <platform>
 *
 * sharp is a native addon: its binding and libvips come as per-platform
 * packages (`@img/sharp-<platform>`, on Linux also
 * `@img/sharp-libvips-<platform>`) that sharp loads from beside itself, so it
 * can't be inlined into bundle.cjs. bundle.mjs marks it external and
 * src/pictures/colours.ts loads it with a guarded `import()`, which Node
 * resolves from bundle.cjs's directory — so sharp, its JS dependencies and
 * this platform's packages have to sit in `<releaseDir>/node_modules/`.
 * Without them pictures give no colours (sets use their fallbacks).
 *
 * pnpm installs only the host's platform packages, so this runs on a runner
 * of the release's own platform (the release matrix does). The binding is
 * N-API, so it loads in the Node runtime the release ships.
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Release platform → sharp's platform package suffix. */
const SHARP_FOR = {
  'win-x64': 'win32-x64',
  'win-arm64': 'win32-arm64',
  'linux-x64': 'linux-x64',
  'linux-arm64': 'linux-arm64',
  'darwin-x64': 'darwin-x64',
  'darwin-arm64': 'darwin-arm64',
};

const [releaseDir, platform] = process.argv.slice(2);
const plat = SHARP_FOR[platform];
if (!releaseDir || !plat) {
  console.error(
    `usage: stageSharp.mjs <releaseDir> <platform>  (platform: ${Object.keys(SHARP_FOR).join(', ')})`
  );
  process.exit(2);
}

const backendDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const modules = join(resolve(releaseDir), 'node_modules');
/** A package's directory as Node would find it from `from` (a package
 *  dir), or null. Looked up by folder: packages may hide package.json
 *  behind their exports map. */
const pkgDir = (name, from) => {
  const req = createRequire(join(from, 'package.json'));
  for (const dir of req.resolve.paths(name) ?? []) {
    const cand = join(dir, name);
    // The real folder: pnpm places a package's dependencies beside it in
    // its store entry, not beside the link.
    if (existsSync(join(cand, 'package.json'))) return realpathSync(cand);
  }
  return null;
};
/** pnpm links packages out of its store — copy the real files. */
const copy = (src, dest) =>
  cpSync(src, dest, { recursive: true, dereference: true });

const staged = new Set();
/** Copies package `name` (resolved from `from`) and, recursively, its
 *  dependencies. Sources and build files stay behind. */
function stage(name, from, required = true) {
  if (staged.has(name)) return;
  const src = pkgDir(name, from);
  if (!src) {
    if (required) {
      console.error(`[stageSharp] ${name} is not installed (from ${from})`);
      process.exit(1);
    }
    return;
  }
  staged.add(name);
  const dest = join(modules, name);
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  copy(src, dest);
  for (const junk of ['src', 'install', 'binding.gyp'])
    rmSync(join(dest, junk), { recursive: true, force: true });
  const pkg = JSON.parse(readFileSync(join(src, 'package.json'), 'utf8'));
  for (const dep of Object.keys(pkg.dependencies ?? {})) stage(dep, src);
  // Optional dependencies only where they are this platform's (the
  // binding's libvips); sharp's own list names every platform.
  if (name !== 'sharp')
    for (const dep of Object.keys(pkg.optionalDependencies ?? {}))
      stage(dep, src, false);
}

const sharpDir = pkgDir('sharp', backendDir);
if (!sharpDir) {
  console.error('[stageSharp] sharp is not installed in packages/backend');
  process.exit(1);
}
stage('sharp', backendDir);
// This platform's binding; libvips is its dependency on Linux and macOS
// (bundled into the binding package on Windows).
stage(`@img/sharp-${plat}`, sharpDir);

const binding = join(modules, '@img', `sharp-${plat}`, 'lib');
if (!existsSync(binding)) {
  console.error(`[stageSharp] no binding staged at ${binding}`);
  process.exit(1);
}
console.log(`[stageSharp] ${platform}: ${[...staged].join(', ')} → ${modules}`);

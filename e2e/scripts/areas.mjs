#!/usr/bin/env node
/**
 * Run e2e specs by app area, or only the areas a change affects.
 *
 *   node scripts/areas.mjs list                 areas, their spec counts
 *   node scripts/areas.mjs check                every spec belongs to an area (exit 1 if not)
 *   node scripts/areas.mjs affected [ref]       specs affected by the diff against ref (default origin/dev)
 *   node scripts/areas.mjs area <name...>       specs of the named areas
 *
 * `affected` and `area` print the spec list; with `--run` they start
 * Playwright on it (extra arguments after `--` go to Playwright, e.g.
 * `-- --reporter=line`). Pass PW_FRONTEND_PORT / PW_BACKEND_PORT as usual.
 *
 * The map lives in e2e/areas.json. `affected` diffs the working tree
 * (committed, staged, unstaged and untracked files) against the merge base
 * with ref:
 *   - an ignored file (docs, unit tests, tooling) selects nothing;
 *   - a changed spec selects itself;
 *   - a core file selects every spec;
 *   - a file in one or more areas selects those areas' specs;
 *   - any other file selects every spec and is reported, so the map can be
 *     extended — an unknown file is never silently skipped.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const E2E = join(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = join(E2E, '..');
const TESTS = join(E2E, 'tests');
const MAP = JSON.parse(readFileSync(join(E2E, 'areas.json'), 'utf8'));

/** Glob → RegExp: `**` any depth (incl. none), `*` within a segment. */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++;
        if (glob[i + 1] === '/') {
          i++;
          re += '(?:.*/)?';
        } else re += '.*';
      } else re += '[^/]*';
    } else if ('.+?^${}()|[]\\'.includes(c)) re += '\\' + c;
    else re += c;
  }
  return new RegExp('^' + re + '$');
}

const matcher = (globs) => {
  const res = (globs ?? []).map(globToRegExp);
  return (path) => res.some((r) => r.test(path));
};

const isCore = matcher(MAP.core);
const isIgnored = matcher(MAP.ignore);
const areas = Object.entries(MAP.areas).map(([name, a]) => ({
  name,
  description: a.description ?? '',
  specs: a.specs,
  touches: matcher(a.sources),
}));

const allSpecs = () =>
  readdirSync(TESTS)
    .filter((f) => f.endsWith('.spec.ts'))
    .sort();

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' })
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

function changedFiles(ref) {
  const [base] = git(['merge-base', ref, 'HEAD']);
  const files = new Set([
    ...git(['diff', '--name-only', base]),
    ...git(['ls-files', '--others', '--exclude-standard']),
  ]);
  return [...files].sort();
}

function affected(ref) {
  const specs = new Set();
  const reasons = [];
  const unmapped = [];
  let all = null;
  const present = new Set(allSpecs());
  for (const f of changedFiles(ref)) {
    const specMatch = /^e2e\/tests\/([^/]+\.spec\.ts)$/.exec(f);
    if (specMatch) {
      if (present.has(specMatch[1])) specs.add(specMatch[1]);
      reasons.push(`${f} → itself`);
      continue;
    }
    if (isIgnored(f)) continue;
    if (isCore(f)) {
      all ??= `core file ${f}`;
      continue;
    }
    const hit = areas.filter((a) => a.touches(f));
    if (!hit.length) {
      unmapped.push(f);
      all ??= `unmapped file ${f}`;
      continue;
    }
    for (const a of hit) for (const s of a.specs) specs.add(s);
    reasons.push(`${f} → ${hit.map((a) => a.name).join(', ')}`);
  }
  if (all) return { specs: allSpecs(), reasons, unmapped, all };
  return {
    specs: [...specs].filter((s) => present.has(s)).sort(),
    reasons,
    unmapped,
    all: null,
  };
}

function check() {
  const listed = new Map();
  for (const a of areas)
    for (const s of a.specs) listed.set(s, [...(listed.get(s) ?? []), a.name]);
  const missing = allSpecs().filter((s) => !listed.has(s));
  const stale = [...listed.keys()].filter((s) => !existsSync(join(TESTS, s)));
  for (const s of stale)
    console.warn(`warning: areas.json lists ${s}, which doesn't exist (yet)`);
  if (missing.length) {
    console.error(
      `These specs are in no area — add them to e2e/areas.json:\n  ${missing.join('\n  ')}`
    );
    return 1;
  }
  console.log(`OK: all ${allSpecs().length} specs belong to an area.`);
  return 0;
}

// Playwright reuses a server already on its port (reuseExistingServer), so
// with the default ports a running dev stack (5173 / 3001) would get the
// test seeds in its real database. Refuse unless the ports are set.
function portInUse(port) {
  const probe = `const s=require('net').createServer();s.once('error',()=>process.exit(1));s.listen(${port},()=>s.close(()=>process.exit(0)))`;
  return spawnSync(process.execPath, ['-e', probe]).status === 1;
}

function defaultPortsBusy() {
  if (process.env.CI) return false;
  if (process.env.PW_FRONTEND_PORT && process.env.PW_BACKEND_PORT) return false;
  const busy = [
    !process.env.PW_FRONTEND_PORT && 5173,
    !process.env.PW_BACKEND_PORT && 3001,
  ].filter((p) => p && portInUse(p));
  if (!busy.length) return false;
  console.error(
    `${busy.length > 1 ? 'Ports' : 'Port'} ${busy.join(' and ')} ${busy.length > 1 ? 'are' : 'is'} in use (a dev stack?). Playwright would reuse it and seed its database.\n` +
      'Set PW_FRONTEND_PORT and PW_BACKEND_PORT to free ports, e.g. PW_FRONTEND_PORT=5391 PW_BACKEND_PORT=3191.'
  );
  return true;
}

function run(specs, extra) {
  if (!specs.length) {
    console.log('No e2e specs affected.');
    return 0;
  }
  if (defaultPortsBusy()) return 2;
  const r = spawnSync(
    'npx',
    ['playwright', 'test', ...specs.map((s) => `tests/${s}`), ...extra],
    { cwd: E2E, stdio: 'inherit', env: process.env }
  );
  return r.status ?? 1;
}

const argv = process.argv.slice(2);
const dd = argv.indexOf('--');
const extra = dd >= 0 ? argv.slice(dd + 1) : [];
const args = (dd >= 0 ? argv.slice(0, dd) : argv).filter((a) => a !== '--run');
const doRun = argv.slice(0, dd >= 0 ? dd : undefined).includes('--run');
const [cmd, ...rest] = args;

let code = 0;
if (cmd === 'list') {
  for (const a of areas)
    console.log(
      `${a.name.padEnd(10)} ${String(a.specs.length).padStart(3)} specs  ${a.description}`
    );
} else if (cmd === 'check') {
  code = check();
} else if (cmd === 'affected') {
  const ref = rest[0] ?? 'origin/dev';
  const r = affected(ref);
  for (const line of r.reasons) console.error(`  ${line}`);
  if (r.unmapped.length)
    console.error(
      `Not in e2e/areas.json (running everything; please add them):\n  ${r.unmapped.join('\n  ')}`
    );
  if (r.all) console.error(`Running all specs: ${r.all}.`);
  console.error(`${r.specs.length} of ${allSpecs().length} specs.`);
  if (doRun) code = run(r.specs, extra);
  else console.log(r.specs.join('\n'));
} else if (cmd === 'area') {
  const unknown = rest.filter((n) => !MAP.areas[n]);
  if (!rest.length || unknown.length) {
    console.error(
      `${unknown.length ? `Unknown area: ${unknown.join(', ')}. ` : ''}Areas: ${areas.map((a) => a.name).join(', ')}`
    );
    code = 1;
  } else {
    const present = new Set(allSpecs());
    const specs = [...new Set(rest.flatMap((n) => MAP.areas[n].specs))].filter(
      (s) => present.has(s)
    );
    if (doRun) code = run(specs, extra);
    else console.log(specs.join('\n'));
  }
} else {
  console.error(
    'Usage: areas.mjs list | check | affected [ref] [--run] | area <name...> [--run]  [-- <playwright args>]'
  );
  code = 1;
}
process.exitCode = code;

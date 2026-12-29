/**
 * scripts/autoload.mjs: the generator of the lists of annotated classes
 * (dev-notes/plans/mesh-0.3-class-models.md), run on fixture trees, and its
 * `check` mode on the repo's own generated files.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { generate, render, TARGETS } from '../../../scripts/autoload.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

let root: string | null = null;
afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = null;
});

/** A fixture tree: repo-relative path → source. */
function tree(files: Record<string, string>): string {
  root = mkdtempSync(join(tmpdir(), 'autoload-'));
  for (const [p, src] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), src);
  }
  return root;
}

const MODEL = {
  decorator: 'model',
  from: '@m/mesh',
  roots: ['src'],
  out: 'src/list.generated.ts',
  exportName: 'MODELS',
  key: { arg: 0, typeName: 'Name' },
  reexport: true,
  what: 'models',
};

const LOCAL = {
  decorator: 'stored',
  from: 'src/lib/stored.ts',
  roots: ['src'],
  out: 'src/lib/stored.generated.ts',
  exportName: 'STORED',
  what: 'stored types',
};

describe('autoload', () => {
  it('lists the exported classes decorated by the imported decorator, by path', () => {
    const r = tree({
      'src/b/two.ts': `import { model } from '@m/mesh';
@model('two') export class Two {}
@model('three') export class Three {}`,
      'src/a/one.ts': `import { model as m } from '@m/mesh';
@m('one', { channels: ['x'] }) export class One {}`,
      'src/c/ns.ts': `import * as mesh from '@m/mesh';
@mesh.model('four') export class Four {}`,
      // Another module's decorator of the same name, a type-only import,
      // and an undecorated class: none count.
      'src/d/other.ts': `import { model } from './elsewhere.js';
import type { model as t } from '@m/mesh';
@model('no') export class No {}
export class Plain {}`,
    });
    const out: string = render(MODEL, r);
    expect(out).toContain("import { One } from './a/one.js';");
    expect(out).toContain("import { Two, Three } from './b/two.js';");
    expect(out).toContain("import { Four } from './c/ns.js';");
    expect(out).not.toContain('No');
    expect(out).toContain(
      'export const MODELS = [One, Two, Three, Four] as const;'
    );
    expect(out).toContain('export { One, Two, Three, Four };');
    expect(out).toContain(
      "export type Name = 'one' | 'two' | 'three' | 'four';"
    );
  });

  it('matches a decorator from a local module by its resolved path', () => {
    const r = tree({
      'src/lib/stored.ts': 'export function stored() {}',
      'src/x/stored.ts': `import { stored } from '../lib/stored.js';
@stored({ table: 'x' }) export class StoredX {}`,
      'src/y.ts': `import { stored } from './lib/other.js';
@stored({}) export class StoredY {}`,
    });
    const out: string = render(LOCAL, r);
    expect(out).toContain("import { StoredX } from '../x/stored.js';");
    expect(out).toContain('export const STORED = [StoredX] as const;');
    expect(out).not.toContain('StoredY');
  });

  it('aliases a class name declared in two files', () => {
    const r = tree({
      'src/a.ts': `import { model } from '@m/mesh';
@model('a') export class Same {}`,
      'src/b.ts': `import { model } from '@m/mesh';
@model('b') export class Same {}`,
    });
    const out: string = render(MODEL, r);
    expect(out).toContain("import { Same as Same_2 } from './b.js';");
    expect(out).toContain('[Same, Same_2]');
  });

  it('refuses an unexported class, a non-literal key and a duplicate key', () => {
    let r = tree({
      'src/a.ts': `import { model } from '@m/mesh';
@model('a') class Hidden {}`,
    });
    expect(() => render(MODEL, r)).toThrow(
      /src\/a.ts:2: .*named, non-default export/
    );
    rmSync(r, { recursive: true, force: true });
    r = tree({
      'src/a.ts': `import { model } from '@m/mesh';
const T = 'a';
@model(T) export class A {}`,
    });
    expect(() => render(MODEL, r)).toThrow(/string literal/);
    rmSync(r, { recursive: true, force: true });
    r = tree({
      'src/a.ts': `import { model } from '@m/mesh';
@model('a') export class A {}`,
      'src/b.ts': `import { model } from '@m/mesh';
@model('a') export class B {}`,
    });
    expect(() => render(MODEL, r)).toThrow(/declared twice/);
  });

  it('formats its output with Prettier, and writes an empty list when nothing matches', async () => {
    const r = tree({ 'src/a.ts': 'export const x = 1;\n' });
    const out: string = await generate(MODEL, r);
    expect(out).toContain('export const MODELS = [] as const;');
    expect(out).toContain('export type Name = never;');
  });

  it("the repo's generated files are up to date", () => {
    expect(TARGETS.map((t: { out: string }) => t.out)).toEqual([
      'packages/shared/src/models.autoload.generated.ts',
      'packages/backend/src/mesh/stored.autoload.generated.ts',
    ]);
    const res = spawnSync(
      process.execPath,
      [join(REPO, 'scripts/autoload.mjs'), 'check'],
      { encoding: 'utf8' }
    );
    expect(res.stderr).toBe('');
    expect(res.status).toBe(0);
  });
});

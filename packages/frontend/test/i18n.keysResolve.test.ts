import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative, resolve } from 'path';

/**
 * Every literal translation key the frontend asks for exists in both EN and
 * DE. A missing key renders as the raw key ("pairing.label"), which the
 * parity test cannot see: EN and DE can agree on lacking it.
 *
 * Scope: calls of the form `t('key')` / `t('ns:key')` whose key is a plain
 * string literal. Keys built at run time (`t(\`kind.${k}\`)`, `t(variable)`)
 * are out of reach of a static scan and are not checked. A key without a
 * namespace prefix is looked up in the namespaces the file names in
 * `useTranslation(…)` / `getFixedT(…)` (or `common` when it names none), and
 * in the `ns` option when the call passes one. Plural keys resolve through
 * their `_one` / `_other` forms; a key naming an object resolves too
 * (`returnObjects`).
 */

const srcDir = resolve(__dirname, '../src');
const localeDir = join(srcDir, 'i18n/locales');

function loadLocale(lng: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of readdirSync(join(localeDir, lng))) {
    if (!f.endsWith('.json')) continue;
    out[f.replace(/\.json$/, '')] = JSON.parse(
      readFileSync(join(localeDir, lng, f), 'utf-8')
    );
  }
  return out;
}

const locales = { en: loadLocale('en'), de: loadLocale('de') };
const namespaces = new Set(Object.keys(locales.en));

function lookup(root: unknown, key: string): unknown {
  let cur: unknown = root;
  for (const part of key.split('.')) {
    if (typeof cur !== 'object' || cur === null) return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function resolves(lng: 'en' | 'de', ns: string, key: string): boolean {
  const bundle = locales[lng][ns];
  for (const k of [key, `${key}_one`, `${key}_other`]) {
    const v = lookup(bundle, k);
    if (typeof v === 'string' || (typeof v === 'object' && v !== null))
      return true;
  }
  return false;
}

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p));
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

// `useTranslation('ns')`, `useTranslation(['a', 'b'])`, `getFixedT(lng, 'ns')`.
const NS_DECL =
  /(?:useTranslation|getFixedT)\(\s*(?:\w+\s*,\s*)?(\[[^\]]*\]|['"][\w-]+['"])/g;
// `t('key')` / `t("key", { …options })`: group 2 the key, group 3 the options.
const T_CALL = /\bt\(\s*(['"])((?:(?!\1)[^\\\n])+)\1\s*(,\s*\{[^}]*\})?/g;

// Modules that are handed `t` by their caller name no namespace themselves;
// these are the namespaces their callers bind (notify.ts: its doc example).
const PASSED_T_NAMESPACES: Record<string, string[]> = {
  'components/editor/composeArrange.ts': ['compose'],
  'components/editor/signal/connectRefusal.ts': ['signalGraph'],
  'lib/notify.ts': ['sceneGraph'],
};

function fileNamespaces(text: string, file: string): string[] {
  const passed = PASSED_T_NAMESPACES[relative(srcDir, file)];
  if (passed) return passed;
  const found = new Set<string>();
  for (const m of text.matchAll(NS_DECL)) {
    for (const s of m[1].matchAll(/['"]([\w-]+)['"]/g)) found.add(s[1]);
  }
  return found.size ? [...found] : ['common'];
}

// About 2 300 literal keys at the time of writing.
const CHECKED_FLOOR = 2000;

interface Miss {
  file: string;
  key: string;
  lng: string;
}

function findMisses(): { misses: Miss[]; checked: number } {
  const misses: Miss[] = [];
  let checked = 0;
  for (const file of sourceFiles(srcDir)) {
    const text = readFileSync(file, 'utf-8');
    if (!/\bt\(/.test(text)) continue;
    const fileNs = fileNamespaces(text, file);
    for (const m of text.matchAll(T_CALL)) {
      const raw = m[2];
      const opts = m[3] ?? '';
      // Not a translation key: an empty string, a sentence, a path.
      if (!/^[\w-]+(:[\w-]+)?(\.[\w-]+)*$/.test(raw)) continue;
      let candidates: [string, string][];
      const prefixed = raw.match(/^([\w-]+):(.+)$/);
      const nsOpt = opts.match(/\bns:\s*['"]([\w-]+)['"]/);
      if (prefixed) candidates = [[prefixed[1], prefixed[2]]];
      else if (nsOpt) candidates = [[nsOpt[1], raw]];
      else candidates = fileNs.map((ns) => [ns, raw]);
      // A namespace the app does not ship (a plugin's own bundle) is not ours
      // to check.
      candidates = candidates.filter(([ns]) => namespaces.has(ns));
      if (!candidates.length) continue;
      checked++;
      for (const lng of ['en', 'de'] as const) {
        if (!candidates.some(([ns, key]) => resolves(lng, ns, key)))
          misses.push({ file: relative(srcDir, file), key: raw, lng });
      }
    }
  }
  return { misses, checked };
}

describe('i18n — literal keys resolve', () => {
  it('every literal t() key exists in EN and DE', () => {
    const { misses, checked } = findMisses();
    // The scan itself still finds the app's keys (a broken pattern would
    // check nothing and pass).
    expect(checked).toBeGreaterThan(CHECKED_FLOOR);
    expect(misses.map((m) => `${m.lng}  ${m.file}  ${m.key}`)).toEqual([]);
  });
});

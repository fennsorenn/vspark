import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAllNodeKindMeta } from '../src/signal/registry.js';

/**
 * Every built-in node kind's ports and settings have a plain name in the
 * editor's `signalNodes` namespace, in English and German (plan
 * ux-layout-b-bundles, decision 41). The editor resolves a name as
 * `components/editor/signal/portLabel.ts` does: the kind's own name
 * (`kinds.<kind>.<id>`; for an output first `kindOutputs.<kind>.<id>`), else
 * the shared name of the id (`names.<id>`; for an output first
 * `outputs.<id>`).
 *
 * Ports come from the registry. Settings — config keys that are not ports —
 * are not declared anywhere, so they are read from the node sources: the
 * keys read off the config (`cfg.x`, `config.x`, `this.config.x`, a
 * destructured `const { x } = this.config`) and the top-level members of a
 * `…Config` interface. Keys starting with `_` are host-injected and never
 * shown.
 */

const here = dirname(fileURLToPath(import.meta.url));
const NODES_DIR = join(here, '../src/signal/nodes');
const LOCALES = join(here, '../../frontend/src/i18n/locales');

type Table = Record<string, string>;
interface Labels {
  names: Table;
  outputs: Table;
  kinds: Record<string, Table>;
  kindOutputs: Record<string, Table>;
  patterns: Table;
}

/** The `patterns.*` keys portLabel uses for ports a kind adds at run time
 *  from a fixed pattern (Cycle's `out<i>`, Regex Match's `group<n>`) — kept
 *  in step with `PORT_PATTERNS` in `portLabel.ts`. */
const PATTERN_KEYS = ['cycleOut', 'regexGroup'];

const load = (lng: string): Labels =>
  JSON.parse(readFileSync(join(LOCALES, lng, 'signalNodes.json'), 'utf8'));
const LANGS = { en: load('en'), de: load('de') };

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return sourceFiles(p);
    return p.endsWith('.ts') ? [p] : [];
  });
}

/** kind → setting keys its source reads from the config. */
function settingsBySource(): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const file of sourceFiles(NODES_DIR)) {
    const src = readFileSync(file, 'utf8');
    const kinds = [...src.matchAll(/static readonly kind = '([^']+)'/g)].map(
      (m) => m[1]!
    );
    if (kinds.length === 0) continue;
    const keys = new Set<string>();
    for (const m of src.matchAll(/\b(?:cfg|config)\??\.([a-zA-Z]\w*)/g))
      keys.add(m[1]!);
    for (const m of src.matchAll(
      /this\.config(?:\s+as[^)]*\))?\??\.([a-zA-Z]\w*)/g
    ))
      keys.add(m[1]!);
    for (const m of src.matchAll(/const \{([^}]*)\} = [^;]*config/g))
      for (const k of m[1]!.split(',')) keys.add(k.split(':')[0]!.trim());
    for (const m of src.matchAll(/interface \w*Config\s*\{([\s\S]*?)\n\}/g))
      for (const k of m[1]!.matchAll(
        /^ {2}(?:readonly\s+)?([a-zA-Z]\w*)\??:/gm
      ))
        keys.add(k[1]!);
    for (const kind of kinds) {
      const set = out.get(kind) ?? new Set<string>();
      for (const k of keys) if (k && !k.startsWith('_')) set.add(k);
      out.set(kind, set);
    }
  }
  return out;
}

const has = (t: Table | undefined, id: string) =>
  typeof t?.[id] === 'string' && t[id]!.trim() !== '';

function resolves(
  l: Labels,
  kind: string,
  id: string,
  side: 'input' | 'output' | 'setting'
): boolean {
  if (side === 'output' && (has(l.kindOutputs[kind], id) || has(l.outputs, id)))
    return true;
  return has(l.kinds[kind], id) || has(l.names, id);
}

describe('plain port and setting names (signalNodes namespace)', () => {
  const metas = getAllNodeKindMeta().filter((m) => !m.plugin);
  const settings = settingsBySource();

  it('finds the built-in kinds and their settings', () => {
    expect(metas.length).toBeGreaterThan(100);
    // The scan reaches settings that are no port.
    expect(settings.get('on_pose_broadcast')?.has('priority')).toBe(true);
    expect(settings.get('pose_ik_targets')?.has('referenceBone')).toBe(true);
  });

  for (const [lng, labels] of Object.entries(LANGS)) {
    it(`names every built-in port in ${lng}`, () => {
      const missing: string[] = [];
      for (const m of metas) {
        for (const p of m.inputPorts)
          if (!resolves(labels, m.kind, p.name, 'input'))
            missing.push(`${m.kind} ‹in› ${p.name}`);
        for (const p of m.outputPorts)
          if (!resolves(labels, m.kind, p.name, 'output'))
            missing.push(`${m.kind} ‹out› ${p.name}`);
      }
      expect(missing).toEqual([]);
    });

    it(`names every run-time port pattern in ${lng}`, () => {
      for (const key of PATTERN_KEYS) {
        expect(has(labels.patterns, key), `patterns.${key}`).toBe(true);
        expect(labels.patterns[key]).toContain('{{n}}');
      }
      expect(Object.keys(labels.patterns).sort()).toEqual(
        [...PATTERN_KEYS].sort()
      );
    });

    it(`names every built-in setting in ${lng}`, () => {
      const missing: string[] = [];
      for (const m of metas) {
        const ports = new Set(m.inputPorts.map((p) => p.name));
        for (const key of settings.get(m.kind) ?? [])
          if (!ports.has(key) && !resolves(labels, m.kind, key, 'setting'))
            missing.push(`${m.kind} ‹setting› ${key}`);
      }
      expect(missing).toEqual([]);
    });
  }

  it('has the same keys in en and de', () => {
    const flat = (l: Labels) =>
      [
        ...Object.keys(l.names).map((k) => `names.${k}`),
        ...Object.keys(l.outputs).map((k) => `outputs.${k}`),
        ...Object.entries(l.kinds).flatMap(([kind, t]) =>
          Object.keys(t).map((k) => `kinds.${kind}.${k}`)
        ),
        ...Object.entries(l.kindOutputs).flatMap(([kind, t]) =>
          Object.keys(t).map((k) => `kindOutputs.${kind}.${k}`)
        ),
        ...Object.keys(l.patterns).map((k) => `patterns.${k}`),
      ].sort();
    expect(flat(LANGS.de)).toEqual(flat(LANGS.en));
  });

  it('names no kind, port or setting that does not exist', () => {
    const known = new Map(
      metas.map((m) => [
        m.kind,
        new Set([
          ...m.inputPorts.map((p) => p.name),
          ...m.outputPorts.map((p) => p.name),
          ...(settings.get(m.kind) ?? []),
        ]),
      ])
    );
    const outs = new Map(
      metas.map((m) => [m.kind, new Set(m.outputPorts.map((p) => p.name))])
    );
    const allIds = new Set([...known.values()].flatMap((s) => [...s]));
    const stale: string[] = [];
    const l = LANGS.en;
    for (const [kind, t] of Object.entries(l.kinds))
      for (const id of Object.keys(t))
        if (!known.get(kind)?.has(id)) stale.push(`kinds.${kind}.${id}`);
    for (const [kind, t] of Object.entries(l.kindOutputs))
      for (const id of Object.keys(t))
        if (!outs.get(kind)?.has(id)) stale.push(`kindOutputs.${kind}.${id}`);
    for (const id of [...Object.keys(l.names), ...Object.keys(l.outputs)])
      if (!allIds.has(id)) stale.push(`names/outputs.${id}`);
    expect(stale).toEqual([]);
  });
});

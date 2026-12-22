// 066_colour_sets: colours become colour sets (plan:
// dev-notes/plans/colour-sets.md; @vspark/shared/looks, user decisions
// 2026-12-21).
//
// - `looks.colours`: the colour set a look uses (a set's id; NULL / '':
//   inherited).
// - Each theme's colour values move into a new colour-set look of that
//   theme, which becomes its default and fallback set (`defaults.colours`,
//   `defaults.colours_fallback`); the values leave `themes.vars`.
// - Element colour settings of the colour-sources shape
//   (`config.colours = { follow, scheme }`) are dropped: an element's
//   `config.colours` is now a set choice.
import { randomUUID } from 'node:crypto';
import {
  COLOUR_SET_KIND,
  COLOURS_DEFAULT,
  COLOURS_FALLBACK,
  COLOURS_SOURCE_ID,
  themeColoursAsSet,
  type VarDecls,
} from '@vspark/shared/looks';

interface Db {
  prepare(sql: string): {
    all(...params: unknown[]): Record<string, unknown>[];
    run(...params: unknown[]): void;
  };
}

const parse = <T>(s: unknown, dflt: T): T => {
  try {
    return typeof s === 'string' && s ? (JSON.parse(s) as T) : dflt;
  } catch {
    return dflt;
  }
};

export default function run(db: Db): void {
  db.prepare('ALTER TABLE looks ADD COLUMN colours TEXT').run();
  moveThemeColours(db);
  dropColourFollow(db);
}

/** Each theme's colour values into a new set, its default and fallback. */
export function moveThemeColours(db: Db): void {
  const themes = db
    .prepare('SELECT id, project_id, source_id, vars, defaults FROM themes')
    .all() as {
    id: string;
    project_id: string;
    source_id: string | null;
    vars: string;
    defaults: string;
  }[];
  for (const t of themes) {
    const defaults = parse<Record<string, string | null>>(t.defaults, {});
    if (defaults[COLOURS_DEFAULT] || defaults[COLOURS_FALLBACK]) continue;
    const split = themeColoursAsSet(parse<VarDecls>(t.vars, {}));
    if (!split) continue;
    const id = randomUUID();
    db.prepare(
      `INSERT INTO looks (id, project_id, theme_id, kind, name, template, css, vars, sort_key, source_id)
       VALUES (?, ?, ?, ?, ?, '', '', ?, '', ?)`
    ).run(
      id,
      t.project_id,
      t.id,
      COLOUR_SET_KIND,
      'Colours',
      JSON.stringify(split.set),
      // An imported theme's set matches the one its newer files carry.
      t.source_id ? COLOURS_SOURCE_ID : ''
    );
    db.prepare('UPDATE themes SET vars = ?, defaults = ? WHERE id = ?').run(
      JSON.stringify(split.vars),
      JSON.stringify({
        ...defaults,
        [COLOURS_DEFAULT]: id,
        [COLOURS_FALLBACK]: id,
      }),
      t.id
    );
  }
}

/** Element colour settings of the colour-sources shape dropped. */
export function dropColourFollow(db: Db): void {
  const layers = db
    .prepare(
      `SELECT id, config FROM compose_layers WHERE config LIKE '%"colours"%'`
    )
    .all() as { id: string; config: string }[];
  for (const l of layers) {
    const config = parse<Record<string, unknown> | null>(l.config, null);
    const c = config?.colours as Record<string, unknown> | undefined;
    if (!config || !c || !('follow' in c)) continue;
    delete config.colours;
    db.prepare('UPDATE compose_layers SET config = ? WHERE id = ?').run(
      JSON.stringify(config),
      l.id
    );
  }
}

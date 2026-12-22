/**
 * Migration 066: colours become colour sets. A theme's colour values move
 * into a new colour-set look, which becomes its default and fallback set;
 * element colour settings of the colour-sources shape are dropped.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { runMigrations, closeDb, getDb } from '../src/db/index.js';
import {
  dropColourFollow,
  moveThemeColours,
} from '../src/db/migrations/066_colour_sets.js';

beforeEach(async () => {
  process.env.VSPARK_DB_PATH = ':memory:';
  closeDb();
  await runMigrations();
  getDb().prepare("INSERT INTO projects (id, name) VALUES ('p', 'P')").run();
});
afterEach(() => closeDb());

const theme = (id: string, sourceId: string, vars: object, defaults = {}) =>
  getDb()
    .prepare(
      `INSERT INTO themes (id, project_id, name, source_id, vars, defaults) VALUES (?, 'p', ?, ?, ?, ?)`
    )
    .run(id, id, sourceId, JSON.stringify(vars), JSON.stringify(defaults));
const row = (table: string, id: string) =>
  getDb().prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) as Record<
    string,
    string
  >;

describe('migration 066: colour sets', () => {
  it('moves a theme’s colours into its default and fallback set', () => {
    theme('t', 'kiraya', {
      accent: { type: 'color', default: '#5e825e', label: 'Outline' },
      font: { type: 'font', default: 'serif' },
    });
    moveThemeColours(getDb());
    const t = row('themes', 't');
    const vars = JSON.parse(t.vars);
    const defaults = JSON.parse(t.defaults);
    expect(Object.keys(vars)).toEqual(['font']);
    expect(defaults.colours).toBe(defaults.colours_fallback);
    const set = row('looks', defaults.colours);
    expect(set.kind).toBe('colours');
    expect(set.theme_id).toBe('t');
    expect(set.source_id).toBe('colours');
    const setVars = JSON.parse(set.vars);
    expect(setVars.accent.default).toBe('#5e825e');
    expect(setVars.mode.default).toBe('explicit');
  });

  it('leaves themes without colours, or with a set already', () => {
    theme('a', '', { font: { type: 'font', default: 'serif' } });
    theme(
      'b',
      '',
      { accent: { type: 'color', default: '#000000' } },
      { colours: 'x' }
    );
    moveThemeColours(getDb());
    expect(JSON.parse(row('themes', 'a').defaults)).toEqual({});
    expect(JSON.parse(row('themes', 'b').vars).accent).toBeTruthy();
    expect(
      getDb()
        .prepare("SELECT COUNT(*) AS n FROM looks WHERE kind = 'colours'")
        .get()
    ).toEqual({ n: 0 });
  });

  it('drops the old element colour setting, keeps a set choice', () => {
    getDb()
      .prepare(
        `INSERT INTO compose_layers (id, project_id, root_compose_scene_id, parent_id, name, kind, order_key)
         VALUES ('cs', 'p', NULL, NULL, 'Scene', 'compose_scene', 'V')`
      )
      .run();
    const layer = (id: string, config: object) =>
      getDb()
        .prepare(
          `INSERT INTO compose_layers (id, project_id, root_compose_scene_id, parent_id, name, kind, order_key, config)
           VALUES (?, 'p', 'cs', NULL, ?, 'image', ?, ?)`
        )
        .run(id, id, id, JSON.stringify(config));
    layer('old', { colours: { follow: 'own', scheme: 'soft' }, fit: 'cover' });
    layer('new', { colours: { id: 'set1' } });
    dropColourFollow(getDb());
    expect(JSON.parse(row('compose_layers', 'old').config)).toEqual({
      fit: 'cover',
    });
    expect(JSON.parse(row('compose_layers', 'new').config)).toEqual({
      colours: { id: 'set1' },
    });
  });
});

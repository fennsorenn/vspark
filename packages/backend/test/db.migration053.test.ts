/**
 * Migration 053: existing Sub alerts stop firing for gifted subs. In graphs
 * owned by a compose layer (alert queues), a subscription node whose isGift
 * filter is unset or "any" gets "not gifted"; explicit choices and graphs
 * owned by anything else stay as they are.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { runMigrations, closeDb, getDb } from '../src/db/index.js';
import migrate053, {
  skipGiftsIn,
} from '../src/db/migrations/053_sub_alerts_skip_gifts.js';

beforeEach(async () => {
  process.env.VSPARK_DB_PATH = ':memory:';
  closeDb();
  await runMigrations();
});
afterEach(() => closeDb());

const sub = (isGift?: string) => ({
  id: 'ev',
  kind: 'overlive_subscription',
  defaultConfig: isGift === undefined ? { tier: '' } : { tier: '', isGift },
});
const graph = (id: string, ownerKind: string, descriptor: unknown) =>
  getDb()
    .prepare(
      `INSERT INTO logic (id, owner_kind, owner_id, name, descriptor) VALUES (?, ?, 'o', ?, ?)`
    )
    .run(id, ownerKind, id, JSON.stringify(descriptor));
const nodesOf = (id: string) =>
  (
    JSON.parse(
      (
        getDb()
          .prepare('SELECT descriptor FROM logic WHERE id = ?')
          .get(id) as {
          descriptor: string;
        }
      ).descriptor
    ) as { nodes: unknown }
  ).nodes;

describe('migration 053: Sub alerts skip gifted subs', () => {
  it('switches "any" and unset filters in alert graphs, list or keyed', () => {
    graph('a', 'compose_layer', { nodes: [sub('')], edges: [] });
    graph('b', 'compose_layer', { nodes: { ev: sub() }, edges: {} });
    migrate053(getDb());
    expect(
      (nodesOf('a') as { defaultConfig: object }[])[0].defaultConfig
    ).toEqual({
      tier: '',
      isGift: 'false',
    });
    expect(
      (nodesOf('b') as Record<string, { defaultConfig: object }>).ev
        .defaultConfig
    ).toEqual({ tier: '', isGift: 'false' });
  });

  it('keeps explicit choices and other owners', () => {
    graph('c', 'compose_layer', { nodes: [sub('true')], edges: [] });
    graph('d', 'action', { nodes: [sub('')], edges: [] });
    migrate053(getDb());
    expect(
      (nodesOf('c') as { defaultConfig: { isGift: string } }[])[0].defaultConfig
        .isGift
    ).toBe('true');
    expect(
      (nodesOf('d') as { defaultConfig: { isGift: string } }[])[0].defaultConfig
        .isGift
    ).toBe('');
  });

  it('leaves other node kinds and empty descriptors alone', () => {
    const d = {
      nodes: [{ id: 'x', kind: 'overlive_follow', defaultConfig: {} }],
    };
    expect(skipGiftsIn(d)).toBe(false);
    expect(skipGiftsIn({})).toBe(false);
  });
});

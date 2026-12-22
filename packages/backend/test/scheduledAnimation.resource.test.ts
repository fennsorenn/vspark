/**
 * scheduled_animation persistence: the repeating-queue cycle (cycleStart,
 * cycleMs; migration 070) survives a save → load round trip, and an entry
 * without a cycle loads with both null.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { runMigrations, closeDb, getDb } from '../src/db/index.js';
import { getResource } from '../src/sync/registry.js';
import '../src/sync/resources.js';

beforeEach(async () => {
  process.env.VSPARK_DB_PATH = ':memory:';
  closeDb();
  await runMigrations();
  const db = getDb();
  db.prepare("INSERT INTO projects (id, name) VALUES ('p1', 'P')").run();
  db.prepare(
    `INSERT INTO scene_nodes (id, project_id, root_scene_node_id, name, kind, components)
     VALUES ('av1', 'p1', 'av1', 'Avatar', 'avatar', '{}')`
  ).run();
});

afterEach(() => {
  closeDb();
});

describe('scheduled_animation resource', () => {
  it('round-trips cycleStart and cycleMs', () => {
    const res = getResource('scheduled_animation')!;
    res.save!({
      id: 's1',
      avatarNodeId: 'av1',
      clipId: 'c1',
      startEpoch: 1_700_000_002_000,
      speed: 1,
      loop: false,
      cycleStart: 1_700_000_000_000,
      cycleMs: 3750,
    });
    const d = res.load!('s1') as Record<string, unknown>;
    expect(d['cycleStart']).toBe(1_700_000_000_000);
    expect(d['cycleMs']).toBe(3750);
    expect(d['startEpoch']).toBe(1_700_000_002_000);
    expect(d['loop']).toBe(false);
  });

  it('loads an entry saved without a cycle with null cycle fields', () => {
    const res = getResource('scheduled_animation')!;
    res.save!({
      id: 's2',
      avatarNodeId: 'av1',
      clipId: 'c1',
      startEpoch: 1_700_000_000_000,
      loop: true,
    });
    const d = res.load!('s2') as Record<string, unknown>;
    expect(d['cycleStart']).toBeNull();
    expect(d['cycleMs']).toBeNull();
    expect(d['loop']).toBe(true);
  });

  it('clears the cycle when an entry is re-saved without one', () => {
    const res = getResource('scheduled_animation')!;
    const base = {
      id: 's3',
      avatarNodeId: 'av1',
      clipId: 'c1',
      startEpoch: 1_700_000_000_000,
    };
    res.save!({ ...base, cycleStart: 1_700_000_000_000, cycleMs: 1000 });
    res.save!({ ...base, cycleStart: null, cycleMs: null });
    const d = res.load!('s3') as Record<string, unknown>;
    expect(d['cycleStart']).toBeNull();
    expect(d['cycleMs']).toBeNull();
  });
});

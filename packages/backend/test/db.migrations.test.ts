/**
 * db.migrations.test.ts
 *
 * Tests for the DB migration runner (runMigrations / initDb / closeDb):
 *   (a) Running all migrations on a fresh :memory: DB creates the expected tables.
 *   (b) Re-running runMigrations is idempotent — no error is thrown and no rows
 *       are duplicated in _migrations.
 *   (c) The _migrations tracking table exists and records every migration.
 *
 * Note: the actual migration SQL is exercised through runMigrations itself.
 * We test the *runner* behaviour (idempotency, table creation) rather than
 * re-asserting every individual migration's SQL, which belongs in integration
 * coverage of the routes that use those tables.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { runMigrations, closeDb, getDb } from '../src/db/index.js';
import migrate035 from '../src/db/migrations/035_tracking_grace_period_to_node.js';
import migrate044 from '../src/db/migrations/044_pose_source_to_tracking_mix.js';
import migrate037 from '../src/db/migrations/037_compose_layer_order_key.js';
import migrate047 from '../src/db/migrations/047_behavior_graphs.js';
import { graphFingerprint } from '@vspark/shared/actions';
import type { GraphDescriptorDoc } from '@vspark/shared/signal';
import {
  behaviorGraphId,
  behaviorTemplateFingerprint,
} from '../src/behaviors/templates.js';

// ── Reset between tests so each suite gets a clean :memory: DB ───────────────
beforeEach(async () => {
  process.env.VSPARK_DB_PATH = ':memory:';
  closeDb();
  await runMigrations();
});

afterEach(() => {
  closeDb();
});

// ─────────────────────────────────────────────────────────────────────────────
// Core tables created by migrations 001 – 035
// ─────────────────────────────────────────────────────────────────────────────

describe('Migration runner — expected tables', () => {
  /**
   * Returns the set of table names present in the in-memory DB.
   * Uses sqlite_master so we only rely on the DB itself.
   */
  function getTables(): Set<string> {
    const rows = getDb()
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all() as { name: string }[];
    return new Set(rows.map((r) => r.name));
  }

  it('creates the _migrations tracking table', () => {
    const tables = getTables();
    expect(tables.has('_migrations')).toBe(true);
  });

  it('creates the projects table', () => {
    expect(getTables().has('projects')).toBe(true);
  });

  it('creates the scene_nodes table (after migration 018 drops the scenes table)', () => {
    const tables = getTables();
    // After migration 018 the standalone scenes table is dropped and scene data
    // moves into scene_nodes with kind='scene'.
    expect(tables.has('scene_nodes')).toBe(true);
    expect(tables.has('scenes')).toBe(false);
  });

  it('creates the behaviors table (renamed from node_components in migration 022)', () => {
    const tables = getTables();
    expect(tables.has('behaviors')).toBe(true);
    // The old name must not exist anymore.
    expect(tables.has('node_components')).toBe(false);
  });

  it('creates the animation_clips table', () => {
    expect(getTables().has('animation_clips')).toBe(true);
  });

  it('creates the asset_files table', () => {
    expect(getTables().has('asset_files')).toBe(true);
  });

  it('creates the compose_layers table', () => {
    expect(getTables().has('compose_layers')).toBe(true);
  });

  it('orders compose layers by a fractional order_key (migration 037)', () => {
    const cols = new Set(
      (
        getDb().prepare('PRAGMA table_info(compose_layers)').all() as {
          name: string;
        }[]
      ).map((c) => c.name)
    );
    expect(cols.has('order_key')).toBe(true);
    // The integer pair is gone: renumbering every sibling on a drag doesn't
    // survive concurrent edits, and camera_order was only a tie-break.
    expect(cols.has('scene_order')).toBe(false);
    expect(cols.has('camera_order')).toBe(false);
  });

  it('creates the track_clips table', () => {
    expect(getTables().has('track_clips')).toBe(true);
  });

  it('creates the logic table (renamed from automations via migration 025)', () => {
    const tables = getTables();
    expect(tables.has('logic')).toBe(true);
    expect(tables.has('automations')).toBe(false);
    expect(tables.has('graphs')).toBe(false);
    // 045: actions (each owns a logic row with owner_kind = 'action').
    expect(tables.has('actions')).toBe(true);
  });

  it('creates the scheduled_animations table (migration 033)', () => {
    expect(getTables().has('scheduled_animations')).toBe(true);
  });

  it('adds the repeating-queue cycle columns to scheduled_animations (071)', () => {
    const cols = new Set(
      (
        getDb()
          .prepare('PRAGMA table_info(scheduled_animations)')
          .all() as Array<{ name: string; notnull: number }>
      )
        .filter((c) => c.notnull === 0)
        .map((c) => c.name)
    );
    expect(cols.has('cycle_start')).toBe(true);
    expect(cols.has('cycle_ms')).toBe(true);
  });

  it('creates the overlive_accounts table', () => {
    expect(getTables().has('overlive_accounts')).toBe(true);
  });

  it('creates the variables table (046)', () => {
    expect(getTables().has('variables')).toBe(true);
  });

  it('creates the emotion_profiles table (051)', () => {
    expect(getTables().has('emotion_profiles')).toBe(true);
  });

  it('keeps the documents in the tables of the storage adapter (081)', () => {
    const tables = getTables();
    expect(tables.has('mesh_docs')).toBe(true);
    for (const t of ['mesh_tombstones', 'mesh_cache', 'mesh_shares', 'grants'])
      expect(tables.has(t), t).toBe(false);
  });

  it('creates the obs_connections table (migration 036)', () => {
    // Renumbered from 035 when this branch merged: dev's 035 (tracking grace
    // period) had already shipped and run on real databases, so it owns that
    // number. `_migrations` is keyed by FILENAME, so 036 is simply pending on a
    // DB that already applied 035 — both must be present and applied.
    expect(getTables().has('obs_connections')).toBe(true);

    const names = (
      getDb().prepare('SELECT name FROM _migrations').all() as {
        name: string;
      }[]
    ).map((r) => r.name);
    expect(names).toContain('035_tracking_grace_period_to_node.ts');
    expect(names).toContain('036_obs_connections.sql');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// behaviors table schema (key columns used by manager persist paths)
// ─────────────────────────────────────────────────────────────────────────────

describe('Migration runner — behaviors table schema', () => {
  function getBehaviorColumns(): string[] {
    const rows = getDb().prepare('PRAGMA table_info(behaviors)').all() as {
      name: string;
    }[];
    return rows.map((r) => r.name);
  }

  it('behaviors table has id, node_id, kind, enabled, config columns', () => {
    const cols = getBehaviorColumns();
    expect(cols).toContain('id');
    expect(cols).toContain('node_id');
    expect(cols).toContain('kind');
    expect(cols).toContain('enabled');
    expect(cols).toContain('config');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// animation_clips table schema
// ─────────────────────────────────────────────────────────────────────────────

describe('Migration runner — animation_clips table schema', () => {
  function getAnimClipColumns(): string[] {
    const rows = getDb()
      .prepare('PRAGMA table_info(animation_clips)')
      .all() as { name: string }[];
    return rows.map((r) => r.name);
  }

  it('animation_clips has id, name, source_node_id, source_file_path, duration', () => {
    const cols = getAnimClipColumns();
    expect(cols).toContain('id');
    expect(cols).toContain('name');
    expect(cols).toContain('source_node_id');
    expect(cols).toContain('source_file_path');
    expect(cols).toContain('duration');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Idempotency — running migrations twice is safe
// ─────────────────────────────────────────────────────────────────────────────

describe('Migration runner — idempotency', () => {
  it('calling runMigrations() a second time does not throw', async () => {
    // First run already applied in beforeEach.
    await expect(runMigrations()).resolves.not.toThrow();
  });

  it('_migrations rows are not duplicated on a second run', async () => {
    const countBefore = (
      getDb().prepare('SELECT COUNT(*) AS cnt FROM _migrations').all() as {
        cnt: number;
      }[]
    )[0].cnt;

    await runMigrations();

    const countAfter = (
      getDb().prepare('SELECT COUNT(*) AS cnt FROM _migrations').all() as {
        cnt: number;
      }[]
    )[0].cnt;

    expect(countAfter).toBe(countBefore);
  });

  it('every migration is recorded in _migrations after a full run', () => {
    const count = (
      getDb().prepare('SELECT COUNT(*) AS cnt FROM _migrations').all() as {
        cnt: number;
      }[]
    )[0].cnt;
    // One row per registered migration; 081 is the latest.
    expect(count).toBe(81);
  });

  it('each migration name appears exactly once in _migrations', () => {
    const rows = getDb()
      .prepare(
        'SELECT name, COUNT(*) AS cnt FROM _migrations GROUP BY name HAVING cnt > 1'
      )
      .all() as { name: string; cnt: number }[];
    expect(rows).toHaveLength(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Basic DML works after migrations (smoke-test that FK constraints are live)
// ─────────────────────────────────────────────────────────────────────────────

describe('Migration runner — basic DML after migrations', () => {
  it('can INSERT into projects and SELECT it back', () => {
    const db = getDb();
    db.prepare("INSERT INTO projects (id, name) VALUES ('p1', 'Test')").run();
    const row = db
      .prepare('SELECT id, name FROM projects WHERE id = ?')
      .get('p1') as { id: string; name: string } | undefined;
    expect(row).toBeDefined();
    expect(row!.name).toBe('Test');
  });

  it('can INSERT into behaviors and SELECT it back', () => {
    const db = getDb();
    // behaviors.node_id must reference scene_nodes.id — insert a scene_node first.
    db.prepare("INSERT INTO projects (id, name) VALUES ('p2', 'P')").run();
    db.prepare(
      "INSERT INTO scene_nodes (id, project_id, root_scene_node_id, name, kind, components) VALUES ('sn2', 'p2', 'sn2', 'Scene', 'scene', '{}')"
    ).run();
    db.prepare(
      "INSERT INTO behaviors (id, node_id, kind, enabled, config) VALUES ('b2', 'sn2', 'breathing', 1, '{}')"
    ).run();
    const row = db
      .prepare('SELECT id, kind FROM behaviors WHERE id = ?')
      .get('b2') as { id: string; kind: string } | undefined;
    expect(row).toBeDefined();
    expect(row!.kind).toBe('breathing');
  });

  it('can INSERT into animation_clips and SELECT it back', () => {
    const db = getDb();
    db.prepare("INSERT INTO projects (id, name) VALUES ('p3', 'P')").run();
    db.prepare(
      "INSERT INTO scene_nodes (id, project_id, root_scene_node_id, name, kind, components) VALUES ('sn3', 'p3', 'sn3', 'Scene', 'scene', '{}')"
    ).run();
    db.prepare(
      `INSERT INTO animation_clips (id, name, source_node_id, source_file_path, clip_index, label, start_time, end_time, duration, fps)
       VALUES ('ac3', 'Idle', 'sn3', '/uploads/test.fbx', 0, 'Idle', 0, 5, 5, 30)`
    ).run();
    const row = db
      .prepare('SELECT id, name, duration FROM animation_clips WHERE id = ?')
      .get('ac3') as { id: string; name: string; duration: number } | undefined;
    expect(row).toBeDefined();
    expect(row!.name).toBe('Idle');
    expect(row!.duration).toBe(5);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 035_tracking_grace_period_to_node — data migration, so worth asserting
// directly rather than only through the runner.
// ─────────────────────────────────────────────────────────────────────────────

describe('035_tracking_grace_period_to_node', () => {
  /** Seed an avatar node plus its behaviors, then run the migration over them. */
  function seedAndMigrate(
    behaviors: Array<{ id: string; config: Record<string, unknown> }>,
    nodeProperties: Record<string, unknown> = {}
  ) {
    const db = getDb();
    db.prepare("INSERT INTO projects (id, name) VALUES ('pm', 'P')").run();
    db.prepare(
      `INSERT INTO scene_nodes (id, project_id, root_scene_node_id, name, kind, components, properties)
       VALUES ('nm', 'pm', 'nm', 'Avatar', 'avatar', '{}', ?)`
    ).run(JSON.stringify(nodeProperties));
    for (const b of behaviors) {
      db.prepare(
        "INSERT INTO behaviors (id, node_id, kind, enabled, config) VALUES (?, 'nm', 'vmc_receiver', 1, ?)"
      ).run(b.id, JSON.stringify(b.config));
    }
    migrate035(db as never);
    return db;
  }

  const nodeProps = (db: ReturnType<typeof getDb>) =>
    JSON.parse(
      (
        db
          .prepare('SELECT properties FROM scene_nodes WHERE id = ?')
          .get('nm') as {
          properties: string;
        }
      ).properties
    ) as Record<string, unknown>;

  const behaviorConfig = (db: ReturnType<typeof getDb>, id: string) =>
    JSON.parse(
      (
        db.prepare('SELECT config FROM behaviors WHERE id = ?').get(id) as {
          config: string;
        }
      ).config
    ) as Record<string, unknown>;

  it('lifts poseTimeout onto the node as trackingGracePeriod', () => {
    const db = seedAndMigrate([
      { id: 'b1', config: { port: 39539, poseTimeout: 5 } },
    ]);

    expect(nodeProps(db).trackingGracePeriod).toBe(5);
  });

  it('strips the lifted key from the behavior config', () => {
    const db = seedAndMigrate([
      { id: 'b1', config: { port: 39539, poseTimeout: 5 } },
    ]);

    const cfg = behaviorConfig(db, 'b1');
    expect(cfg.poseTimeout).toBeUndefined();
    expect(cfg.port).toBe(39539); // unrelated keys survive
  });

  it('takes the largest value when several behaviors disagree', () => {
    // The grace period is a tolerance; the most forgiving setting is the safe
    // merge, since it never drops an avatar to idle sooner than asked.
    const db = seedAndMigrate([
      { id: 'b1', config: { poseTimeout: 2 } },
      { id: 'b2', config: { poseTimeout: 7 } },
    ]);

    expect(nodeProps(db).trackingGracePeriod).toBe(7);
  });

  it('leaves an existing node value alone', () => {
    const db = seedAndMigrate([{ id: 'b1', config: { poseTimeout: 5 } }], {
      trackingGracePeriod: 9,
    });

    expect(nodeProps(db).trackingGracePeriod).toBe(9);
  });

  it('preserves other node properties', () => {
    const db = seedAndMigrate([{ id: 'b1', config: { poseTimeout: 5 } }], {
      blendTransitionTime: 0.8,
    });

    expect(nodeProps(db).blendTransitionTime).toBe(0.8);
    expect(nodeProps(db).trackingGracePeriod).toBe(5);
  });

  it('writes nothing when no behavior carried the key', () => {
    const db = seedAndMigrate([{ id: 'b1', config: { port: 39539 } }]);

    expect(nodeProps(db).trackingGracePeriod).toBeUndefined();
  });

  it('strips an unusable value without writing it to the node', () => {
    // A dead setting left behind is what made this ambiguous to begin with.
    const db = seedAndMigrate([{ id: 'b1', config: { poseTimeout: 'soon' } }]);

    expect(nodeProps(db).trackingGracePeriod).toBeUndefined();
    expect(behaviorConfig(db, 'b1').poseTimeout).toBeUndefined();
  });

  it('is idempotent', () => {
    const db = seedAndMigrate([{ id: 'b1', config: { poseTimeout: 5 } }]);
    migrate035(db as never);
    migrate035(db as never);

    expect(nodeProps(db).trackingGracePeriod).toBe(5);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 044_pose_source_to_tracking_mix — poseSource sections → per-source bone weights
// ─────────────────────────────────────────────────────────────────────────────

describe('044_pose_source_to_tracking_mix', () => {
  function seedAndMigrate(
    nodeProperties: Record<string, unknown>,
    behaviors: Array<{ id: string; kind: string }> = []
  ) {
    const db = getDb();
    db.prepare("INSERT INTO projects (id, name) VALUES ('pm', 'P')").run();
    db.prepare(
      `INSERT INTO scene_nodes (id, project_id, root_scene_node_id, name, kind, components, properties)
       VALUES ('nm', 'pm', 'nm', 'Avatar', 'avatar', '{}', ?)`
    ).run(JSON.stringify(nodeProperties));
    for (const b of behaviors) {
      db.prepare(
        "INSERT INTO behaviors (id, node_id, kind, enabled, config) VALUES (?, 'nm', ?, 1, '{}')"
      ).run(b.id, b.kind);
    }
    migrate044(db as never);
    return db;
  }

  const nodeProps = (db: ReturnType<typeof getDb>) =>
    JSON.parse(
      (
        db
          .prepare('SELECT properties FROM scene_nodes WHERE id = ?')
          .get('nm') as {
          properties: string;
        }
      ).properties
    ) as Record<string, any>;

  it('moves anim onto the animation source and track onto every bone source', () => {
    const db = seedAndMigrate(
      {
        poseSource: {
          legs: { anim: 1, track: 0 },
          head: { anim: 0.5, track: 1 },
        },
      },
      [
        { id: 'vmc', kind: 'vmc_receiver' },
        { id: 'br', kind: 'breathing' },
        { id: 'lip', kind: 'lipsync_processor' }, // blendshapes only — not a bone source
      ]
    );
    const p = nodeProps(db);
    expect(p.poseSource).toBeUndefined();
    const s = p.trackingMix.sources;
    expect(s.animation.bones).toEqual({ neck: 0.5, head: 0.5, jaw: 0.5 });
    expect(s.vmc.bones.hips).toBe(0);
    expect(s.vmc.bones.leftToes).toBe(0);
    expect(s.br.bones.rightUpperLeg).toBe(0);
    expect(s.vmc.bones.head).toBeUndefined();
    expect(s.lip).toBeUndefined();
  });

  it('maps the hands section onto the finger bones', () => {
    const db = seedAndMigrate({
      poseSource: { hands: { anim: 0.25, track: 1 } },
    });
    const bones = nodeProps(db).trackingMix.sources.animation.bones;
    expect(Object.keys(bones)).toHaveLength(30);
    expect(bones.leftThumbMetacarpal).toBe(0.25);
    expect(bones.rightLittleDistal).toBe(0.25);
  });

  it('drops a default-only poseSource without writing a mix', () => {
    const db = seedAndMigrate({
      poseSource: { arms: { anim: 1, track: 1 } },
      blendTransitionTime: 0.8,
    });
    const p = nodeProps(db);
    expect(p.poseSource).toBeUndefined();
    expect(p.trackingMix).toBeUndefined();
    expect(p.blendTransitionTime).toBe(0.8);
  });

  it('keeps an existing trackingMix', () => {
    const existing = { order: ['x'] };
    const db = seedAndMigrate({
      poseSource: { arms: { anim: 0, track: 0 } },
      trackingMix: existing,
    });
    expect(nodeProps(db).trackingMix).toEqual(existing);
    expect(nodeProps(db).poseSource).toBeUndefined();
  });

  it('is idempotent', () => {
    const db = seedAndMigrate({ poseSource: { body: { anim: 0, track: 1 } } });
    migrate044(db as never);
    expect(nodeProps(db).trackingMix.sources.animation.bones.spine).toBe(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 037 on real data: several layers per sibling group, and a half-applied run
// ─────────────────────────────────────────────────────────────────────────────

describe('Migration 037 — compose layer order keys', () => {
  /** Put compose_layers back in its pre-037 shape with three siblings, given
   *  out of paint order, plus a second group of one. */
  function seedOldShape(opts: { halfApplied?: boolean } = {}) {
    const db = getDb();
    db.exec('PRAGMA foreign_keys = OFF');
    db.exec(`DROP TABLE compose_layers;
      CREATE TABLE compose_layers (
        id TEXT PRIMARY KEY, project_id TEXT NOT NULL,
        root_compose_scene_id TEXT, parent_id TEXT, camera_node_id TEXT,
        name TEXT NOT NULL, kind TEXT NOT NULL, asset_id TEXT,
        config TEXT NOT NULL DEFAULT '{}',
        x REAL NOT NULL DEFAULT 0, y REAL NOT NULL DEFAULT 0,
        width REAL NOT NULL DEFAULT 320, height REAL NOT NULL DEFAULT 180,
        rotation REAL NOT NULL DEFAULT 0,
        anchor_h TEXT NOT NULL DEFAULT 'left', anchor_v TEXT NOT NULL DEFAULT 'top',
        scene_order INTEGER NOT NULL DEFAULT 0,
        camera_order INTEGER NOT NULL DEFAULT 0,
        visible INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')))`);
    db.exec('PRAGMA foreign_keys = ON');
    const rows: [string, string | null, number][] = [
      ['root', null, 0],
      ['c', 'root', 2],
      ['a', 'root', 0],
      ['b', 'root', 1],
      ['solo', 'c', 0],
    ];
    for (const [id, parent, order] of rows)
      db.prepare(
        `INSERT INTO compose_layers
           (id, project_id, root_compose_scene_id, parent_id, name, kind, scene_order)
         VALUES (?, 'p', ?, ?, ?, 'image', ?)`
      ).run(id, parent ? 'root' : null, parent, id, order);
    // What a run that died in the backfill leaves behind: the column added,
    // one key written, the table not rebuilt.
    if (opts.halfApplied) {
      db.exec('ALTER TABLE compose_layers ADD COLUMN order_key TEXT');
      db.prepare(
        "UPDATE compose_layers SET order_key = 'zz' WHERE id = 'c'"
      ).run();
    }
    return db;
  }

  const ordered = (db: ReturnType<typeof getDb>) =>
    (
      db
        .prepare(
          "SELECT id FROM compose_layers WHERE parent_id = 'root' ORDER BY order_key, id"
        )
        .all() as { id: string }[]
    ).map((r) => r.id);

  const columns = (db: ReturnType<typeof getDb>) =>
    new Set(
      (
        db.prepare('PRAGMA table_info(compose_layers)').all() as {
          name: string;
        }[]
      ).map((c) => c.name)
    );

  it('backfills keys for a group of several siblings, keeping paint order', () => {
    const db = seedOldShape();
    migrate037(db as never);
    expect(ordered(db)).toEqual(['a', 'b', 'c']);
    expect(columns(db).has('scene_order')).toBe(false);
  });

  it('finishes a run that failed after adding order_key', () => {
    const db = seedOldShape({ halfApplied: true });
    migrate037(db as never);
    expect(ordered(db)).toEqual(['a', 'b', 'c']);
    expect(columns(db).has('scene_order')).toBe(false);
    expect(columns(db).has('camera_order')).toBe(false);
  });

  it('does nothing on an already-migrated table', () => {
    const db = getDb();
    expect(() => migrate037(db as never)).not.toThrow();
    expect(columns(db).has('order_key')).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 047_behavior_graphs — behaviors get a stored graph + template fingerprint
// ─────────────────────────────────────────────────────────────────────────────

describe('047_behavior_graphs', () => {
  function seed(behaviors: Array<{ id: string; kind: string }>) {
    const db = getDb();
    db.prepare("INSERT INTO projects (id, name) VALUES ('pb', 'P')").run();
    db.prepare(
      `INSERT INTO scene_nodes (id, project_id, root_scene_node_id, name, kind, components, properties)
       VALUES ('nb', 'pb', 'nb', 'Avatar', 'avatar', '{}', '{}')`
    ).run();
    for (const b of behaviors)
      db.prepare(
        "INSERT INTO behaviors (id, node_id, kind, enabled, config) VALUES (?, 'nb', ?, 1, '{}')"
      ).run(b.id, b.kind);
    return db;
  }

  const graphRow = (db: ReturnType<typeof getDb>, behaviorId: string) =>
    db
      .prepare(
        "SELECT id, name, descriptor FROM logic WHERE owner_kind = 'behavior' AND owner_id = ?"
      )
      .all(behaviorId) as { id: string; name: string; descriptor: string }[];

  const fpOf = (db: ReturnType<typeof getDb>, behaviorId: string) =>
    (
      db
        .prepare('SELECT template_fingerprint FROM behaviors WHERE id = ?')
        .get(behaviorId) as { template_fingerprint: string | null }
    ).template_fingerprint;

  it('adds the template_fingerprint column', () => {
    const cols = getDb().prepare('PRAGMA table_info(behaviors)').all() as {
      name: string;
    }[];
    expect(cols.some((c) => c.name === 'template_fingerprint')).toBe(true);
  });

  it('backfills every graph-backed behavior from its template, unmodified', () => {
    const db = seed([
      { id: 'v', kind: 'vmc_receiver' },
      { id: 'v2', kind: 'vmc_receiver_2d' },
      { id: 'lip', kind: 'lipsync_processor' },
      { id: 'api', kind: 'api_controller' },
    ]);
    migrate047(db as never);

    for (const [id, kind] of [
      ['v', 'vmc_receiver'],
      ['v2', 'vmc_receiver_2d'],
      ['lip', 'lipsync_processor'],
      ['api', 'api_controller'],
    ]) {
      const rows = graphRow(db, id);
      expect(rows).toHaveLength(1);
      // Created under the runtime graph id, so the signal routes find it.
      expect(rows[0].id).toBe(behaviorGraphId(kind, id));
      const fp = fpOf(db, id);
      expect(fp).toBe(behaviorTemplateFingerprint(kind, {}));
      // Starts unmodified: its own fingerprint is the recorded one.
      expect(
        graphFingerprint(JSON.parse(rows[0].descriptor) as GraphDescriptorDoc)
      ).toBe(fp);
    }
  });

  it('is idempotent and keeps a graph a behavior already owns', () => {
    const db = seed([{ id: 'b', kind: 'breathing' }]);
    db.prepare(
      `INSERT INTO logic (id, owner_kind, owner_id, name, enabled, descriptor)
       VALUES ('custom', 'behavior', 'b', 'Mine', 1, '{"nodes":{},"edges":{}}')`
    ).run();
    migrate047(db as never);
    migrate047(db as never);
    const rows = graphRow(db, 'b');
    expect(rows.map((r) => r.id)).toEqual(['custom']);
    // Not generated by the backfill, so no fingerprint is claimed for it.
    expect(fpOf(db, 'b')).toBeNull();
  });
});

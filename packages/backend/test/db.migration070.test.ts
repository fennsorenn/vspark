/**
 * Migration 070: saved directional and spot lights with no rotation get one
 * that aims them where they shone before rotation counted (audit S#11,
 * option A). Before, three.js placed the light one unit up inside the light
 * node's group and aimed it at the world origin; now it sits at the group's
 * origin and shines along the group's local -Z.
 *
 * The expected directions are computed here with plain Euler rotations,
 * independently of the matrix code the rewrite uses.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { runMigrations, closeDb, getDb } from '../src/db/index.js';
import migrate070, {
  aimLegacyLights,
} from '../src/db/migrations/070_light_aim.js';

beforeEach(async () => {
  process.env.VSPARK_DB_PATH = ':memory:';
  closeDb();
  await runMigrations();
  const db = getDb();
  db.prepare("INSERT INTO projects (id, name) VALUES ('p', 'P')").run();
  db.prepare(
    "INSERT INTO projects (id, name, owner_peer_id) VALUES ('peer', 'Theirs', 'peer-1')"
  ).run();
  for (const [id, project] of [
    ['s', 'p'],
    ['ps', 'peer'],
  ])
    db.prepare(
      "INSERT INTO scene_nodes (id, root_scene_node_id, parent_id, name, kind, project_id) VALUES (?, ?, NULL, 'Scene', 'scene', ?)"
    ).run(id, id, project);
});
afterEach(() => closeDb());

type V = [number, number, number];
type T = {
  x?: number;
  y?: number;
  z?: number;
  rx?: number;
  ry?: number;
  rz?: number;
  sx?: number;
  sy?: number;
  sz?: number;
};

function node(
  id: string,
  kind: string,
  components: Record<string, unknown>,
  opts: { parent?: string; bone?: string; project?: string } = {}
) {
  const project = opts.project ?? 'p';
  getDb()
    .prepare(
      `INSERT INTO scene_nodes (id, root_scene_node_id, parent_id, name, kind, project_id, components, bone_attachment)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      id,
      project === 'p' ? 's' : 'ps',
      opts.parent ?? null,
      id,
      kind,
      project,
      JSON.stringify(components),
      opts.bone ?? null
    );
}
const light = (
  id: string,
  lightType: string,
  transform: T | undefined,
  opts: { parent?: string; bone?: string; project?: string } = {}
) =>
  node(
    id,
    'light',
    {
      ...(transform ? { transform: { type: 'transform', ...transform } } : {}),
      light: { type: 'light', lightType, intensity: 1 },
    },
    opts
  );
const group = (id: string, transform: T, parent?: string, bone?: string) =>
  node(
    id,
    'group',
    { transform: { type: 'transform', ...transform } },
    {
      parent,
      bone,
    }
  );

const stored = (id: string) => {
  const r = getDb()
    .prepare('SELECT parent_id, components FROM scene_nodes WHERE id = ?')
    .get(id) as { parent_id: string | null; components: string };
  return {
    parent: r.parent_id,
    t: (JSON.parse(r.components).transform ?? {}) as T,
  };
};

// Plain three.js semantics: Euler 'XYZ' applies Rz, then Ry, then Rx.
const rotX = ([x, y, z]: V, a: number): V => [
  x,
  y * Math.cos(a) - z * Math.sin(a),
  y * Math.sin(a) + z * Math.cos(a),
];
const rotY = ([x, y, z]: V, a: number): V => [
  x * Math.cos(a) + z * Math.sin(a),
  y,
  -x * Math.sin(a) + z * Math.cos(a),
];
const rotZ = ([x, y, z]: V, a: number): V => [
  x * Math.cos(a) - y * Math.sin(a),
  x * Math.sin(a) + y * Math.cos(a),
  z,
];
const rot = (v: V, t: T): V =>
  rotX(rotY(rotZ(v, t.rz ?? 0), t.ry ?? 0), t.rx ?? 0);
/** A point in a group's space → its parent's space (scale, rotate, move). */
const toParent = (p: V, t: T): V => {
  const r = rot(
    [p[0] * (t.sx ?? 1), p[1] * (t.sy ?? 1), p[2] * (t.sz ?? 1)],
    t
  );
  return [r[0] + (t.x ?? 0), r[1] + (t.y ?? 0), r[2] + (t.z ?? 0)];
};
/** A point in `id`'s parent's space → world, walking stored ancestors. */
function toWorld(p: V, parentId: string | null): V {
  let out = p;
  for (let id = parentId; id; ) {
    const s = stored(id);
    out = toParent(out, s.t);
    id = s.parent;
  }
  return out;
}
/** Where the stored light shines now: from its position toward its group's
 *  local (0, 0, -1) (lightAim.ts), both in world space. */
function shineNow(id: string): V {
  const { parent, t } = stored(id);
  const at = toWorld([t.x ?? 0, t.y ?? 0, t.z ?? 0], parent);
  const target = toWorld(
    toParent([0, 0, -1], { ...t, sx: 1, sy: 1, sz: 1 }),
    parent
  );
  return norm([target[0] - at[0], target[1] - at[1], target[2] - at[2]]);
}
/** Where it shone before: from one unit up in its group to the origin. */
function oldShine(id: string): V {
  const { parent, t } = stored(id);
  const from = toWorld([t.x ?? 0, (t.y ?? 0) + 1, t.z ?? 0], parent);
  return norm([-from[0], -from[1], -from[2]]);
}
const norm = (v: V): V => {
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
};
const expectDir = (a: V, b: V) => {
  for (let i = 0; i < 3; i++) expect(a[i]).toBeCloseTo(b[i], 6);
};

describe('migration 070: legacy light aim', () => {
  it('aims an unrotated directional light along its old rays', () => {
    light('d', 'directional', { x: 2, y: 3, z: 2 });
    const before = oldShine('d');
    aimLegacyLights(getDb());
    expectDir(shineNow('d'), before);
    expectDir(before, norm([-2, -4, -2]));
    const t = stored('d').t;
    expect([t.x, t.y, t.z]).toEqual([2, 3, 2]);
  });

  it('aims an unrotated spot light from where it sits at the origin', () => {
    light('sp', 'spot', { x: -1, y: 4, z: 3 });
    aimLegacyLights(getDb());
    expectDir(shineNow('sp'), norm([1, -4, -3]));
  });

  it('leaves rotated lights and other light types alone', () => {
    light('r', 'directional', { x: 2, y: 3, z: 2, rx: 0.3 });
    light('pt', 'point', { x: 2, y: 3, z: 2 });
    light('amb', 'ambient', { x: 0, y: 1, z: 0 });
    const before = ['r', 'pt', 'amb'].map((id) => stored(id).t);
    const c = aimLegacyLights(getDb());
    expect(c.aimed).toBe(0);
    expect(['r', 'pt', 'amb'].map((id) => stored(id).t)).toEqual(before);
  });

  it('composes parent transforms and stores the local rotation', () => {
    group('g1', { x: 1, y: 0.5, z: -2, ry: Math.PI / 3, rz: 0.2 });
    group('g2', { x: 0, y: 1, z: 0, rx: -0.4, sx: 2, sy: 0.5, sz: 1.5 }, 'g1');
    light('pd', 'directional', { x: 0.5, y: 2, z: 1 }, { parent: 'g2' });
    light('pspot', 'spot', { x: 3, y: 1, z: 0 }, { parent: 'g2' });
    const oldD = oldShine('pd');
    const { parent, t } = stored('pspot');
    const spotAt = toWorld([t.x!, t.y!, t.z!], parent);
    aimLegacyLights(getDb());
    expectDir(shineNow('pd'), oldD);
    expectDir(shineNow('pspot'), norm([-spotAt[0], -spotAt[1], -spotAt[2]]));
  });

  it('a light at the world origin: directional points down as before; kept when its old position was the origin', () => {
    light('o', 'directional', { x: 0, y: 0, z: 0 });
    light('os', 'spot', { x: 0, y: 0, z: 0 });
    light('under', 'directional', { x: 0, y: -1, z: 0 });
    const c = aimLegacyLights(getDb());
    expectDir(shineNow('o'), [0, -1, 0]);
    expectDir(shineNow('os'), [0, -1, 0]);
    expect(stored('under').t).toEqual({ type: 'transform', x: 0, y: -1, z: 0 });
    expect(c.origin).toBe(1);
  });

  it('keeps lights on a bone or under a bone-attached parent', () => {
    node('av', 'avatar', { transform: { type: 'transform', x: 1 } });
    light(
      'lb',
      'spot',
      { x: 0, y: 0.2, z: 0.1 },
      { parent: 'av', bone: 'head' }
    );
    group('gb', { x: 0, y: 0.1, z: 0 }, 'av', 'leftHand');
    light('lg', 'directional', { x: 0, y: 1, z: 0 }, { parent: 'gb' });
    // An avatar parent without a bone is an ordinary transform.
    light('la', 'directional', { x: 0, y: 2, z: 1 }, { parent: 'av' });
    const before = oldShine('la');
    const c = aimLegacyLights(getDb());
    expect(c.bone).toBe(2);
    expect(stored('lb').t.rx ?? 0).toBe(0);
    expect(stored('lg').t.rx ?? 0).toBe(0);
    expectDir(shineNow('la'), before);
  });

  it('keeps lights in a collaborator’s project', () => {
    light('pl', 'directional', { x: 2, y: 3, z: 2 }, { project: 'peer' });
    const c = aimLegacyLights(getDb());
    expect(c.peer).toBe(1);
    expect(stored('pl').t.rx).toBeUndefined();
  });

  it('a light with no transform gets the editor defaults plus the rotation', () => {
    light('nt', 'directional', undefined);
    aimLegacyLights(getDb());
    const t = stored('nt').t;
    expect([t.x, t.y, t.z, t.sx, t.sy, t.sz]).toEqual([0, 0, 0, 1, 1, 1]);
    expectDir(shineNow('nt'), [0, -1, 0]);
  });

  it('counts aimed lights a track clip moves, on the light or a parent', () => {
    group('ga', { x: 0, y: 1, z: 0 });
    group('gr', { x: 0, y: 1, z: 0 }, 'ga');
    light('still', 'directional', { x: 2, y: 3, z: 2 });
    light('moved', 'spot', { x: 1, y: 3, z: 0 });
    light('spun', 'directional', { x: 1, y: 3, z: 0 });
    light('child', 'spot', { x: 1, y: 2, z: 0 }, { parent: 'gr' });
    light('lit', 'directional', { x: 1, y: 2, z: 0 }); // only its intensity
    const db = getDb();
    db.prepare(
      "INSERT INTO track_clips (id, owner_node_id, name, duration, loop, autoplay) VALUES ('c', 's', 'c', 2, 0, 0)"
    ).run();
    for (const [id, target, path] of [
      ['l1', 'moved', 'position.y'],
      ['l2', 'spun', 'rotation.x'],
      ['l3', 'ga', 'scale.x'],
      ['l4', 'lit', 'light.intensity'],
      ['l5', 'still', 'scale.x'], // the light group applies no scale
    ])
      db.prepare(
        "INSERT INTO track_clip_lanes (id, clip_id, target_kind, target_id, param_path) VALUES (?, 'c', 'scene_node', ?, ?)"
      ).run(id, target, path);
    const c = aimLegacyLights(db);
    expect(c.aimed).toBe(5);
    expect(c.animated).toBe(3);
  });

  it('logs what it aimed and what it kept', () => {
    light('d', 'directional', { x: 2, y: 3, z: 2 });
    light('under', 'directional', { x: 0, y: -1, z: 0 });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    migrate070(getDb());
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]![0]).toMatch(
      /aimed 1 .*\(0 of them moved by a track clip.*kept 1 unrotated \(1 at the world origin, 0 on or under a bone/
    );
    log.mockRestore();
  });
});

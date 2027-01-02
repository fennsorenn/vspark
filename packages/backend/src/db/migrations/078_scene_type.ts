// 078_scene_type: scenes are a mesh type of their own (`scene`), apart from
// their nodes (`scene_node`): dev-notes/plans/mesh-0.4-implementation.md,
// decision 33.
//
// `scene_nodes` stays as it is: a scene is a row of kind 'scene'. What names a
// mesh type beside an id changes where the id is a scene's:
//
// - `grants`: the root of a share;
// - `mesh_shares`: the root of a share from another server (`offer.kind` says
//   what it is), also in the grants kept with it, and the types it covers;
// - `mesh_cache`: a cached scene's own row, and the place of what sits right
//   below it.
//
// Delete records (`mesh_tombstones`) of scenes keep the old type name: ids are
// never used again, so they match nothing any more, and age out.

interface Db {
  prepare(sql: string): {
    all(...params: unknown[]): Record<string, unknown>[];
    run(...params: unknown[]): void;
  };
}
interface Root {
  rtype: string;
  id: string;
}

const withScene = (types: unknown): unknown =>
  Array.isArray(types) &&
  types.includes('scene_node') &&
  !types.includes('scene')
    ? ['scene', ...types]
    : types;

export default function run(db: Db): void {
  db.prepare(
    `UPDATE grants SET root_rtype = 'scene'
     WHERE root_id IN (SELECT id FROM scene_nodes WHERE kind = 'scene')`
  ).run();

  const scenes = new Set<string>();
  for (const r of db.prepare('SELECT * FROM mesh_shares').all() as {
    id: string;
    root_id: string;
    types: string;
    grants: string;
    offer: string | null;
  }[]) {
    const offer = JSON.parse(r.offer ?? 'null') as { kind?: string } | null;
    const isScene = offer?.kind === 'scene';
    if (isScene) scenes.add(r.root_id);
    const grants = (
      JSON.parse(r.grants) as { root: Root; types?: string[] }[]
    ).map((g) => ({
      ...g,
      root:
        isScene && g.root?.id === r.root_id
          ? { ...g.root, rtype: 'scene' }
          : g.root,
      types: withScene(g.types),
    }));
    db.prepare(
      'UPDATE mesh_shares SET root_rtype = ?, types = ?, grants = ? WHERE id = ?'
    ).run(
      isScene ? 'scene' : 'scene_node',
      JSON.stringify(withScene(JSON.parse(r.types))),
      JSON.stringify(grants),
      r.id
    );
  }

  for (const r of db
    .prepare("SELECT id, doc FROM mesh_cache WHERE rtype = 'scene_node'")
    .all() as { id: string; doc: string }[]) {
    const { kind, ...doc } = JSON.parse(r.doc) as Record<string, unknown>;
    if (kind !== 'scene') continue;
    scenes.add(r.id);
    db.prepare(
      "UPDATE mesh_cache SET rtype = 'scene', doc = ? WHERE rtype = 'scene_node' AND id = ?"
    ).run(JSON.stringify(doc), r.id);
  }
  for (const r of db
    .prepare('SELECT rtype, id, meta FROM mesh_cache')
    .all() as {
    rtype: string;
    id: string;
    meta: string;
  }[]) {
    const meta = JSON.parse(r.meta) as { place?: { parent?: Root } };
    const parent = meta.place?.parent;
    if (parent?.rtype !== 'scene_node' || !scenes.has(parent.id)) continue;
    parent.rtype = 'scene';
    db.prepare('UPDATE mesh_cache SET meta = ? WHERE rtype = ? AND id = ?').run(
      JSON.stringify(meta),
      r.rtype,
      r.id
    );
  }
}

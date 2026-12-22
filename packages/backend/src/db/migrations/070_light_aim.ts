// 070_light_aim: directional and spot lights shine along their node's local -Z
// since dev f53de553; before, they ignored the rotation and aimed at the world
// origin from one unit above the node. Saved lights with no rotation get one
// that aims them where they used to (user decision 2026-12-22, audit S#11
// option A). The rule and what is kept: transform/legacyLightAim.ts.
//
// Lights in a peer-owned project (owner_peer_id set: a mounted collaborator's
// tree, stored exactly as its author wrote it — migration 040) are left to
// their author's own install.
import {
  isUnrotatedAimedLight,
  parseComponents,
  rewriteLegacyLights,
  type AimNode,
} from '../../transform/legacyLightAim.js';

interface Db {
  prepare(sql: string): {
    all(...params: unknown[]): Record<string, unknown>[];
    run(...params: unknown[]): void;
  };
}

export function aimLegacyLights(db: Db): {
  aimed: number;
  origin: number;
  bone: number;
  degenerate: number;
  peer: number;
} {
  const rows = db
    .prepare(
      `SELECT n.id, n.parent_id, n.kind, n.components, n.bone_attachment,
              p.owner_peer_id
         FROM scene_nodes n LEFT JOIN projects p ON p.id = n.project_id`
    )
    .all() as {
    id: string;
    parent_id: string | null;
    kind: string;
    components: string | null;
    bone_attachment: string | null;
    owner_peer_id: string | null;
  }[];
  const nodes = new Map<string, AimNode>();
  const own: string[] = [];
  let peer = 0;
  for (const r of rows) {
    const node: AimNode = {
      kind: r.kind,
      components: parseComponents(r.components),
      parentId: r.parent_id,
      boneAttachment: r.bone_attachment,
    };
    nodes.set(r.id, node);
    if (!r.owner_peer_id) own.push(r.id);
    else if (isUnrotatedAimedLight(node)) peer++;
  }
  const counts = rewriteLegacyLights(
    own,
    (id) => nodes.get(id),
    (id, components) =>
      db
        .prepare('UPDATE scene_nodes SET components = ? WHERE id = ?')
        .run(JSON.stringify(components), id)
  );
  return { ...counts, peer };
}

export default function run(db: Db): void {
  const c = aimLegacyLights(db);
  const kept = c.origin + c.bone + c.degenerate + c.peer;
  if (c.aimed || kept)
    console.log(
      `[db] 070_light_aim: aimed ${c.aimed} directional/spot light(s) where they used to shine; ` +
        `kept ${kept} unrotated (${c.origin} at the world origin, ${c.bone} on or under a bone, ` +
        `${c.degenerate} under a zero-scale parent, ${c.peer} in a collaborator's project)`
    );
}

/**
 * World-transform composition for spawned scene-node clones.
 *
 * A spawn clone is rendered at the scene root (`parentId: null`) so it stays
 * visible even when its source template is hidden. But scene-node transforms
 * are applied per-node LOCALLY via React-Three-Fiber group nesting (a child's
 * world placement comes from its ancestors' groups), so a clone of a CHILD
 * node, hoisted to root with only its local transform, lands in the wrong
 * place — it loses every ancestor's translate/rotate/scale.
 *
 * This bakes the source node's full ancestor-composed WORLD transform into the
 * clone, so it renders exactly where the source sits while staying detached
 * from the (possibly hidden) template. The matrix math mirrors three.js
 * exactly (Euler order 'XYZ', Matrix4 compose/decompose; transform/trs.ts) so the baked TRS
 * decomposes to the same placement the frontend's group nesting would produce.
 *
 * Translation + rotation + uniform scale compose exactly; non-uniform scale
 * combined with ancestor rotation can introduce shear a single TRS can't
 * represent (a rare, pathological case) — still strictly better than dropping
 * all ancestor transform. Bone-attached ancestors aren't scene_nodes and
 * aren't captured (the source's BoneFollower handles that case live).
 */
import { getDb } from '../db/index.js';
import {
  composeWorld,
  localTRS,
  ZERO_TRS,
  type TRS,
} from '../transform/trs.js';

/** The world transform of `nodeId`, composed from its scene-node ancestor
 *  chain (walks `parent_id` to the root). */
export function nodeWorldTransform(nodeId: string): TRS {
  const db = getDb();
  const chain: TRS[] = [];
  let cur: string | null = nodeId;
  const seen = new Set<string>();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    // Re-prepare each step: the db wrapper finalizes a statement after one use.
    const row = db
      .prepare('SELECT parent_id, components FROM scene_nodes WHERE id = ?')
      .get(cur) as { parent_id: string | null; components: string } | undefined;
    if (!row) break;
    chain.push(localTRS(row.components));
    cur = row.parent_id;
  }
  if (chain.length === 0) return ZERO_TRS();
  return composeWorld(chain);
}

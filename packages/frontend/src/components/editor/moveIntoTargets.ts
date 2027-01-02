import { parentIdOf, rootsIn } from '../../mesh/tree';

/** What the scene tree's "Move Into" submenu offers for one node: the other
 *  nodes of its own scene it can move under — not itself, not its current
 *  parent, and nothing in its own subtree (that would make a cycle no scene
 *  root reaches). Each comes with its ancestors' names, so two "Group"s
 *  in different branches tell apart. */
export interface MoveIntoTarget<N> {
  node: N;
  /** Names from the top-level ancestor down to the node's parent. */
  path: string[];
}

interface TreeNode {
  id: string;
  name: string;
}

export function moveIntoTargets<N extends TreeNode>(
  nodes: readonly N[],
  nodeId: string
): MoveIntoTarget<N>[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const moving = byId.get(nodeId);
  if (!moving) return [];
  const rootOf = rootsIn(nodes);
  const ancestors = (n: N): N[] => {
    const out: N[] = [];
    const seen = new Set<string>([n.id]);
    let cur = byId.get(parentIdOf(n));
    while (cur && !seen.has(cur.id)) {
      out.unshift(cur);
      seen.add(cur.id);
      cur = byId.get(parentIdOf(cur));
    }
    return out;
  };
  return nodes
    .filter(
      (n) =>
        n.id !== moving.id &&
        n.id !== parentIdOf(moving) &&
        rootOf(n) === rootOf(moving)
    )
    .map((n) => ({ node: n, up: ancestors(n) }))
    .filter(({ up }) => !up.some((a) => a.id === moving.id))
    .map(({ node, up }) => ({ node, path: up.map((a) => a.name) }));
}

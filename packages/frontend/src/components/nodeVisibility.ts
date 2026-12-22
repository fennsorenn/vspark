import type { StageObject } from '../store/editorStore';

/**
 * Whether a scene node is shown: a graph's `visible` override wins over the
 * saved `hidden` flag, and a hidden ancestor (by either) hides it too.
 * The one rule for "is this node shown", used by the 3D renderer for the
 * flat-mounted kinds (which sit outside their parents' groups) and by the
 * default-light check.
 */
export function makeEffectiveVisible(
  nodes: readonly StageObject[],
  visibleOverrides: Readonly<Record<string, boolean>>
): (n: StageObject) => boolean {
  const byId = new Map(nodes.map((n) => [n.id, n] as const));
  const own = (n: StageObject): boolean => visibleOverrides[n.id] ?? !n.hidden;
  const ancestorHidden = (n: StageObject): boolean => {
    const seen = new Set<string>();
    let cur = n.parentId ? byId.get(n.parentId) : undefined;
    while (cur && !seen.has(cur.id)) {
      if (!own(cur)) return true;
      seen.add(cur.id);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    return false;
  };
  return (n) => own(n) && !ancestorHidden(n);
}

// 068_wire_scene_taps: interceptor and ARKit-tap nodes take their scene node
// as a `node` input instead of being told it by the graph's host (user
// decision 2026-12-22: no node knows where it lives). Stored graphs of
// behaviors and scene nodes get This Entity wired into each such node's
// unwired `node` input (`wireSceneTapTargets`), so they keep working and
// the canvas shows where the node comes from.
import {
  toDescriptorDoc,
  toGraphDescriptor,
  wireSceneTapTargets,
  type GraphDescriptorDoc,
} from '@vspark/shared/signal';

interface Db {
  prepare(sql: string): {
    all(...params: unknown[]): Record<string, unknown>[];
    run(...params: unknown[]): void;
  };
}

export default function run(db: Db): void {
  const rows = db
    .prepare(
      "SELECT id, descriptor FROM logic WHERE owner_kind IN ('behavior', 'scene_node')"
    )
    .all() as { id: string; descriptor: string }[];
  for (const row of rows) {
    let stored: GraphDescriptorDoc;
    try {
      stored = JSON.parse(row.descriptor || '{}') as GraphDescriptorDoc;
    } catch {
      continue;
    }
    const before = toGraphDescriptor(stored);
    const after = wireSceneTapTargets(before);
    if (after === before) continue;
    db.prepare('UPDATE logic SET descriptor = ? WHERE id = ?').run(
      JSON.stringify(toDescriptorDoc(after)),
      row.id
    );
  }
}

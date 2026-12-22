// 069_wire_mocap_sources: the VMC and iFacialMocap source nodes listen on
// their port themselves and report connection and tracking as outputs,
// instead of their behavior's manager doing it for them (user decision
// 2026-12-22: the port goes through the graph; no node knows the behavior it
// runs in). Stored graphs get This Entity wired into the source's `node`
// input, a Tracking Status node fed by the source in behavior graphs, and
// lose the VMC source's `host` input (`wireMocapSources`).
import {
  toDescriptorDoc,
  toGraphDescriptor,
  wireMocapSources,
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
      "SELECT id, owner_kind, descriptor FROM logic WHERE owner_kind IN ('behavior', 'scene_node')"
    )
    .all() as { id: string; owner_kind: string; descriptor: string }[];
  for (const row of rows) {
    let stored: GraphDescriptorDoc;
    try {
      stored = JSON.parse(row.descriptor || '{}') as GraphDescriptorDoc;
    } catch {
      continue;
    }
    const before = toGraphDescriptor(stored);
    const after = wireMocapSources(before, row.owner_kind);
    if (after === before) continue;
    db.prepare('UPDATE logic SET descriptor = ? WHERE id = ?').run(
      JSON.stringify(toDescriptorDoc(after)),
      row.id
    );
  }
}

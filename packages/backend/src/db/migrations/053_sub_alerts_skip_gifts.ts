// 053_sub_alerts_skip_gifts: existing Sub alerts stop firing for gifted subs.
//
// Twitch sends one subscription per recipient of a gift as well as the gift
// event itself, so a Sub alert set to "any" showed once per gifted sub on top
// of the Gift alert. New Sub alerts default to "not gifted"; decided (user,
// 2026-12-11): existing ones switch too.
//
// Which graphs: alerts are compose-layer composites (and the older built-in
// alert presets), whose queue graph is a `logic` row owned by a compose layer.
// In those, an `overlive_subscription` node whose `isGift` filter is unset or
// '' (any) gets 'false'. An explicit 'true' / 'false' is a choice and stays;
// graphs owned by anything else (Actions, behaviors, projects) are left alone.
//
// Descriptors are stored either with `nodes` as a list (older rows) or keyed by
// node id; both are handled.

interface Db {
  prepare(sql: string): {
    all(...params: unknown[]): Record<string, unknown>[];
    run(...params: unknown[]): void;
  };
}

type Node = { kind?: unknown; defaultConfig?: Record<string, unknown> };

/** Set `isGift: 'false'` on unset subscription filters; true when changed. */
export function skipGiftsIn(descriptor: { nodes?: unknown }): boolean {
  const nodes = descriptor.nodes;
  const list: Node[] = Array.isArray(nodes)
    ? (nodes as Node[])
    : nodes && typeof nodes === 'object'
      ? (Object.values(nodes) as Node[])
      : [];
  let changed = false;
  for (const n of list) {
    if (!n || n.kind !== 'overlive_subscription') continue;
    const cfg = n.defaultConfig ?? {};
    if (cfg.isGift !== undefined && cfg.isGift !== '') continue;
    n.defaultConfig = { ...cfg, isGift: 'false' };
    changed = true;
  }
  return changed;
}

export default function run(db: Db): void {
  const rows = db
    .prepare(
      `SELECT id, descriptor FROM logic
        WHERE owner_kind = 'compose_layer'
          AND descriptor LIKE '%overlive_subscription%'`
    )
    .all() as unknown as { id: string; descriptor: string }[];
  for (const row of rows) {
    let descriptor: { nodes?: unknown };
    try {
      descriptor = JSON.parse(row.descriptor) as { nodes?: unknown };
    } catch {
      continue; // unreadable: leave it as it is
    }
    if (!skipGiftsIn(descriptor)) continue;
    db.prepare('UPDATE logic SET descriptor = ? WHERE id = ?').run(
      JSON.stringify(descriptor),
      row.id
    );
  }
}

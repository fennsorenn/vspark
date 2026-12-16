// 060_frame_looks: frame layers refer to a look (plan:
// dev-notes/plans/themes.md, phase 1; @vspark/shared/looks).
//
// Before, a frame's config held `mode` / `style` / `color` / `color2` /
// `thickness` / `radius` (CSS mode) or `slice` / `width` / `repeat` / `fill`
// plus the layer's asset (9-slice image mode), or `style: 'custom'` with CSS
// declarations. Each becomes `config.look` — a built-in frame look and the
// values that differ from its defaults — or, for custom declarations, the
// layer's own code (`config.css`, `look.id` null). The old fields are removed;
// an image frame's asset moves into the look's `image` value.
import { frameConfigWithLook } from '@vspark/shared/looks';

interface Db {
  prepare(sql: string): {
    all(...params: unknown[]): Record<string, unknown>[];
    run(...params: unknown[]): void;
  };
}

export default function run(db: Db): void {
  const rows = db
    .prepare(
      `SELECT id, config, asset_id FROM compose_layers WHERE kind = 'frame'`
    )
    .all() as unknown as {
    id: string;
    config: string;
    asset_id: string | null;
  }[];
  for (const row of rows) {
    let config: Record<string, unknown>;
    try {
      config = JSON.parse(row.config || '{}') as Record<string, unknown>;
    } catch {
      continue;
    }
    const next = frameConfigWithLook(config, row.asset_id);
    if (!next) continue;
    db.prepare(
      'UPDATE compose_layers SET config = ?, asset_id = NULL WHERE id = ?'
    ).run(JSON.stringify(next), row.id);
  }
}

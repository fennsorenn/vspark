-- 059_themes_looks: a project's themes and their looks
-- (plan: dev-notes/plans/themes.md, @vspark/shared/looks).
--
-- A theme is an ordered, exportable set of looks with theme variables and
-- per-kind defaults; `own` marks the project's own theme. `source_id` +
-- `version` identify an imported theme across versions. `sort_key` is a
-- fractional index (the theme list's order, a look's order in its theme).
-- `vars` / `defaults` are JSON.
CREATE TABLE IF NOT EXISTS themes (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name        TEXT NOT NULL DEFAULT '',
  source_id   TEXT NOT NULL DEFAULT '',
  version     TEXT NOT NULL DEFAULT '',
  sort_key    TEXT NOT NULL DEFAULT '',
  own         INTEGER NOT NULL DEFAULT 0,
  vars        TEXT NOT NULL DEFAULT '{}',
  defaults    TEXT NOT NULL DEFAULT '{}',
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_themes_project ON themes(project_id);

CREATE TABLE IF NOT EXISTS looks (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  theme_id    TEXT NOT NULL REFERENCES themes(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  name        TEXT NOT NULL DEFAULT '',
  template    TEXT NOT NULL DEFAULT '',
  css         TEXT NOT NULL DEFAULT '',
  vars        TEXT NOT NULL DEFAULT '{}',
  sort_key    TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_looks_theme ON looks(theme_id);

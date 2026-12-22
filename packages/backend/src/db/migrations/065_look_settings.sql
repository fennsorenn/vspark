-- 065_look_settings: a project's look settings (the Looks dock;
-- @vspark/shared/looks `LookSettingsDoc`, colour-sources plan step 4).
--
-- First setting: the theme's colours follow a picture — `colour_source` is
-- the element whose picture it is (NULL: none), `colour_scheme` how the
-- picture's colours are used. The id is derived, 'ls:' || project_id.
CREATE TABLE IF NOT EXISTS look_settings (
  id             TEXT PRIMARY KEY,
  project_id     TEXT NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
  colour_source  TEXT,
  colour_scheme  TEXT NOT NULL DEFAULT 'two-colours',
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

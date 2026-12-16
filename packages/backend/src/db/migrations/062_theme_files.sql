-- 062_theme_files: what theme files need (plan: dev-notes/plans/themes.md,
-- phase 6). A look's `source_id` is its id in the theme file it came from —
-- updating an imported theme matches looks by it. A theme's `presets` (JSON,
-- keyed by id: name, description, root kind, preset payload) travel and go
-- with the theme.
ALTER TABLE looks ADD COLUMN source_id TEXT NOT NULL DEFAULT '';
ALTER TABLE themes ADD COLUMN presets TEXT NOT NULL DEFAULT '{}';

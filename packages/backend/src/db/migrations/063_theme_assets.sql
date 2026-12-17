-- 063_theme_assets: the project files a theme owns (plan:
-- dev-notes/plans/theme-assets.md). JSON, keyed by asset id (true: owned,
-- null: removed), like `presets`. A file belongs to at most one theme; the
-- editor keeps that when it moves a file between themes.
ALTER TABLE themes ADD COLUMN assets TEXT NOT NULL DEFAULT '{}';

-- 057_video_settings: a project's video output settings (Settings → Video).
--
-- First setting: compose scenes that are not on air render at a low frame
-- rate (`off_air_fps`, 0 = not at all) while `off_air_throttle` is on
-- (@vspark/shared/videoOutput). Off by default.
--
-- The id is derived, 'vs:' || project_id.
CREATE TABLE IF NOT EXISTS video_settings (
  id                TEXT PRIMARY KEY,
  project_id        TEXT NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
  off_air_throttle  INTEGER NOT NULL DEFAULT 0,
  off_air_fps       REAL NOT NULL DEFAULT 2,
  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
);

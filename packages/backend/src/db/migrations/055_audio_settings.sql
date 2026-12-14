-- 055_audio_settings: a project's audio output settings (Settings → Audio).
--
-- Every viewer used to play the project's sounds and media audio, so with
-- several viewers open every sound played several times. One row per project
-- picks who plays instead (@vspark/shared/audioOutput): a mode, the compose
-- scenes it concerns, and the output device for output windows.
--
-- The id is derived, 'as:' || project_id. `scenes` is a JSON array of compose
-- scene ids; `device` an output device label, NULL = the system default.
CREATE TABLE IF NOT EXISTS audio_settings (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
  mode        TEXT NOT NULL DEFAULT 'auto',   -- auto | manual | web | app
  scenes      TEXT NOT NULL DEFAULT '[]',
  device      TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

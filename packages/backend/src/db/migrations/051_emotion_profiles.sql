-- 051_emotion_profiles: calibration profiles of the Emotion Detection behavior.
--
-- One row per profile: the user's face as one tracker sees it, as a few seconds
-- of raw ARKit frames per state (neutral, each emotion, each optionally while
-- talking). Project-wide (owner decision 2026-12-08): every avatar of the
-- project can use the same profile; the behavior refers to it by id. The row is
-- the persisted form of an `emotion_profile` mesh document (sync/resources.ts).
-- `source` is the kind of the tracker behavior the frames came from; `captures`
-- is JSON (@vspark/shared/emotionDetection, EmotionCapture[]).

CREATE TABLE IF NOT EXISTS emotion_profiles (
  id         TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name       TEXT NOT NULL DEFAULT '',
  source     TEXT NOT NULL DEFAULT '',
  captures   TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_emotion_profiles_project ON emotion_profiles(project_id);

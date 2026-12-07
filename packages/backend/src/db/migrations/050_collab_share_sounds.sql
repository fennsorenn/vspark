-- 050_collab_share_sounds: per collab link, whether the author's project
-- sounds (sound cues: TTS, Play sound) also play for the peer that mounts the
-- shared scene. Only meaningful on 'author' rows; off by default (decided by
-- the user, 2026-12-07: a per-link switch, off unless the author turns it on).
ALTER TABLE collab_scenes ADD COLUMN share_sounds INTEGER NOT NULL DEFAULT 0;

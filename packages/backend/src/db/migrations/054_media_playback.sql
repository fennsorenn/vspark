-- 054_media_playback: a video or audio entity's shared playback state.
--
-- Media commands (graph Media Control node, clip event lanes, plugins) used
-- to be fire-and-forget events: every viewer started its own <video> when it
-- heard one, at its own moment, and a viewer that connected later never heard
-- it. Now each video/audio entity (a scene node or a compose layer) has one
-- playback document, written by the backend, that every player follows: the
-- position is DERIVED from start_epoch against the wall clock, like
-- clip_playback (038). Kept across restarts (decided by the user, 2026-12-11),
-- so a looping video carries on where it should be.
--
-- The id is derived, 'mp:' || target_id. No foreign key: the target is a row
-- of scene_nodes or compose_layers (target_kind says which); the mesh removes
-- the document together with its target (it is parented to it).
CREATE TABLE IF NOT EXISTS media_playback (
  id              TEXT PRIMARY KEY,
  target_kind     TEXT NOT NULL,                 -- scene_node | compose_layer
  target_id       TEXT NOT NULL UNIQUE,
  state           TEXT NOT NULL DEFAULT 'stopped', -- playing | paused | stopped
  start_epoch     INTEGER,                       -- ms, mesh-clock anchored
  paused_at_t     REAL,                          -- position (s) while paused
  source_asset_id TEXT,                          -- swapped-in collection video
  volume          REAL,                          -- command-set volume, or NULL
  muted           INTEGER,                       -- command-set mute, or NULL
  origin          TEXT NOT NULL DEFAULT 'command', -- command | autoplay
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

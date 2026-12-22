-- 070_scheduled_animation_cycle: a repeating animation queue.
--
-- An api_controller queue with loopMode 'queue' repeats the whole list. Its
-- entries carry the cycle they belong to: cycle_start (ms, mesh-clock
-- anchored and localized on receive, like start_epoch) and cycle_ms (the
-- length of one pass). A peer places an entry in the current pass as
-- (now - cycle_start) mod cycle_ms against its own offset start_epoch -
-- cycle_start, so no timer rewrites the timeline. Both NULL for an entry
-- that plays once (loopMode 'none' / 'last').
ALTER TABLE scheduled_animations ADD COLUMN cycle_start INTEGER;
ALTER TABLE scheduled_animations ADD COLUMN cycle_ms INTEGER;

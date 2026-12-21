-- 064_look_frames: the frame a look is made for (@vspark/shared/looks
-- `LookFrame`, user decision 2026-12-21). JSON: { look, vars } — `look`
-- null: meant to have no frame; the column null: no preference.
ALTER TABLE looks ADD COLUMN frame TEXT;

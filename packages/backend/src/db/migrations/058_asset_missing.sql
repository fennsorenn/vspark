-- 058_asset_missing: a project file whose file on disk is gone.
--
-- The uploads-folder scan (routes/shared.ts discoverAssets, run by the folder
-- watcher) sets `missing` when a listed file was deleted outside vspark and
-- clears it when the file is back at the same path. The row stays, so
-- everything that uses the file works again once it is put back.
ALTER TABLE asset_files ADD COLUMN missing INTEGER NOT NULL DEFAULT 0;

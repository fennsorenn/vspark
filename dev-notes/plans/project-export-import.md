# Plan: Streaming mesh blobs, then project export / import

> **Status:** shipped on `feature/streaming-blobs-export` (2026-12-13)

> Branch: `feature/streaming-blobs-export`

## Goal

Users can export a project to a single `.vspark` file and import it again, on the
same or another vspark install. The bytes go over the mesh blob store. That store
holds each blob whole in RAM and caps blobs at 64 MB. So the blob store first
learns to stream large blobs to and from disk, and export / import sit on top.

## Constraints

- **[decided]** (user, 2026-12-13) The file moves between tab and server as mesh
  blobs, not over REST (mesh is the sole client↔server channel, `mesh.md` principle 7).
- **[decided]** (user, 2026-12-13) Streaming, disk-backed blobs are built first,
  rather than one blob per asset or a raised cap.
- **[decided]** (user, 2026-12-13) Import always creates fresh ids. Every old id is
  rewritten throughout the dump, JSON configs included, so a file can be imported
  next to its original or several times.
- **[decided]** (user, 2026-12-13) The export has three switches: **data**, **assets**
  and **secrets**. Secrets are off by default.
  - Without secrets, accounts and connections come back as entries that need
    logging in again.
  - A file without data is an asset pack. Importing it adds its files to the
    current project's asset library instead of creating a project.
- **[observed]** `BlobService` (`packages/mesh/src/blobs.ts`) holds blobs whole in RAM:
  - the receiver allocates `size` before the first chunk arrives;
  - hashing is `crypto.subtle.digest`, which needs the whole buffer;
  - `serve` queues every chunk at once;
  - `MemoryBlobStore` is an LRU with a 256 MB cap.
- **[observed]** The only blob consumers are generated audio (`media_control/manager.ts`,
  `putHashed`), sound cues (`frontend/src/mesh/soundCues.ts`) and plugin fields
  (`PluginFieldExtras.tsx`). All of them use small blobs.
- **[observed]** Project data lives in about 20 project-scoped tables. Assets are
  files under `uploads/`, referenced by path in `asset_files.stored_path` and in node
  `file_path` / configs. Secrets sit in `overlive_accounts.credentials`,
  `plugin_accounts.credentials`, `overlive_app_credentials` and OBS connection passwords.

## Part 1: streaming blobs (mesh)

1. **Store interface.** `BlobStore` becomes ranged and streaming:
   - `stat(hash)`
   - `read(hash, offset, length)`
   - `writer(): {write(chunk), commit(hash, mime), abort()}`
   - `pin` / `ttl`

   `MemoryBlobStore` keeps working for small blobs and tests.
2. **Backend disk store.** Files in the data dir (`blobs/<hash>`), written as temp
   files and renamed on commit. TTL / LRU over a disk cap.
3. **Browser store.** Holds `Blob` / `File` objects. The browser keeps big Blobs on
   disk by itself, and a `File` from an `<input>` is read lazily in slices.
4. **Incremental hashing.** One SHA-256 that updates chunk by chunk, both in the
   browser and in Node.
5. **Flow control.** The receiver asks for a window of chunks at a time
   (`blob_get {rid, hash, offset, window}` + `blob_more`), so the sender never queues
   the whole blob. A fetch that switches source can carry on from its offset.
6. **Limit.** `MAX_BLOB_BYTES` is raised (configurable). The declared size is checked
   against the store's free space before receiving. Bytes are written as they
   arrive and never preallocated.
7. **API.** `put` / `fetch` stay for small blobs. New `putStream` / `putFile` and
   `fetchTo(sink)` / `open(hash)` for big ones.

## Part 2: export / import

- **Export:** the tab sends a control request `{projectId, data, assets, secrets}`.
  The backend writes a zip to the disk store and answers with a BlobRef. The tab
  fetches the ref as a `Blob` and saves it.
  - Zip layout: `manifest.json` (format version, vspark version, switches), `data.json`
    (rows per table), `assets/<hash>`.
- **Import:** the tab puts the chosen `File` as a blob and sends a control request
  with the ref. The backend fetches it to disk, checks the manifest, and then:
  - remaps the ids;
  - copies the assets into `uploads/` (deduplicated by hash);
  - writes the rows through the mesh store;
  - answers with the new project id.
- **UI:** "Export…" and "Import…" on the Home project list, with an export dialog
  holding the three switches. Plus i18n en/de, a help page section, `vs-` handles and
  tests.

## Decisions (user, 2026-12-13)

- **[decided]** Incremental hashing with `@noble/hashes` (new dependency, MIT,
  pure JS). Node may plug in `node:crypto` instead.
- **[decided]** The backend builds and unpacks the zip; it travels as one streaming
  blob.
- **[decided]** The browser keeps big blobs as `Blob` / `File` objects, not in OPFS.
- **[decided]** The blob cap is 4 GB and configurable, with a free-space check before
  receiving.
- **[decided]** Import writes every row as exported in one SQL transaction (all or
  nothing). It then mirrors the bound documents into the mesh (`mirrorIntoMesh`) and
  starts the runtimes explicitly. It does not write through the mesh store, whose
  lifecycles would regenerate graphs while the import is running.
- **[decided]** Behaviors are imported as exported, enabled state included.
  - **[observed]** Behavior managers run the behaviors of every project, so a copy
    imported next to its original also starts that original's network receivers.

## Out of scope

- Moving uploads, thumbnails and screenshots onto blobs (W7).
- Exporting one scene on its own.

# Project archive — export / import (.vspark)

**Status: Implemented** (branch `feature/streaming-blobs-export`, 2026-12-13). Plan and
decisions: [plans/project-export-import.md](../plans/project-export-import.md).

A project is exported to one `.vspark` zip and imported on the same or another
install. The zip travels tab ↔ server as one streaming mesh blob
([mesh.md § Blobs](mesh.md#blobs)).

**Decided (user, 2026-12-13):**
- The file moves as a mesh blob, not over REST (mesh principle 7).
- Import always creates fresh ids, so a file can be imported next to its original
  or several times.
- Three export switches: data, assets, secrets. Secrets are off by default.
- A file without data is an asset pack added to an existing project.
- The backend builds and unpacks the zip.
- Import writes every row in one SQL transaction, then mirrors into the mesh; it
  does not write through the mesh store.
- Behaviors are imported as exported, enabled state included. (Observed: behavior
  managers run every project's behaviors, so a copy next to its original also
  starts its network receivers.)

## Code

| Where | What |
| ----- | ---- |
| `packages/backend/src/projectArchive/tables.ts` | `TABLES: TableSpec[]` — which tables, row selection, secret columns, resets, bound rtype |
| `packages/backend/src/projectArchive/remap.ts` | `planRemap` / `remapper` / `remapRows` — the id remap |
| `packages/backend/src/projectArchive/archive.ts` | `exportProject` (→ temp zip), `importArchive`, `ArchiveError` |
| `packages/backend/src/mesh/projectArchiveCommands.ts` | the `project_archive` command handler |
| `packages/shared/src/models/commands.ts`, `types/projectArchive.ts` | `project_archive` message type; `ProjectArchiveCommand` / `Reply` / `Error` |
| `packages/frontend/src/mesh/projectArchive.ts` | `exportProjectFile`, `importProjectFile`, `offerFile`, `saveBlob` |
| `packages/frontend/src/components/ProjectArchive.tsx` | `ExportProjectPanel`, `ImportProjectButton` (wired in `Home.tsx`) |

## Format

Zip with:
- `manifest.json` — `format: 'vspark-project'`, `formatVersion: 1`, `vsparkVersion`,
  `migrations` (applied on the exporting install), `contents` (the switches),
  `project`.
- `data.json` — `{ tables: { <table>: rows[] } }`.
- `files/<path below uploads>` — asset files.

MIME `application/vnd.vspark.project+zip`.

## Tables

`TABLES` in `tables.ts` lists 23 project-owned tables in insert order (projects,
asset_files, scene_nodes, behaviors, camera_effects, triggers, animation_clips,
compose_layers, track clips + lanes/keyframes/events, actions, logic, presets,
emotion_profiles, variables, audio_settings, obs_connections, overlive app
credentials / accounts, plugin_accounts, plugin_apps). Each entry has a `where`
clause bound to the project id (sub-selects for child tables).

Left out on purpose: runtime state (clip / media playback, scheduled animations,
presence), shares (`grants`: they name peers of this install), audit logs,
install-wide tables (players, peers, client credentials).

## Id remap

`remap.ts` replaces every row id with a fresh one. An id is **atomic** when it
contains no other row id; atomic ids are replaced everywhere as substrings, across
all columns and JSON configs. So derived ids follow automatically, e.g.
`breathing:comp-…`, `var:<pid>::goal`, `<pid>:spotify:spotify`, and
`/uploads/<pid>/…` paths.

## Secrets

With secrets off, `TableSpec.secrets` columns are blanked: OBS password, overlive
`client_secret` / `credentials`, `plugin_accounts.credentials`, `plugin_apps.secrets`.
`reset` columns (connection status) are reset on import either way;
`resetWithoutSecrets` additionally marks overlive accounts `needs_reauth`.
The project row is reset to `{ owner_peer_id: null, active: 0 }` always, so every
import (including archives from before migration 056) arrives **inactive**
(user decision, 2026-12-14; see [projects.md](projects.md)).

## Asset packs (data off)

The export contains the project's uploads folder minus thumbnails. Import asks for
a `targetProjectId`: files with identical content are skipped, conflicting names
get `-2`, `-3`…, Live2D bundles are renamed as a whole; then `discoverAssets`.

## Import write path

1. Refuse non-zips (`not_an_archive`) and archives with a newer format or unknown
   migrations (`newer_version`).
2. A file whose manifest does not list migration `070_light_aim.ts` has its unrotated
   directional and spot lights aimed where they used to shine, the same rewrite as the
   migration ([scene-graph.md](scene-graph.md#light-aim)). Behaviors with a `sort_order`
   (a file from before migration 080) get order keys in that order. Other data migrations
   are not replayed on import.
3. Remap ids. Files outside the project's folder (shared or another project's)
   keep their path when free or identical; otherwise they are copied into
   `<newPid>/imported/` and references are rewritten.
4. All rows in one SQL transaction with deferred foreign keys.
5. `mirrorIntoMesh` per bound rtype (scene nodes and compose layers by depth),
   `refreshAllBehaviorManagers`, `logicLifecycle.onCommitted` for non-behavior
   graphs, `discoverAssets`. The project is inactive, so its runtimes do not start
   until the user activates it.

## Mesh command

`project_archive` is a tab → own-server mailbox request
([mesh.md § Commands and messages](mesh.md#commands-and-messages-mailboxes)).
- **Export:** the backend writes the zip, `putStream`s it with a 30 min TTL, and
  replies with the `BlobRef`; the tab fetches it and saves it (`saveBlob`).
- **Import:** the tab hashes the chosen `File` and keeps it in its
  `BlobObjectStore` without copying (`offerFile`), sends the ref; the backend
  `ensure`s it into its disk store and reads it in ranges.
- **Duplicate:** the request names a project and the copy's name (the tab sends
  the localized "<name> (copy)"; without one the backend uses English). The
  backend exports data + assets + secrets to a temp file and `importArchive`s it
  with `projectName`, so no blob goes to the tab. The copy arrives inactive like
  any import. **Decided** (user, 2026-12-28, UX plan decision 82): logins are
  copied, the copy is named "<name> (copy)", starts inactive, and Home stays put
  with a notice. The command reports no percentage, so the card shows elapsed
  seconds while it runs.

## UI

Home page: export panel with data / assets / secrets switches (secrets off by
default, only available with data); import button that asks for a target project
when the file is an asset pack; **Duplicate** in each card's ⋯ menu (busy line
`vs-project-duplicating`, success notice with Open, failure as a toast). i18n in
the `home` namespace (en/de); help sections `overview.md#export-import` and
`overview.md#duplicate`.

## Extending

- **New project-owned table:** add a `TableSpec` entry to `TABLES` (a `where`
  selecting the project's rows; `secrets` / `reset` where relevant). A table not
  listed is silently not exported.
- **Table bound to the mesh:** set `rtype`, so import mirrors its rows into the
  mesh. Mirroring order for hierarchical rtypes is by depth (see `archive.ts`).
- Ids in new columns or JSON configs are remapped automatically as long as they
  contain the row id as a substring.

## Tests

`packages/backend/test/projectArchive.test.ts`,
`packages/frontend/test/components.projectArchive.test.tsx`,
`packages/frontend/test/home.duplicate.test.tsx`,
`e2e/tests/cov-project-archive.spec.ts`, `e2e/tests/cov-project-duplicate.spec.ts`. A real-data check on a copy of the dev DB
(reported, not automated): all 23 tables matched row counts, 317 MB archive, export
~1 s, import ~4.4 s.

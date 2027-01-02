# Projects: the `project` document and activation

**Status:** implemented (branch `feature/project-activation`, 2026-12-14). Plan:
[plans/project-activation.md](../plans/project-activation.md).

A project is the top-level workspace (`projects` table). Since migration 056 it
carries an `active` flag: an inactive project keeps its data and stays editable,
but none of its server-side runtimes run.

## User decisions (2026-12-14)

- **Decided:** any number of projects can be active at once; the switch is per
  project.
- **Decided:** inactive stops everything that runs on the server. Data and
  editing stay. Viewers still show the scene, but nothing in it moves or reacts.
- **Decided:** opening an inactive project in the editor shows a banner with an
  **Activate** button. Nothing switches on automatically.
- **Decided:** existing projects are active after the update, new projects start
  active, imported projects start inactive.
- **Decided:** the switch travels as a `project` mesh document bound to the
  `projects` table, and Home's project list moves onto the mesh.

## Data

- Migration `056`: `projects.active INTEGER NOT NULL DEFAULT 1`.
- Import: `projectArchive/tables.ts` resets `{ owner_peer_id: null, active: 0 }` on
  the project row, applied always, so archives made before 056 also import
  inactive. See [project-archive.md](project-archive.md).
- Peer-owned projects (`owner_peer_id` set, mounted collab scenes) keep the
  default and stay active; they are not loaded into the `project` collection.

## `project` mesh document

- Model `ProjectModel` in `shared/src/models/projects.ts`. Resource in backend
  `sync/resources.ts`; `@stored` class in backend `projects/stored.ts`.
- `validate` (`projects/stored.ts`): a project stays under this server's home; `name` required, at most 200 chars; `description` at most 2000
  chars; writes to peer-owned projects are refused, and peer-owned rows are not
  mirrored.
- REST `POST` / `PUT` / `DELETE /api/projects` write through the collection; `PUT`
  accepts `active`. They remain for outside callers. Backend tests that create
  projects over REST need `makeTestApp({ mesh: true })`.
- See [mesh.md](mesh.md) for the per-rtype write table.

## Activation — `backend/src/projects/`

- `activation.ts`:
  - `isProjectActive(id)`;
  - `activeProjectIds()` — active and not peer-owned;
  - `onProjectActivation(fn(projectId, active))` — reconciler registry;
  - `projectActivationChanged(id)` — refreshes all behavior managers, runs the
    reconcilers, emits the plugin `loaded` / `unloaded` event.
- `activeSql.ts` — `ACTIVE_PROJECT_NODES`, the SQL fragment runtimes use to
  restrict their queries to nodes of active projects.
- Reconcilers are registered in `backend/src/index.ts`.

What filters on activation today:

| Runtime | Where |
|---|---|
| Behaviors | `behaviors/refresh.ts` queries filter by `ACTIVE_PROJECT_NODES` ([component-managers.md](component-managers.md)) |
| Logic graphs | `logic/manager.ts` `start()` skips inactive projects; `reconcileProject(projectId)` ([project-graphs.md](project-graphs.md)) |
| Autoplay track clips | `track_clips/lifecycle.ts` `startAutoplayClips` filter; `reconcileProjectClips(projectId, active)` ([track-clips.md](track-clips.md)) |
| Media autoplay | `media_control/autoplay.ts` ([media.md](media.md)) |
| Overlive, OBS WebSocket | `refreshProject` tears down when inactive ([overlive.md](overlive.md), [obs.md](obs.md)) |
| Plugins | `projects.loaded()` returns active projects; `onLoaded` / `onUnloaded` follow activation ([plugins.md](plugins.md)) |
| Compose output windows | `output_window/manager.ts` `desiredWindows` skips scenes of inactive projects; `index.ts` resyncs on `onProjectActivation` ([compose.md](compose.md#obs-window-capture-output)) |
| Audio window (mode `app`) | `audio_output/manager.ts` `routeAll` asks for the window only for active projects; `initAudioOutput` reschedules routing on `onProjectActivation`. Audio routes of inactive projects are still computed ([audio-output.md](audio-output.md)) |

### Adding a new per-project runtime

Inferred from the existing runtimes, not a stated rule: filter the runtime's
start-up query on active projects (`isProjectActive` / `activeProjectIds` /
`ACTIVE_PROJECT_NODES`), and register a reconciler with `onProjectActivation` in
`index.ts` that starts or stops the project's instances.

## Frontend

- `frontend/src/mesh/projects.ts`: `useProjects`, `useProjectDoc`,
  `useProjectsLoaded`, `createProject`, `setProjectActive`, `deleteProject`.
- `useProjectsLoaded()` is true once the tab's `project` subscription has had
  its first snapshot (`projectsLoaded()` / `onProjectsLoaded()` in
  `mesh/peer.ts`). Before that, a project missing from the replica is not known
  to be missing; pages that show "project not found" (`components/NotFound.tsx`)
  wait for it. A new page that resolves a project id from the URL can use the
  same check.
- **Decided** (user, 2026-12-14): project writes (create, delete, the active
  switch) are not undoable (`undo: false`) — they are not edits inside a
  project, and the tab's undo stack spans pages. (It is cleared when another
  project opens.)
- A tab holds every project's `project` document, but the content of the open
  project only: see [mesh.md](mesh.md#what-a-tab-holds).
- Home (`pages/Home.tsx`) lists, creates, edits and deletes projects through the
  collection; a card's name and description edit in place (`EditableName`,
  see [frontend.md § In-place rename](frontend.md#in-place-rename): click the
  name or the card's Rename…; click the description, or "Add a description"
  when it is empty — a textarea where Enter adds a line and Ctrl+Enter or blur
  saves) and save through `updateProject(id, { name?, description? })` (an
  empty name is ignored, not undoable like the other project writes); each card has an Active checkbox (`vs-project-active`).
- Editor: `components/editor/InactiveProjectBanner.tsx`
  (`vs-inactive-project-banner`, `vs-project-activate`).
- i18n: home `card.active` / `card.inactive` / `card.activeHint`, `help.active`;
  editor `inactive.*`; misc `write.subject.project`. Help: `overview.md`
  `{#active}` (en + de); the export-import section says imports start inactive.

## Tests

- Backend `test/projects.activation.test.ts`; `projectArchive.test.ts` asserts
  imports are inactive. `output_window.manager.test.ts` (an inactive project's
  compose scenes get no window) and `audio.output.test.ts` (audio window follows
  the switch) cover the output windows.
- Frontend `test/projects.activation.test.tsx`.
- e2e `tests/cov-project-activation.spec.ts`.

## Open follow-ups

- Done in mesh phase 1 ([mesh.md § Homes and the tree](mesh.md#homes-and-the-tree)):
  scenes, compose scenes, project graphs, actions, variables and the other
  project-wide documents hang off `project`, so deleting a project removes them
  through the mesh (a tombstone each) instead of leaving them in the replica until
  a restart. The first type parented to `project` was `asset_file` (see
  [asset-management.md](asset-management.md)). Whether a project delete should
  reach collaborators this way is an open question to the user (plan
  [mesh-home-tree.md](../plans/mesh-home-tree.md), open questions from phase 1).

# Plan: Active and inactive projects

> **Status:** done (2026-12-14; commits `b6c2fcc2`, `2b0370b8`, `4cec944c`). See [modules/projects.md](../modules/projects.md).

> Branch: `feature/project-activation`

## Goal

Projects can be switched on and off. An inactive project keeps its data and can
be edited, but nothing of it runs on the server. Today every project's
behaviors, graphs and connections run at once, even with no tab open.

## Constraints

- **[decided]** (user, 2026-12-14) Any number of projects can be active at once.
  The switch is per project.
- **[decided]** (user, 2026-12-14) Inactive stops everything that runs: behaviors,
  Logic graphs, actions and hotkeys, autoplay clips, the Twitch/StreamElements
  (Overlive) and OBS connections, and the plugins' per-project work. Data and
  editing stay. Viewers still show the scene, but nothing in it moves or reacts.
- **[decided]** (user, 2026-12-14) Opening an inactive project in the editor shows
  a banner with an **Activate** button. Nothing switches on by itself.
- **[decided]** (user, 2026-12-14) After the update every existing project is
  active. New projects start active; imported projects start inactive.
- **[decided]** (user, 2026-12-14) The switch travels as a new `project` mesh
  document (name, description, active) bound to the `projects` table. Home's
  project list moves onto the mesh too, which closes that REST gap.
- **[observed]** The runtimes that start per project, and what each reads today:
  - behavior managers: `behaviors/refresh.ts`, 10 queries over all `behaviors`
    rows;
  - Logic: `logic/manager.ts` `startAllEnabled` and `reconcile`;
  - Overlive: `overlive/manager.ts` `startAll` and `refreshProject`;
  - OBS WebSocket: `obs/ws_manager.ts` `startAll` and `refreshProject`;
  - autoplay clips: `track_clips/lifecycle.ts` `startAutoplayClips`;
  - plugins: `ctx.projects.loaded()`, `onLoaded` and `onUnloaded`, which today
    fire on create and delete.
- **[observed]** Peer-owned projects (`owner_peer_id`, mounted collab scenes) are
  not part of the user's list. Their rows keep the default and stay active, so
  mounted scenes behave as before.
- **[observed]** `DELETE /api/projects/:id` deletes the SQL row (cascade), but it
  leaves that project's documents in the mesh replica until a restart. This
  existed before the plan and is out of scope.

## Approach

1. Migration `056_project_active`: `projects.active INTEGER NOT NULL DEFAULT 1`.
2. `project` resource and binding:
   - Load and save `{id, name, description, active, createdAt}`.
   - Tabs may create, update and delete. Peer-owned rows are not loaded.
   - Save changes `active`, and the change runs `projectActivation.changed(id)`.
   - Create emits `projectCreated`. Remove deletes the row the way the REST route
     does.
   - The REST routes stay for outside callers and write through the collection.
3. `projects/activation.ts`:
   - `isProjectActive(id)`.
   - `changed(id)`, which reconciles every runtime for that project:
     - refresh the behavior managers;
     - reconcile the project's Logic graphs;
     - `overlive.refreshProject` and `obsWs.refreshProject`;
     - start or stop the autoplay clips;
     - emit the plugin loaded / unloaded event.
4. Each runtime filters on active projects: the refresh queries,
   `startAllEnabled` / `reconcile`, `startAll` / `refreshProject`, autoplay, and
   the plugin `projects.loaded()`.
5. Import: the archive's project row arrives with `active = 0`.
6. Frontend:
   - Home lists, creates and deletes projects through the `project` collection.
     Each card gets an active switch.
   - The editor shows a banner with **Activate** while the project is inactive.
   - i18n en/de, a help section, `vs-` handles, and tests.

## Out of scope

- Making `project` the parent document of scenes and project-owned graphs, so
  that a project's removal also removes its documents from the mesh. Worth doing
  later; it changes containment and the collab grants.

## Follow-ups (open)

- `ViewerPage`, `AccountsPanel` and `Editor` still read the project list over
  REST (`api.getProjects`).
- Frontend `api/client` `createProject` / `deleteProject` / `updateProject` are no
  longer used anywhere in the frontend (checked 2026-12-14).
- Project writes are `undo: false`; an implementation choice, not yet confirmed
  by the user.

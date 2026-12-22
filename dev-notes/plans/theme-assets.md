# Plan: Theme assets — themes own files and presets, moved by drag and drop

> **Status:** done — merged into `dev` 2026-12-17 (ebddb74b; commits 3c774614, e53b2901, 8c340368)

> Branch: `feature/theme-assets`

## Goal

A theme can carry any project file (image, model, Live2D model, animation, video,
audio) and presets, so a theme file brings a whole kit — e.g. the Kiraya Fern icon set —
into another project. In the asset manager and the preset library, a theme's files and
presets are listed in their own section; you move things into a theme by dragging them
onto its section.

## Constraints

- **[decided]** (user, 2026-12-17) Theme-owned assets and presets are shown in separate
  sections, one per theme; dragging a file or preset onto a theme's section moves it
  there. Works for every asset type, models included.
- **[decided]** (user, 2026-12-17) An asset belongs to at most one theme; copying is
  allowed (a copy is a separate file that can belong to another theme).
- **[decided]** (user, 2026-12-17) Deleting a theme that owns assets or presets asks each
  time: keep them in the project, or delete them with the theme.
- **[decided]** (user, 2026-12-17) Moving a preset into a theme moves only the preset, not
  the files it uses. (Theme files keep bundling the files a theme's presets use, as
  today — `presetFiles`.)
- **[decided]** (project rule, memory `mesh_sole_channel`) No new REST routes; new
  client↔server actions go over the mesh control channel.
- **[observed]** `asset_file` docs are written by the server only (`assets/store.ts`);
  tabs read them and upload / delete over REST. Themes (`theme` docs) are tab-authored.
- **[observed]** Project presets live in the `presets` table, reached over REST (list,
  create from a live subtree, delete). Theme presets live in the theme doc
  (`Theme.presets`, column `themes.presets`).
- **[observed]** Theme files are packed and read whole in memory, capped at 64 MB
  (`mesh/themeFileCommands.ts`). They travel as mesh blobs, which stream; the project
  archive (`projectArchive/archive.ts`) already streams its zip to / from disk.
- **[observed]** A Live2D model is one asset row pointing at its `*.model3.json` inside a
  folder `uploads/<project>/live2d/<dir>/`; the folder holds the rest of the model.
- **[observed]** The project archive remaps every occurrence of an old id anywhere in the
  dump, so ids used as JSON keys in `themes` columns survive a project import.

## Design choices (Claude, 2026-12-17 — not user decisions, open to change)

- **Ownership lives in the theme doc**: `Theme.assets?: Record<assetId, true | null>`
  (column `themes.assets`, migration 063), like `Theme.presets`. Reason: themes are
  tab-authored mesh docs, asset rows are server-written; this needs no new write path
  for asset rows, and a theme file / project archive carries it with the theme. (In the
  discussion I first said "on the asset itself"; this is the same behaviour.)
  "At most one theme" is kept by the move action (it removes the asset from its previous
  theme in the same batch). If two themes ever list the same asset (concurrent edits),
  the first theme in theme order shows it.
- **Drop = move, Ctrl-drop = copy** (the copy cursor shows while Ctrl is held). The
  existing "Theme" button on project presets stays (it copies).
- Sections: themes first (theme order), then **Project** (things in no theme). A theme's
  section shows when it has items of that tab's kind, and always for the theme open in
  the look editor (an empty drop target). The Project section is a drop target too
  (moves out of a theme).
- **Theme import ownership**: a theme asset reuses an identical file already in the
  project only when that file is in no theme or in the theme being updated; otherwise
  it is written as a separate copy (so importing a theme never takes a file away from
  another theme). Files that are not theme assets (image values, `presetFiles`) keep
  today's reuse-any-identical behaviour.
- **Usage check on theme delete** (the "delete with the theme" choice): files are listed
  with the elements that still use them, found by searching the project's documents
  (scene nodes, compose layers, behaviors, logic, track clips, looks, themes) for the
  asset's id or path. There is no usage finder today.
- **Undo**: moves within theme / between themes are theme-doc writes and undo like other
  edits. Server-made copies and presets created from a payload are not undoable (as
  uploads are not).

## Files in scope

- `packages/shared/src/looks.ts` — `Theme.assets`; `ThemeFile.assets`.
- `packages/shared/src/types.ts` — `LibraryCommand` / `LibraryReply`; theme file
  command types if they change.
- `packages/backend/src/db/migrations/063_theme_assets.{sql,ts}` + migration index.
- `packages/backend/src/sync/resources.ts` — themes row ⇄ doc: `assets`.
- `packages/backend/src/mesh/themeFileCommands.ts` — streamed pack / unpack (temp file +
  staging dir), theme assets incl. Live2D folders, ownership-aware reuse; drop the 64 MB
  whole-file cap.
- `packages/backend/src/mesh/libraryCommands.ts` (new) — control-channel rtype
  `library_command`: `copy_asset` (duplicate a file — a Live2D folder too — as a new
  asset), `create_preset` (a project preset from a payload). Registered in
  `mesh/index.ts`.
- `packages/backend/src/presets/assets.ts` — a file-based materialize (hash streamed,
  file copied) next to the base64 one.
- `packages/frontend/src/mesh/themeAssets.ts` (new) — move / copy actions for assets and
  presets, section grouping (pure, tested), `assetUses`.
- `packages/frontend/src/mesh/themeFiles.ts` — export / import theme assets.
- `packages/frontend/src/components/editor/AssetManager.tsx` — sections + drop targets.
- `packages/frontend/src/components/editor/PresetLibrary.tsx` — draggable cards, theme
  + Project sections as drop targets.
- `packages/frontend/src/components/looks/LookEditorPanel.tsx` / `mesh/lookActions.ts` —
  the keep / delete question on theme delete.
- i18n `en`/`de` (`assets`, `presets`, `looks`), help (`assets`, `presets#themes`,
  `looks`), `vs-` handles + `controls.mjs bless`.
- Tests: backend (migration round trip, theme pack / unpack with assets + Live2D +
  ownership reuse, library commands), frontend (grouping, move / copy, delete choice),
  e2e `cov-theme-assets.spec.ts`.

## Out of scope

- Moving a preset's files along with it (decided against).
- Themes owning things other than files and presets (scenes, logic, …).
- Undo for server-side copies.
- Putting the Kiraya icon set into the Kiraya theme — done afterwards with the feature,
  outside the repo.

## Approach

1. **Model + backend**: migration 063, resources mapping, `Theme.assets`. Library
   command module (copy asset, create preset). Theme files streamed both ways; theme
   assets (and Live2D folders) packed as `files/<id>/…` with `assets` in `theme.json`;
   unpack writes files from a staging dir; ownership-aware reuse. Tests.
2. **Asset manager**: sections, drag onto a section moves (Ctrl copies), Project section,
   empty section for the edited theme. i18n, help, handles.
3. **Preset library**: project and theme preset cards draggable; drop onto a theme or
   Project section moves (Ctrl copies); a theme preset dropped on Project becomes a
   project preset (`create_preset`).
4. **Theme delete**: keep / delete question when the theme owns assets or presets; the
   delete choice lists uses; keep turns theme presets into project presets.
5. **Theme export / import** in the editor: theme assets in, ownership on import.
6. e2e + bless + docs (doc-updater).

## Acceptance / verification

- `pnpm lint`, `pnpm test` pass; controls check up to date.
- A theme with an SVG, a VRM and a Live2D model exports to a `.vstheme`, imports into a
  fresh project, and the three show in that theme's section and work.
- Moving / Ctrl-copying assets and presets between Project and themes behaves as above.
- Deleting a theme asks keep / delete; keep leaves files and presets in Project.
- A theme file over 64 MB exports and imports (streamed).

## Output

Merge into `dev` (feature branches merge directly).

# Plan: Split the hub files

> **Status:** in progress — steps 1, 2 and 4 implemented and merged into `dev`
> (`e7682f95`, `4b4da539`, `4a9b1b74`); step 3 superseded by
> [mesh-0.3-class-models.md](mesh-0.3-class-models.md) (merged at `8e533b39`); step 5
> not started. Step 4 decision (user, 2026-12-29): separate stores, not slices.

> Branch: one per step, `feature/split-<step>` (e.g. `feature/split-mesh-hooks`),
> each from `dev`.
> This plan is a starting point, not an airtight spec; ask before guessing.

## Goal

A handful of files have grown into catch-alls that almost every change touches.
That couples unrelated features, makes the files hard to review, and makes the
e2e area selection (`pnpm --filter @vspark/e2e e2e:affected`, `e2e/areas.json`)
run the whole suite for most changes because those files sit in its `core`
list. Split them along the domain lines the repo already uses, so a change
lands in the file(s) of its domain and `core` shrinks to the mesh plumbing and
the app shell.

## Constraints

- **[decided]** (user, 2026-12-29) Do this after the UX follow-up branches are
  merged, working off `dev`, one step per branch.
- **[decided]** Mechanical moves: no behaviour change in a split step. If a
  step tempts a behaviour change, note it and do it in its own commit or
  branch.
- **[decided]** No new `@vspark/shared` subpath (each needs 5 resolver
  configs): split shared files behind the existing entry points with
  re-exports.
- **[decided]** The mesh stays the only client↔server channel; no shadow
  copies of mesh docs in panels.
- **[observed]** Sizes on 2026-12-29: `frontend/src/store/editorStore.ts`
  1,282 lines, ~142 importers; `backend/src/mesh/index.ts` 1,330 lines;
  `frontend/src/mesh/hooks.ts` 245 lines, 23 exports; `shared/src/signal.ts`
  1,040 lines, ~194 importers; `shared/src/types.ts` 1,303 lines, 101
  exports; `frontend/src/components/editor/PropertiesPanel.tsx` 9,198 lines;
  `Viewport.tsx` 6,778; `SceneGraph.tsx` 3,389.
- **[observed]** Precedents: separate small stores already exist
  (`renameStore`, `dockTabs`, `toastStore`, `listSelection`); per-domain mesh
  write modules exist (`clipWrites`, `logicWrites`, `layerWrites`,
  `behaviorWrites`, …); `components/editor/properties/` already holds split-out
  sections.

## Steps (cheapest first; each its own branch)

1. **`mesh/hooks.ts` → per-domain read hooks.** Move each hook next to its
   domain's write module (or a sibling `*Reads.ts`), keep `hooks.ts` only for
   truly generic helpers or delete it. Update imports.
2. **`shared/src/signal.ts` and `types.ts` → files per domain** behind the same
   entry points (`signal.ts` / `types.ts` become re-export barrels): e.g. VRM
   bones + quaternion basics, graph type system, logic owner rules; scene node,
   compose, clips, looks, actions, behaviours, assets types.
3. **`backend/src/mesh/index.ts` → plumbing + per-domain registrations.** Each
   document type's definition and validator moves to its domain module and
   registers itself (a `registerMeshType`-style call or a list the index
   imports); the index keeps caches, tombstones, rights, blobs, peer setup.
   Decide the registration shape with the user before starting (explicit list
   vs. self-registration on import).
4. **`editorStore.ts` → domain stores** following the existing small-store
   pattern: e.g. selection, project/scene, VRM metadata caches, logic view,
   compose UI, look editing, runtime overrides, clipboard. Decide with the user
   whether to use separate stores or Zustand slices in separate files (slices
   keep `useEditorStore` call sites; separate stores decouple re-renders).
5. **`PropertiesPanel.tsx` → per-kind panels** in `properties/`, one kind (or
   behaviour) per commit, the panel becoming a dispatcher. Then consider
   `Viewport.tsx` (per-kind node renderers, gizmos, effects) and `SceneGraph.tsx`
   (rows, menus, drag) the same way — scope those separately.
6. After each step: move the now-domain files out of `core` in
   `e2e/areas.json` into their areas, and run `e2e:areas-check`.

## Out of scope

- Behaviour changes, new features, styling changes.
- The offscreen-rendering idea for the Viewport (separate decision, see
  ARCHITECTURE.md).

## Acceptance / verification

- Per step: `pnpm lint` 0 errors, `pnpm test` green, a full e2e run green
  (`PW_FRONTEND_PORT=5391 PW_BACKEND_PORT=3191`), `controls.mjs check` up to
  date, `e2e:areas-check` OK.
- `e2e:affected` on a sample domain-only change selects only that area.
- Docs: module docs updated by the doc-updater per step.

## Output

Merge each step into `dev` with the user's approval.

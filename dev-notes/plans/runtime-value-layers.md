# Plan: Live values as layers over document fields

> **Status:** superseded by `mesh-0.4-implementation.md` (branch `feature/mesh-review-2`,
> 2026-12-30). The mesh structure review decided that layers are a mesh feature
> (channels as layers), which reverses this plan's first constraint. Its still-valid
> decisions (per-field opt-out, no per-renderer code, the "Live" marker, D2 aliases plus
> migration) are carried over into that plan's vspark phase V5.
> Branch: `feature/runtime-value-layers` (not created yet)
> This plan is the seed context for the implementing session. It is a starting point,
> not an airtight spec. The open decisions in §Decisions need the user's answer before
> work starts.

## Goal

Any field of a stage object or compose layer can take a temporary ("live") value,
for example from a graph, a clip or a drag. The renderers, the settings panel and the
graph nodes all get this from one mechanism, not from per-field code.

Today, letting a graph set a new property means:
- a registry entry;
- a hand-written merge in every renderer that shows it;
- nothing at all in the settings panel, which keeps showing the saved value.

The user's critique (2026-12-22): with properly reactive properties, temporary values
"should be basically no extra work". That it is work shows the system was routed around.
This plan removes that detour; it does not add more fields to it.

## Background: how it works today

All of this section is **[observed]**.

- **Four separate "current value" sources.** No common mechanism joins them; each
  renderer combines them itself.
  1. The saved document (`scene_node` / `compose_layer` in the mesh, committed channel).
  2. Live drags and gestures: `editorStore.liveNodes`, merged by `useLiveTransform`
     in `mesh/nodes.ts` (transform only).
  3. Clip playback: `editorStore.nodeTransformOverrides` / `composeLayerOverrides`,
     written by `useTrackClipEvaluator`. There is also a `suppressedOverrides` mute set
     for "manual edit while a clip is paused".
  4. Runtime overrides: the mesh collection `runtime_override` on the `runtime` channel.
     Its key is `${targetKind}:${targetId}:${paramPath}`. It is written by
     `runtimeOverrideManager.set` (backend), which is called by `set_scene_node_param`,
     `set_compose_layer_param`, `set_text`, `spawn/manager.ts` and `mesh/index.ts`.
- **Overrides use their own names, not the document's.**
  - A graph writes `position.x`. The saved object stores `components.transform.x`.
  - A graph writes `light.color`. The saved object stores `components.light.color`.
  - `packages/shared/src/paramPaths.ts` lists the 22 accepted names (14 object,
    8 layer) with type, default, `animatable` and `kinds`.
- **Seven hand-merges in the frontend.**
  - `Viewport.tsx`: `useTransformWithOverride` rebuilds a `position.x … scale.z` table;
    `LightNode` reads `live['light.color']`; the text renderer reads `['text.content']`.
  - `ComposeLayerStack.tsx`: `layerStyle`, visibility, text.
  - `compositor.ts`: `compositeScalars` is the one shared fold, but only for numbers,
    and each caller still builds its own layer tables.
- **The renderers re-render efficiently today.** Runtime overrides are read per target
  (`useMeshSelector(…, { subtree: targetId })` in `frontend/src/mesh/runtime.ts`).
  The shared object list (`useSceneNodes`, about 20 readers) deliberately never sees
  per-frame values. Any new design must keep this.
- **No schema exists for component fields.** `components.light`, `.camera`, `.text`,
  `.particle`, `.video` and so on are untyped bags. Each reader casts them ad hoc
  (`node.components?.light as {…}`). About 20 component kinds are read in the code.
- **Override names are stored outside the code**, in:
  - graph node configs (`set_*_param.paramPath`);
  - clip lanes (`TrackClipLane.paramPath`);
  - presets, both built-in and user preset files, including those inside theme files
    that users export and share;
  - action responses (`actionCore`, `responseFields`);
  - `data_channels/manager.ts`;
  - `multiplayer/collabScene.ts`.
- `TransformComponent` in `shared/src/types.ts` (`position: [x,y,z]`, `kind`) does not
  match the stored shape (`{ type: 'transform', x, y, z, rx, ry, rz, sx, sy, sz }`), and
  nothing references it. It is stale; flagged separately.

## Constraints

- **[decided]** (mesh-sync-refactor.md §8 item 5, §8.12)
  - Layers are an app convention on sub-paths, with **one shared, deterministic
    resolver**. They are not mesh channels; do not model `clip` (or any layer) as a
    channel.
  - The mesh package stays free of layer semantics.
- **[decided]** (mesh principle 1) Sync inputs, derive outputs locally. Each layer is
  synced as its source, and the effective value is computed by each reader.
- **[decided]** (memory: mesh is the sole channel) No new REST routes; everything goes
  through the mesh.
- **[decided]** (user, 2026-12-22)
  - Whether a field accepts a live value is a property of the field: a per-field
    opt-out, not a per-field opt-in through code.
  - Adding a field must not need per-renderer code.
- **[decided]** (user, 2026-12-22) The settings panel shows the saved value. It marks
  a field that currently has a live value and shows that value (the "Live" marker),
  refreshed at a low rate.
- **[observed]** The precedence today is: clip > runtime override > base (from
  `compositor.ts` and the old unified-sync-layer plan). Live drags replace the base
  transform. Keep this order unless the user decides otherwise.
- **[observed]** Graphs, clips and presets of released versions (≤ v0.23.0) store the
  old names. Stored data must keep working (see D2).

## Decisions needed before work starts

These are the user's to make. The recommendations below are mine.

**D1. What a live value is keyed by.**
- (a) The document path, e.g. `components.light.color` or `components.transform.x`,
  with the old names as aliases. **Recommended.** It makes "any field" literal, and the
  resolver needs no translation table.
- (b) Keep friendly names and map each one to a document path in the registry. This
  keeps the current names but keeps the translation step that caused the problem.

**D2. Old names in stored data.**
- (a) Read-side aliases, kept for good: `position.x` → `components.transform.x`, and
  so on. Plus a DB migration that rewrites the project's own graphs, clips and presets,
  so new data only uses document paths. **Recommended.** Theme and preset files that
  users have exported can't be migrated, so the aliases have to stay.
- (b) Aliases only, no migration.
- **Decided (user, 2026-12-22): (a)** — aliases kept for good, plus a migration of the
  project's own graphs, clips and presets to document paths.

**D3. Where field types come from.** Types are needed for coercion, graph port types,
the property combo box and the panel marker.
- (a) A field registry in `shared`, one entry per component field: type, default, the
  object kinds it applies to, `live: false` to opt out, `animatable`. It replaces
  `paramPaths.ts`, whose functions remain as thin wrappers. It is also the schema the
  components don't have today. **Recommended.** It is a one-time listing of about
  20 component kinds; after that a field costs one line.
- (b) No schema: any document path is accepted and coerced to the type of the saved
  value. Less up-front work, but fields can't be typed, opted out of or listed in the
  combo box.

**D4. Scope of folding the layers together.**
- (a) Runtime overrides only. Clips and drags keep their store fields, keyed by the
  new paths, and the resolver reads them as layers.
- (b) All three move into one layer model, and the `suppressedOverrides` mute set is
  replaced by a "manual edit" layer that sits above the clip. **Recommended as a later
  phase** (Phase 4), not a precondition.

## Approach

Each phase can ship on its own. After each phase, lint and Vitest pass and the visible
behaviour is unchanged, except where a phase says otherwise.

**Phase 1: field registry (D3a).**
- Add `packages/shared/src/fields.ts` (name open). It covers
  `scene_node` (`components.<kind>.<field>`, plus `hidden` / `opacity` as stored) and
  `compose_layer` (its stored fields), with the entry shape above.
- Add `resolveFieldPath(targetKind, path)`, which accepts a document path or a legacy
  alias and returns the canonical spec.
- Re-express `paramPaths.ts` on top of it. Existing callers keep compiling.
- Tests: every legacy name resolves; every registry path names a field that the
  populate/seed code actually writes.

**Phase 2: one resolver and per-component reads.**
- `frontend/src/mesh/effective.ts`:
  - `useEffectiveComponent(node, kind)` returns the saved component with the live
    layers folded over it, low to high, through one declared precedence list.
  - `useEffectiveLayer(layer)` does the same for a compose layer.
  - Both subscribe per target, as `useRuntimeOverrides` does today. Memoize so an
    unchanged frame gives the same object.
- Generalize `compositor.ts` from numbers only to all scalar types. Precedence is
  declared once.
- Replace the seven hand-merges with these hooks. The renderers then read
  `effective.light.color` exactly as they read `lc.color` today. A newly registered
  field works without renderer changes, as long as the renderer passes that field
  through reactively.
- Fields whose change has side effects (reloading an asset, swapping the light type,
  re-creating a material) default to `live: false`.

**Phase 3: canonical keys and migration (D1, D2).**
- Store runtime overrides under document paths. The backend `runtimeOverrideManager`
  validates through the registry: known path, applicable to the entity's kind, `live`
  not false.
- Store graph, clip and preset paths canonically. Add a migration for stored rows, and
  normalize on read for imported theme and preset files.
- The graph property combo box lists from the registry and shows friendly labels.

**Phase 4: the panel marker, and folding the remaining layers (D4).**
- Add one generic field binding to the settings panel. It shows the saved value plus a
  "Live: …" marker with the value, refreshed at about 4 Hz, and a tooltip. Wire it up
  once per field type (number, colour, toggle, text), not per field.
- Optional: "Reset to saved value" (removes the override). Ask the user first.
- Optional, if D4b: move clips and drags to the shared layer model and remove
  `suppressedOverrides`.

**Phase 5: open up fields.**
- Go through the panel with the user and turn on the fields that make sense: camera
  field of view, light shadows, media volume, layer colours or look, and so on.
- After Phases 1–4, each is a registry line plus a test.

## Files in scope

- `packages/shared/src/paramPaths.ts`, new `packages/shared/src/fields.ts`: the
  registry and aliases.
- `packages/frontend/src/compositor.ts`: the resolver over all scalar types, with the
  declared precedence.
- `packages/frontend/src/mesh/runtime.ts`, new `packages/frontend/src/mesh/effective.ts`:
  per-target effective reads.
- `packages/frontend/src/components/editor/Viewport.tsx`, `ComposeLayerStack.tsx`:
  remove the hand-merges.
- `packages/backend/src/runtime_overrides/manager.ts`, `backend/src/mesh/runtime.ts`:
  canonical keys and validation.
- `packages/backend/src/signal/nodes/set_scene_node_param.ts`,
  `set_compose_layer_param.ts`, `set_text.ts`: canonical paths.
- Track clips (`useTrackClipEvaluator`, `clipWrites`, `TrackClipTimeline`,
  `routes/track-clips.ts`), presets (`presets/serialize|deserialize`, built-ins),
  `actionCore`, `data_channels/manager.ts`, `multiplayer/collabScene.ts`: aliases and
  canonical names.
- `packages/backend/src/db/migrations/`: rewrite stored paths (Phase 3).
- `PropertiesPanel.tsx`, `ComposeLayerProperties.tsx`: the generic field binding
  (Phase 4).
- `dev-notes/modules/paramPaths.md` (likely renamed), `dev-notes/modules/mesh.md`.

## Out of scope

- Skeleton poses (VMC, clip poses). They use the staged quaternion compositor, which
  is a separate design (unified-sync-layer.md §"Staged compositing").
- Blend modes beyond replace (add / multiply) for anything other than what clips
  already do.
- Data channels as a layer.
- Picking which extra fields to open up. That is Phase 5, with the user.

## Acceptance and verification

- `pnpm lint`, plus the shared, backend and frontend Vitest suites. Shared coverage
  stays at or above its gate.
- Stored graphs, clips and presets from v0.23.0 behave the same after the migration,
  including a theme file exported from v0.23.0 and imported afterwards.
- A field newly marked live in the registry works end to end:
  - a graph sets it;
  - the 3D view or compositor shows it;
  - the panel marks it;

  with no renderer or panel code changed. Prove it with a test field.
- Frame-rate overrides (a graph moving a node every frame) don't re-render readers of
  `useSceneNodes()`. Verify with a render-count test.
- e2e: the existing clip, graph and compose specs stay green. Add a cov spec for the
  panel marker.

## Output

Open a PR into `dev` when done, one phase per branch or commit series.

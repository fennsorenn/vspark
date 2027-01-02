# Runtime Overrides

**Status: Implemented (Phase 1 of the signal-graph expansion).**

A backend bus that lets signal-graph nodes mutate scene-node and compose-layer params at runtime, transient by default; with `persist` the value is saved into the entity instead of becoming an override. Designed as a **parallel** surface to the existing track-clip override slots — same shape, separate slice — so the established playback path stays untouched.

## Motivation

Track clips animate fixed paramPaths along a timeline. Stream-overlay flows need *event-driven* mutations (set text content on a spawned billboard, jump opacity, set position once). These don't fit the clip model and shouldn't pollute SQLite for every transient change. The runtime overrides bus is the missing surface for graph-driven, mostly-ephemeral param writes.

## Architecture

**Backend:** `packages/backend/src/runtime_overrides/manager.ts`. The manager validates and coerces; the overrides themselves live in the mesh `runtime_override` collection (`packages/backend/src/mesh/runtime.ts`), one document per overridden path, keyed `${targetKind}:${targetId}:${paramPath}` and parented to the target. It holds no map of its own.

Public surface:

- `set(targetKind, targetId, paramPath, value, opts?: { persist?: boolean })` — validate against the paramPath registry, coerce, and commit the override document. With `persist: true` (and a persist hook installed) the value is saved into the entity *instead*: the hook writes it, any existing override on that path is removed, and no override is committed. If the hook throws, the value is committed as an override as usual and the failure is logged.
- `clear(targetKind, targetId, paramPath?)` — remove one document, or every document for a target.
- The target must be held and decided by this server: `set` asks the replica (`ownsDocument(ref)` in `mesh/runtime.ts`; for a copy the target is its `spawn` document). Otherwise, e.g. for a node of a mounted scene or one that is gone, the write is dropped with a log.
- Removing a target needs no clear: its overrides hang off it and go with it (see mesh.md [Structural writes](mesh.md#structural-writes--a-removal-takes-the-subtree)). An override on a copy hangs off its `spawn` document, and through it off the source's scene.

**Persist hook** (commit `7792ec08`, branch `feature/work-light-and-live-marker`, merged into `dev` at `796328d9`). `index.ts` calls `runtimeOverrideManager.init(persistToDocument)`; before that commit the hook was `init(null)`, so `persist` on Set Object / Set Layer Property did nothing beyond setting an override. `persistToDocument` (`runtime_overrides/persist.ts`) looks up the path's `ParamPathSpec.docPath` (see [paramPaths.md](paramPaths.md)) — e.g. `light.color` → `components.light.color`, `visible` → `hidden` with `invert` — and writes the value into the entity's mesh document (`scene_node` / `compose_layer` collection) with `{ undo: false }`, so it reaches every tab and SQLite like any other edit but does not enter the undo stack (the graph wrote it, not the user). The hook is synchronous and throws when the entity has no saved document (a spawned copy); the manager then keeps the value as an override.

Why the override is dropped rather than also kept (the semantics before `7792ec08` were "additionally writes through"): an override equal to the saved value would only hide later edits of that field. This is the implementer's reasoning recorded with the commit, not a user decision.

**Transport.** One mesh channel, no WS kinds. See [mesh.md](mesh.md) for the channel; the short version:

- The `RUNTIME` channel (`@vspark/shared/models`) is reliable, **sent to late joiners**, and has **no ack**. Sent to late joiners because an override is durable state — a tab that connects later must see the current value, which is what the deleted `runtime_override_snapshot` message used to arrange by hand. No ack because an acked write is a logged one, and a graph firing overrides would otherwise consume the user's undo stack.
- Containment parent is the target (the `scene` document for a scene, though its `targetKind` is `scene_node`), so overrides ride the existing scene-subtree grants to collab peers and object-share subscribers. The `_share_override` envelope and the collab `runtime_control` tap that used to carry them are deleted.
- Mounted content (phase 6 of [plans/mesh-home-tree.md](../plans/mesh-home-tree.md)): an override on a spawned copy of a mounted scene's clip hangs off the spawn, which the mounting server writes into its own home (a writer-tree patch, see [spawn.md](spawn.md#collab)), so the override follows the spawn into the writer's tree and needs no id scheme of its own. An override on a mounted **real** node or layer is still refused: the author's server decides it, so `ownsDocument` is false and `set` drops the write with a log. Allowing it would be a new feature (a writer-tree `runtime_override` plus merged readers; open question Q3 in the plan).
- A clear is a document **remove**, including the whole-target form — which the receiver sees as one remove per path, not a single message with an optional `paramPath`.

**Frontend:** the `runtime_override` collection is read straight from the tab's replica through the hooks in `src/mesh/runtime.ts` (`useRuntimeOverrides`, `runtimeOverridesNow`, `useVisibleOverrides`, `visibleOverrideNow`, `useNumericOverrides`, `numericOverridesNow`). No store mirrors it: the former `editorStore` slices `runtimeNodeOverrides` / `runtimeLayerOverrides` and the `sync/meshStoreFeeder.ts` observer that filled them are gone (step 3 of [plans/mesh-store-surface.md](../plans/mesh-store-surface.md)). The ephemeral gesture overrides in `store/overridesStore.ts` (`nodeTransformOverrides`, `composeLayerOverrides`) are a different thing (clip transport, see [track-clips.md](track-clips.md)).

## Read paths

**Scene node** — `Viewport.tsx` `useTransformWithOverride(node)` merges both override sources:

- `position`, `rotation`, `scale` axes and `opacity` — **clip override beats runtime override** when both are present (in-progress clips are not interrupted by a stale runtime write).
- For paths only ever written by the runtime bus (`text.content`), the runtime override is the only source.
- `light.color` / `light.intensity` (lights only) — runtime-only too; `LightNode` uses the override when present, else the saved light component value.

Opacity application uses the new `useApplyOpacity(groupRef, opacity)` hook (per-frame mesh walk; see [scene-graph.md](scene-graph.md) for the per-material cache + transparent-flag restore).

**Compose layer** — `ComposeLayerStack.LayerView` merges `runtimeLayerOverrides[layer.id]` into `layerStyle` alongside `composeLayerOverrides`. Same conflict policy: clip wins for scalar/transform overlap; runtime is the only surface for `text.content`.

### Visibility

A graph's `visible` override (param path `visible`) wins over the saved flag (`hidden` on scene nodes, `visible` on compose layers). Frontend readers in `mesh/runtime.ts`: `useVisibleOverrides(kind)` (all `visible` overrides of `scene_node` or `compose_layer`, by entity id; skips every other override change, so a graph driving a transform does not re-render its readers), `useSceneNodeVisibleOverrides()` (the scene-node case, for the scene tree), and `visibleOverrideNow(kind, id)` (one entity, outside React). Since commit `384830a6` (branch `bugfix/core-audit-bugs`, audit bug #6) the cut-out list (`composeCutout.ts` `cutoutsAbove(list, visibleOverrides)`, fed from `ComposeLayerStack`), compose hit-testing (`composeHitTest.ts`) and particles honour it: a cut-out a graph hides stops cutting, a hidden layer is not pickable, and a particle emitter a graph shows emits (the emitter used to get the saved `hidden` flag as "suppress emission").

### Live marker in the Properties panels

`components/editor/liveMark.tsx` (`LiveMark`, commit `720da12a`, branch `feature/work-light-and-live-marker`, merged into `dev` at `796328d9`). Under every panel field a graph can override, a "Live" line shows the current runtime-override value; the field itself keeps showing (and editing) the saved value, which applies again once the override goes away. Covered fields: scene-node position / rotation / scale / opacity / text / light colour + intensity (`PropertiesPanel.tsx`), compose-layer x / y / size / rotation / visible / opacity / text (`ComposeLayerProperties.tsx`). Scene-node `visible` has no panel field, so no marker. It reads `runtime_override` documents directly from the mesh by key `${kind}:${id}:${paramPath}` (`useMeshSelector`, scoped to the entity's subtree) and redraws at most every 250 ms (≤4 updates/s) so a per-frame-driven value doesn't thrash the panel. It has a `HelpButton` to `logic#live-values`. If live values become layers over document paths (proposal `dev-notes/plans/runtime-value-layers.md`, on branch `feature/runtime-layer-plan`), the marker would read the layer instead. Tests: `packages/frontend/test/liveMarkAndWorkLight.test.tsx`.

## Open behaviours (chosen)

- **Scope.** An override is addressed to its target, not to a scene: the document's containment parent is the entity, and the scene falls out of that entity's own parent chain. The manager resolves no scene id; it only checks that the target is held and decided by this server.
- **Persist-mode failure.** If `persist: true` is requested but the hook throws (no saved document, e.g. a spawned copy; unknown path) or isn't installed, the value is set as an override and a `console.error` is logged. No automatic rollback — persist is best-effort.

## Cross-references

- [paramPaths.md](paramPaths.md) — the override bus uses the shared registry to type each `(targetKind, targetId, paramPath)` slot.
- [track-clips.md](track-clips.md) — track-clip overrides live in `nodeTransformOverrides` / `composeLayerOverrides`. Runtime overrides are a separate, parallel layer. Conflict resolution: track-clip wins for transform/scalar overlap.
- [signal-graph.md](signal-graph.md) — `set_scene_node_param`, `set_compose_layer_param`, and `set_text` are the producers writing into this bus.
- [spawn.md](spawn.md) — set-param calls against a copy target its `spawn` document, which is also their overrides' parent.

## Files

- `packages/backend/src/runtime_overrides/manager.ts` — manager
- `packages/backend/src/index.ts` — `init(persistToDocument)` at boot
- `packages/backend/src/runtime_overrides/persist.ts` — `persistToDocument`, the persist hook (writes `docPath` through the mesh)
- `packages/frontend/src/components/editor/liveMark.tsx` — `LiveMark`, the Properties-panel live-value line
- `packages/backend/test/runtimeOverrides.persist.test.ts` — persist tests
- `packages/backend/src/mesh/runtime.ts` — the `runtime_override` collection and its keying (the channel is declared in `packages/shared/src/models/channels.ts`)
- `packages/frontend/src/mesh/runtime.ts` — the `runtime_override` read hooks
- `packages/frontend/src/mesh/peer.ts` — the tab's peer, which opens every document type
- `packages/frontend/src/components/editor/Viewport.tsx` — `useTransformWithOverride`, `useApplyOpacity`
- `packages/frontend/src/components/editor/ComposeLayerStack.tsx` — `LayerView` merge

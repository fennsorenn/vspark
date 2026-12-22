# Param Path Registry

**Status: Implemented (Phase 1 of the signal-graph expansion).**

**Planned (design-only, 2026-12-22):** replacement by a typed field registry as part of [live values as layers over document fields](../plans/runtime-value-layers.md); open decisions D1–D4 are undecided.

A shared enumeration of which `paramPath`s are valid per target kind, together with the value type of each (`Float | String | Bool`). Lives in `packages/shared/src/paramPaths.ts` and is re-exported via the `./paramPaths` subpath of the `@vspark/shared` package so both backend and frontend agree on what is animatable / overridable and what type a path's value carries.

## Shape

```ts
type ParamPathEntry = {
  type: 'Float' | 'String' | 'Bool'
  defaultValue: number | string | boolean
  animatable: boolean       // false → excluded from track-clip lane creation (e.g. text.content)
  kinds?: readonly string[] // optional: restrict to specific scene-node / compose-layer kinds
}

// Registry keyed by (target_kind, paramPath) → ParamPathEntry
```

A `coerceParamValue(entry, raw)` helper is exported alongside the registry; it normalises an `Any` input into the declared type (used by the `set_*_param` and `set_text` signal nodes until Phase 2 inference replaces the `Any` value port).

`paramPathsFor(targetKind, entityKind?)` lists the paths for a target kind; given an entity kind (e.g. a scene-node kind such as `light`), it keeps only entries without a `kinds` restriction or whose `kinds` include it. Used by the Logic editor's property-path combo box on Set Object Property / Set Layer Property cards (see [signal-graph.md](signal-graph.md#implemented--phase-2-node-re-architecture--edge-time-type-inference)); tested in `packages/shared/test/paramPaths.test.ts`.

## Why a registry

Before this change, valid paramPaths were implicit: the track-clip evaluator hardcoded `position.{x,y,z}`, `rotation.{x,y,z}`, `scale.{x,y,z}` for scene nodes and `x`, `y`, `rotation` for compose layers. Phase 1 added non-scalar paths (`text.content`, `opacity` for both kinds; `width`, `height` for compose layers) plus a runtime-override bus that mutates them from the graph, so three consumers need to agree on the type of a path:

1. **Track-clip evaluator** (`trackClipEvaluator.ts`) — validates Float paths and rejects animating a String/Bool field.
2. **`set_scene_node_param` / `set_compose_layer_param` / `set_text` signal nodes** — validate the path at fire time and coerce the `value: Any` input into the declared type via `coerceParamValue`.
3. **Runtime overrides bus** — knows whether a value is transform / opacity / text / etc. for routing.

## Entries

**Scene node** (`target_kind: 'scene_node'`):
- `position.x|y|z`, `rotation.x|y|z` (radians), `scale.x|y|z` — `Float`, animatable.
- `opacity` — `Float`, default 1, animatable. Lives on `components.transform.opacity`.
- `visible` — `Bool`, default true, **not animatable**. A runtime-only show/hide override layered over the persisted per-node `hidden` flag (does not rewrite the saved scene). Consumed in `Viewport.tsx` (`renderNodeElement` / `effectiveVisible` fold the override in, override-wins; R3F group nesting cascades it to descendants).
- `text.content` — `String`, default `''`, **not animatable**. Restricted to `kinds: ['text_troika', 'text_canvas']`.
- `light.color` — `String`, default `'#ffffff'`, **not animatable**; `light.intensity` — `Float`, default 1, **not animatable**. Both restricted to `kinds: ['light']`. Runtime-only: the saved light keeps its own values; `Viewport.tsx` `LightNode` applies the runtime overrides over them. Added on `feature/backend-picture-colours` (commit `e96d31b5`, not yet merged) so graphs can colour lights from the default colour set — see [looks.md](looks.md#colour-sets-on-the-backend-wip).

**Compose layer** (`target_kind: 'compose_layer'`):
- `x`, `y`, `rotation` — `Float`, animatable.
- `opacity`, `width`, `height` — `Float`, animatable.
- `visible` — `Bool`, default true, **not animatable**. Runtime show/hide override, override-wins over the persisted `visible` field; consumed in `ComposeLayerStack.tsx` `layerStyle`.
- `text.content` — `String`, default `''`, **not animatable**. Restricted to `kinds: ['text']`.

## Cross-references

- [track-clips.md](track-clips.md) — lane creation excludes entries with `animatable: false`; the evaluator's compose-layer write path now uses a `readComposeParam`/`writeComposeParam` table covering `x/y/rotation/width/height/opacity`.
- [runtime-overrides.md](runtime-overrides.md) — override bus types each `(targetKind, targetId, paramPath)` slot via this registry.
- [signal-graph.md](signal-graph.md) — `set_*_param` and `set_text` nodes consult the registry at fire time for coercion. Phase 2 inference will derive the `value` port's `ResolvedType` from the registry automatically.
- [scene-graph.md](scene-graph.md) — `opacity` and the new `text_troika`/`text_canvas` kinds drive new registry entries.
- [compose.md](compose.md) — `text` layer kind and the new compose paramPaths.

## Out of scope

- Animating non-scalar params (vector, color) — the registry stays scalar-only.
- Persisting registry state — it is code, not data.

## Files

- `packages/shared/src/paramPaths.ts` — registry + `coerceParamValue` + `paramPathsFor`
- `packages/shared/package.json` — exposes the `./paramPaths` subpath export
- Consumers: `packages/frontend/src/components/editor/trackClipEvaluator.ts`, the Logic canvas param-path combo box (`components/editor/signal/`), `packages/backend/src/signal/nodes/{set_scene_node_param,set_compose_layer_param,set_text}.ts`, `packages/backend/src/runtime_overrides/manager.ts`

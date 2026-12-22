# Param Path Registry

**Status: Implemented (Phase 1 of the signal-graph expansion).**

A shared enumeration of which `paramPath`s are valid per target kind, together with the value type of each (`Float | String | Bool`). Lives in `packages/shared/src/paramPaths.ts` and is re-exported via the `./paramPaths` subpath of the `@vspark/shared` package so both backend and frontend agree on what is animatable / overridable and what type a path's value carries.

## Shape

```ts
interface ParamPathSpec {
  path: string              // conceptual dotted path (lanes, set-param calls, override keys)
  type: 'Float' | 'String' | 'Bool'
  defaultValue: number | string | boolean
  animatable: boolean       // false → excluded from track-clip lane creation (e.g. text.content)
  kinds?: readonly string[] // optional: restrict to specific scene-node / compose-layer kinds
  docPath: string           // the saved field this path stands for, as a path into the entity's mesh document
  invert?: true             // the saved field holds the opposite boolean (visible ↔ hidden)
}

// Registry keyed by (target_kind, paramPath) → ParamPathSpec
```

A `coerceParamValue(entry, raw)` helper is exported alongside the registry; it normalises an `Any` input into the declared type (used by the `set_*_param` and `set_text` signal nodes until Phase 2 inference replaces the `Any` value port).

`paramPathsFor(targetKind, entityKind?)` lists the paths for a target kind; given an entity kind (e.g. a scene-node kind such as `light`), it keeps only entries without a `kinds` restriction or whose `kinds` include it. Used by the Logic editor's property-path combo box on Set Object Property / Set Layer Property cards (see [signal-graph.md](signal-graph.md#implemented--phase-2-node-re-architecture--edge-time-type-inference)); tested in `packages/shared/test/paramPaths.test.ts`.

## Why a registry

Before this change, valid paramPaths were implicit: the track-clip evaluator hardcoded `position.{x,y,z}`, `rotation.{x,y,z}`, `scale.{x,y,z}` for scene nodes and `x`, `y`, `rotation` for compose layers. Phase 1 added non-scalar paths (`text.content`, `opacity` for both kinds; `width`, `height` for compose layers) plus a runtime-override bus that mutates them from the graph, so three consumers need to agree on the type of a path:

1. **Track-clip evaluator** (`trackClipEvaluator.ts`) — validates Float paths and rejects animating a String/Bool field.
2. **`set_scene_node_param` / `set_compose_layer_param` / `set_text` signal nodes** — validate the path at fire time and coerce the `value: Any` input into the declared type via `coerceParamValue`.
3. **Runtime overrides bus** — knows whether a value is transform / opacity / text / etc. for routing; its persist hook (`runtime_overrides/persist.ts`) writes a `persist`ed value to the entry's `docPath`.

**`docPath` / `invert`** (`ParamPathSpec`, commit `7792ec08`, branch `feature/work-light-and-live-marker`, merged into `dev` at `796328d9`) name the saved field each path stands for. Scene node: `position.*` → `components.transform.{x,y,z}`, `rotation.*` → `components.transform.{rx,ry,rz}`, `scale.*` → `components.transform.{sx,sy,sz}`, `opacity` → `components.transform.opacity`, `visible` → `hidden` (`invert`), `text.content` → `components.text.content`, `light.color` / `light.intensity` → `components.light.{color,intensity}`. Compose layer: `x`, `y`, `rotation`, `width`, `height`, `visible` map to the same-named top-level field; `opacity` → `config.opacity`, `text.content` → `config.content`. A new entry needs a `docPath`.

## Entries

**Scene node** (`target_kind: 'scene_node'`):
- `position.x|y|z`, `rotation.x|y|z` (radians), `scale.x|y|z` — `Float`, animatable.
- `opacity` — `Float`, default 1, animatable. Lives on `components.transform.opacity`.
- `visible` — `Bool`, default true, **not animatable**. A runtime show/hide override layered over the persisted per-node `hidden` flag (does not rewrite the saved scene, unless set with `persist`, which writes the inverted value into `hidden`). Consumed in `Viewport.tsx` (`renderNodeElement` / `effectiveVisible` fold the override in, override-wins; R3F group nesting cascades it to descendants).
- `text.content` — `String`, default `''`, **not animatable**. Restricted to `kinds: ['text_troika', 'text_canvas']`.
- `light.color` — `String`, default `'#ffffff'`, **not animatable**; `light.intensity` — `Float`, default 1, **not animatable**. Both restricted to `kinds: ['light']`. As overrides they leave the saved light's values alone (`persist` writes into `components.light.*` instead); `Viewport.tsx` `LightNode` applies the runtime overrides over them. Added on `feature/backend-picture-colours` (commit `e96d31b5`, not yet merged) so graphs can colour lights from the default colour set — see [looks.md](looks.md#colour-sets-on-the-backend-wip).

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
- Storing registry state — it is code, not data.

## Files

- `packages/shared/src/paramPaths.ts` — registry + `coerceParamValue` + `paramPathsFor`
- `packages/shared/package.json` — exposes the `./paramPaths` subpath export
- Consumers: `packages/frontend/src/components/editor/trackClipEvaluator.ts`, the Logic canvas param-path combo box (`components/editor/signal/`), `packages/backend/src/signal/nodes/{set_scene_node_param,set_compose_layer_param,set_text}.ts`, `packages/backend/src/runtime_overrides/manager.ts`

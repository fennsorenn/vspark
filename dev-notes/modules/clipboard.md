# Editor Clipboard

**Status: Implemented.**

Single editor-wide clipboard slot driven by Cmd/Ctrl+C / Cmd/Ctrl+V across most concepts in the editor: signal-graph node selections, whole logic, scene-node subtrees, compose-layer subtrees, camera effects, behaviors, and track clips. (The clipboard `kind` discriminant strings — `'graph'`, `'graph-nodes'`, `'node-component'` — are persisted into the OS clipboard and were intentionally NOT renamed.)

Frontend module: `packages/frontend/src/clipboard.ts`.

## Storage

Mirrored in two places:

- **OS clipboard** via `navigator.clipboard` — survives reloads + crosses windows / tabs. Written eagerly on copy, read asynchronously on paste.
- **Zustand `clipboardPayload` slice** — synchronous mirror used by right-click context menus to decide whether to render "Paste …" items without an async permission round-trip on every menu open.

Both surfaces wrap the payload with a `{ vspark: 'vspark.clipboard.v1', payload }` sentinel so foreign OS-clipboard contents are ignored cleanly.

## Payload — discriminated union

`ClipboardPayload` has 7 variants, all distinguishable by `kind`:

| `kind` | Payload shape | Source / sink |
|---|---|---|
| `graph-nodes` | `{ nodes: GraphNodeDescriptor[], edges: GraphEdgeDescriptor[] }` | In-graph (substrate) selection — `SignalGraphCanvas` (`ec9c02e`). |
| `graph` | `{ name, descriptor, sourceOwnerKind: OwnerKind }` | Whole logic copy/paste across scopes — `LogicSection` / Logic UI (`9ac2740`). (`kind` string kept.) |
| `scene-node` | `{ preset: PresetPayloadInput }` | Scene-tree right-click + Cmd/Ctrl+C/V (`d26518a`). Re-uses preset serialise/instantiate machinery; see [presets.md](presets.md). |
| `compose-layer` | `{ preset: PresetPayloadInput }` | Compose-tree right-click + Cmd/Ctrl+C/V (`d26518a`). |
| `camera-effect` | `{ effect: Omit<CameraEffectRecord, 'id' \| 'nodeId'> }` | Camera-effect rows in `SceneGraph` (`d26518a` / `47af189`). |
| `node-component` (`kind` string kept) | `{ component: Omit<BehaviorRecord, 'id' \| 'nodeId'> }` | Behavior rows in `SceneGraph` (`d26518a` / `47af189`). |
| `track-clip` | `{ clip: Omit<TrackClipRecord, ...ids>, sourceOwnerId, sourceOwnerKind }` | Clip rows in `ClipsSection` (`47af189`). Lane `targetId`s are preserved; paste decides whether to retarget to the destination owner — see `ClipsSection.handlePasteClip`. |

The `scene-node` / `compose-layer` preset can have several roots (multi-select step 5;
see [presets.md](presets.md#several-roots-in-one-preset)); the payload shape is
unchanged. Editor Ctrl+C takes its roots from `elementRoots(state)` (selected compose
layers first, else scene nodes; several only when the primary is part of a
multi-selection), and the scene / compose row menus offer "Copy N nodes" / "Copy N
layers" when several are selected.

## Several items

Since multi-select step 9 the clipboard can hold several items. **Decided** (user,
2026-12-19): the clipboard holds several; paste creates them all in one undo step. The
representation is an implementation choice by the implementing agent, not a user
decision:

- `ClipboardContent = ClipboardPayload | { kind: 'many', items: ClipboardPayload[] }`
  — what is wrapped and stored; the store's `clipboardPayload` is a `ClipboardContent`.
  The wrapper tag stayed `vspark.clipboard.v1` (a single item is written as before).
- `clipboardOf(items)` — one item as itself, several as a `many` entry.
- `clipboardItems(content, kind)` — the items of `kind`, whether one, several or none.
  The graph, behavior and effect paste sites read through it.

Writers of several items: *Copy N* in the logic menus (`graph` items), and *Copy N* on
behavior / camera-effect rows (`node-component` / `camera-effect` items). Paste sites:
every graph paste (`LogicSection`, `ComposeTree` ×2, `SceneGraph` ×2) uses
`mesh/logicWrites.commitLogicPaste(owner, items)` (one batch); behaviors / effects use
`pasteBehaviors` / `pasteEffects` in `hooks/useComponentSelection.ts` (one batch;
effects skip kinds the camera already has, and duplicates). Several scene nodes or
compose layers still travel as one multi-root preset (above), not as `many`. The track
clip list has no *Copy N* (step 8). Tests: `packages/frontend/test/clipboardMany.test.ts`,
`logicWrites.test.ts`, `componentPaste.test.ts`.

Inner ids that the paste-side will re-mint (clip id, lane ids, kf ids, lane.clipId) are **deliberately omitted** so the destination can mint them.

## Wrapper tag

`WRAPPER_TAG = 'vspark.clipboard.v1'`. Bump if any of the variant shapes change incompatibly. Foreign clipboard contents (`{ vspark: ... }` missing or wrong tag) are silently ignored on paste.

## Context-menu integration

Cmd/Ctrl+C / Cmd/Ctrl+V are handled at keyboard scope per panel; right-click context menus surface explicit "Copy" / "Paste …" entries that gate on the clipboard holding items of the menu's accepted kinds (`clipboardItems`, see *Several items*). In the scene tree, behaviors and effects are pasted from the "+ Add…" menu (`MergedSections`: "Paste behavior(s)" / "Paste effect(s)") — added in step 9 because the older paste buttons exist only in non-flat sections, which the tree does not use. All consumers use the generic `components/editor/ContextMenu.tsx` (see `13f0021`, `47af189`).

## Cross-references

- [presets.md](presets.md) — `'scene-node'` / `'compose-layer'` variants reuse the preset payload format; cross-project paste works for free.
- [project-graphs.md](project-graphs.md) — `'graph'` variant (an Logic) pastes across owner scopes; the manager rebinds context nodes as needed.
- [track-clips.md](track-clips.md) — `'track-clip'` variant's `sourceOwnerKind` + `sourceOwnerId` drive the lane-retarget decision on paste.

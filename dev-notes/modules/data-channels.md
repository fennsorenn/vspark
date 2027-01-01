# Data Channels + Template Feed Layer

Phase 3. A generic, data-shape-independent path for publishing arbitrary
structured data from the signal graph to the frontend, rendered through a
user-authored template. The motivating use is an internal **chat overlay**, but
only the chat *history store* and its feed node are chat-specific — everything
from the publish step onward is reusable for alert tickers, event logs,
scoreboards, poll results, etc.

## Pipeline

```
OverliveManager (owns a bounded chat ring-buffer; chat-specific)
  → overlive_chat_feed node: `update` event + `messages` list (pull)   [chat-specific]
  → [graph: optional filter / transform / gate nodes]                   [generic, optional]
  → set_data node: publishes a payload to a NAMED data channel          [generic]
  → DataChannelManager → mesh `data_field` documents (`runtime` channel) [generic]
  → tab's mesh replica, read by `useFeedFields` (mesh/runtime.ts)       [generic]
  → `feed` compose layer: renders the payload through a template        [generic]
```

## Chat-specific half

### Chat ring-buffer — `overlive/manager.ts`
`OverliveManager` keeps a bounded ring-buffer of recent `ChatFeedItem`s **per
account** (`chatBuffers: Map<accountId, ChatFeedItem[]>`, capped at
`CHAT_BUFFER_MAX = 200`). On every `chat.message` event (`routeEvent` →
`pushChatAndNotifyFeed`) it appends a `ChatFeedItem` (the `overlive_chat_message`
per-message shape **plus** `id` = platform messageId for stable React keys,
`channel`, and `timestamp`) and evicts the oldest beyond the cap.

Durable history lives **here**, not in graph node state — node state is
per-instance and rebuilt on `reconcile()`, the wrong place for accumulating
history. The feed node is a thin view, mirroring how `overlive_chat_message` is a
thin view over the latest event.

After appending, the manager fires the current buffer snapshot (newest last)
into every matching `overlive_chat_feed` node's `event` input. Account/channel
matching is shared with the plain event nodes via `nodeAcceptsEvent`; an empty
channel filter on the feed node means "all channels for this account", otherwise
the delivered slice is filtered to the matching channel.

### `overlive_chat_feed` node — `signal/nodes/overlive/chat_feed.ts`
- in:  `account` (Account), `channel` (String), `maxLength` (Float),
       `event` (Any — manager delivery)
- out: `update` (Trigger event), `messages` (value — `ChatFeedItem[]`)

`onEvent` trims the delivered snapshot to `maxLength` (input → config →
`DEFAULT_MAX_LENGTH` = 50; the manager `CHAT_BUFFER_MAX` = 500 is the hard
ceiling above it), stores it in node state, and emits `update`. The `messages`
pull returns the stored snapshot. (The manager re-sends the full buffer on the
next message, so a reconcile that wipes node state self-heals.)

## Generic half (the reusable part)

### `DataChannelManager` — `data_channels/manager.ts`
Sibling of `RuntimeOverrideManager`. In-memory, keyed by **`(scope, field)`** —
`scope → Map<field, value>`:
- **scope** — a consumer's id (a compose layer / scene node id), `''` for
  GLOBAL (visible to every consumer), or `project:<projectId>` (visible to that
  project's consumers only — plugin data, `projectDataScope`). A consumer reads
  `global ∪ its-project ∪ its-own-id`, later wins (`useFeedFields` in
  `frontend/src/mesh/runtime.ts`).
- **field** — one published value's label (the former "channel name"), referenced
  by bare name in templates.

Public API: `set(scope, fields)` (**merge** — overwrites the named fields,
leaves others), `seed(scope, fields)` (merge only fields not already present),
`clear(scope, field?)`, `clearAll()`.

**Transport: the mesh `data_field` collection** (`packages/backend/src/mesh/runtime.ts`),
on the `RUNTIME` channel (late joiners get it, never saved) — see [mesh.md](mesh.md) and
[runtime-overrides.md](runtime-overrides.md), which uses the same channel for
the same reason.

**One document per (scope, field)**, keyed `${scope}:${field}`. That is what
makes the merge structural rather than something `set` has to preserve: two
producers publishing different fields of one scope write different documents and
cannot clobber each other, even under LWW. The alternative — one document per
scope with a dotted path per field — would reinstate the clobber and could not
survive a field label containing a dot, and labels are arbitrary user text from
`set_data`'s input ports.

Scopes/fields are **retained** until cleared, and the retention is the mesh's: a
freshly-loaded editor/viewer gets the current values in its subscription
snapshot, so there is no `data_channel_snapshot` message and nothing wired into
`onClientConnected`. A clear is a document remove; the whole-scope form is one
remove per field.

Each document carries `scopeKind` so both peers derive the same containment
parent without a database lookup: a scoped field hangs off its entity (and so
rides existing subtree grants to collab peers and object-share subscribers), a
GLOBAL field (scope `''`) carries `home` (the publishing server's peer id) and
hangs off that server's home document (see
[mesh.md § Homes and the tree](mesh.md#homes-and-the-tree)); this server's tabs read it
through the `tabs:data_field` grant rooted at that home (`mesh/runtime.ts`). The `_share_datachannel` envelope and the collab `runtime_control` tap
are deleted.

**Fields scoped to another home's entity** (phase 6 of
[plans/mesh-home-tree.md](../plans/mesh-home-tree.md); **Decided**, user,
2026-12-23: runtime state a server writes about another home's documents lives
in the writer's own tree). When a mounting server's graphs `set_data` on a
mounted node or layer, `DataChannelManager` writes a writer-tree patch instead
of the plain document (the scheme below is *inferred*, refinable):

- **Id** `~<writer>:<scope>:<field>` (`dataFieldPatchKey` in
  `backend/src/mesh/runtime.ts`), so it never shares an id with the author's
  own `<scope>:<field>` document (before phase 6 the two clobbered each other
  by LWW).
- **Parent** the writer's home: the patch carries `home` (the writer's peer
  id) as well as `scope` and `scopeKind`, and is created under that home
  (`models/parentFields.ts` looks at `home` first). The writer
  decides and keeps it; its tabs read it through the `tabs:data_field` grant
  rooted at its home.
- **Cross-home test** (`_crossHome`): a non-empty scope whose kind is known
  and that `peer.decider.isSelf` says is not ours. Project scopes are never
  cross-home.
- **Precedence** on the writer's side: `useDataFields(scope)` merges a patch
  over the author's document for the same field (`fieldsOfScope` in
  `frontend/src/mesh/runtime.ts`). `seed` skips a field when either the patch
  or the author's document exists. A patch `seed` does write is marked
  `seeded: true` (a placeholder); `fieldsOfScope` ranks it below the author's
  document, so a value the author publishes later still shows. The first
  `set` rewrites the patch without the mark, and from then on it wins.
- **Scope kind cache**: `_scopeKind` caches only hits. A scope not yet in the
  replica (a scene mounted after `set_data` bound) is looked up again on the
  next write, so it is not written under the author's id once it arrives.
- **Clear** removes only this server's patches of a mounted scope; `clearAll`
  removes only documents of this server's home, never cached ones.
- **Cleanup**: when the target entity leaves the writer's replica (the author
  deletes it, or the cache is dropped), the `scene_node` / `compose_layer`
  `onCommitted` remove tap removes this server's patches of that scope and
  forgets its cached scope kind. When the writer restarts, its patches are
  gone everywhere (its complete snapshot).
- **Visibility**: the author, its tabs and other mounters don't hold the
  patch and don't show it (open question Q1 in the plan).


**Scoping model:** the original Phase-3 bus addressed by a single flat channel
name. It was reshaped (still pre-merge) so a `set_data` node exposes multiple
labeled fields and optionally targets one consumer. Producers are
project-scoped logic with no scene context, so the bus can't infer a target —
hence the explicit `scope` (a `SceneEntity` chosen on `set_data`). Unscoped =
global. The consumer side needs no config: a `feed` layer/3D billboard listens on
`global ∪ own-id` by identity, and only mounts when its compose scene is shown.

**Teardown clearing:** when a graph stops or reconciles, the engine calls each
node's `unbind()` (via `SignalGraph.dispose()`, invoked from
`LogicManager.stop()`); `set_data.onUnbind` clears the fields it published
from every scope it touched (tracked in `_published`). Without this, retired
scoped data lingered on the bus and — because a feed layer merges `global ∪ own`
with **own winning** — a layer's stale own-scope value would shadow new global
data, freezing the layer. (Note: data published before a process restart by a
graph that was already stopped pre-dispose is only cleared by a backend restart,
which resets the in-memory `_scopes`.)

**Known limitations:**
- Whole-value republish per field on each `fire` — no diff/debounce. Fine for
  chat rates.
- Two producers writing the same `(scope, field)` share one slot (last write
  wins); one's teardown clears the shared field. `clear`/`clearAll` exist for
  explicit resets.
- Bare-name template access (`with(channels)`) requires field labels to be valid
  JS identifiers; `set_data` `seed`s declared fields as `null` on bind so a
  reference resolves before the first publish (otherwise a `ReferenceError`,
  which the feed layer swallows to empty and retries on the next update).

### `set_data` node — `signal/nodes/set_data.ts`
Publishes a set of user-defined named **fields** to the bus. Dynamic labeled
input ports work exactly like `pack_event` — `config.fields: string[]` + the
shared `inferSetData` in `shared/infer_nodes.ts` (registered in `INFER_BY_KIND`,
which also flags it `dynamic` so the editor renders the same ports). Static ports:
`fire` (Trigger event) and `scope` (`SceneEntity`). On `fire`, each declared
field's value is read via `this.input(name)` and the whole record is published to
the resolved scope (`scope().id`, else config fallback, else `''`/global) via
`dataChannelManager.set`. `onBind` `seed`s the declared fields as `null` into the
config-resolved scope (see bare-name note above).

The `scope` input is a `SceneEntity` — the generic supertype of the entity-ref
types in `shared/src/signal/ports.ts` (`SignalTypeMap`; all three carry a **bare id string** at runtime;
ids are unique across nodes/layers, so the kind isn't needed in the value):

- `SceneNode` — a scene node id (e.g. `scene_entity.nodeId`, the `targetId` of
  `set_scene_node_param` / the `nodeId` of the broadcast nodes).
- `ComposeLayer` — a compose layer id (`set_compose_layer_param.targetId`).
- `SceneEntity` — either; the supertype. `isAssignable` widens `SceneNode` and
  `ComposeLayer` **into** a `SceneEntity` input (asymmetric, like list fan-in;
  see `signal_types.ts`), so any entity output can drive `scope` / `set_text`.

`EntityId` was retired in favour of these three (more precise producers, a
permissive consumer). Unconnected, the node card renders a dropdown
(`SceneEntitySelect` in `SignalNodeCard.tsx`, all three in `STATIC_INPUT_TYPES`)
filtered to the port's type — nodes, layers, or both; the chosen **id string**
lands in `config.scope`, read back via the engine's unconnected→config fallback.
The labeled-field editor (`PackFieldsEditor`) is shown for both `pack_event` and
`set_data`.

### `feed` compose layer — `ComposeLayerStack.tsx` (`FeedLayer`)
New `ComposeLayerKind` `'feed'` (added to `shared/types.ts`, now `shared/src/types/compose.ts`;
`shared/schema.ts`, and the frontend's local `ComposeLayerKind` in
`api/client.ts`; icon + addable entry in `ComposeTree.tsx`; config editor in
`ComposeLayerProperties.tsx`). Config is just `template` (a **JSX-ish (htm)
template**) + `css` — **no channel/scope config**: the layer reads the fields
visible to it (`global ∪ its-own-layer-id`) by identity.

**Template engine = `htm`** (`htm.bind(React.createElement)`). The template is
the body of an htm tagged-template literal; `compileTemplate` wraps it in a
`new Function('html','Emote','channels','Countdown', 'with(channels){ return html`…` }')`
(memoised per source string) and re-renders are cheap. It produces **real React
elements**, so reconciliation keys (`key=${m.id}`) handle per-item enter
animation — no string diffing/morphdom. Every in-scope field is exposed to the
template **by its bare name** via `with(channels)` (a field labeled `chat` →
`${chat.map(...)}`), so the layer stays data-shape-independent and config-free.

Engine choice (Phase 3): we evaluated safe-mdx (MDX→AST, no eval, ~10KB via a
backend-parse split — even patched + measured working) but it **cannot render
JSX produced inside an expression** (`{data.map(m => <div/>)}` throws "visitor
JSXElement is not supported"), so it can't do the per-item loop. react-jsx-parser
does it but is ~90KB and not splittable. htm wins on weight (~0.7KB) + JSX-ish
syntax + the loop; its cost is that templates run via `new Function` (eval).

**Safety:** templates execute as code. Acceptable under vspark's current
local/single-user model — no worse than the `browser` compose layer, which
already runs arbitrary web content. Revisit before any multi-user /
untrusted-preset-import story. The only raw-HTML injection is the per-field
`<Emote html=…>` helper, which DOMPurifies through `TEXT_SANITIZE_OPTS` (the
emote allow-list); all structural markup is real React elements, never an HTML
string. `FeedContent` evaluates the template inside a synchronous `try/catch`
(the htm tag builds its element tree eagerly), so a bare field referenced before
its producer publishes — or a typo — renders as nothing and **retries on the next
update** rather than latching; a `FeedErrorBoundary` (keyed on template source) is
a backstop for any escaped throw. Compile-time syntax errors show a placeholder.

**CSS scoping:** `css` is injected as `<style>@scope ([data-feed-scope="…"]) {
… }</style>` with a per-layer `useId()` scope id, so two feed layers can't
clobber each other's class names (requires the `@scope` at-rule — modern
Chromium / OBS browser source). Dynamic styles go inline in the template
(`style=${{ color: m.color }}`). `css` can reference uploaded image assets by
their served `/uploads/…` url for image borders/backgrounds (e.g.
`.msg { border-image: url(<asset url>) 30 round }` for a per-message border, or a
`background: url(…)` on the box) — the MCP `list_assets` tool hands the agent
those urls, and its `create_compose_layer` description spells this out. See
[mcp-assistant.md](mcp-assistant.md).

### `feed` scene node (3D) — `Viewport.tsx` (`FeedCanvasNode`) + `feedCanvasTexture.ts`

The in-scene (3D) analog of the 2D `feed` compose layer: a `feed` scene
`NodeKind` (added to `shared/types.ts`, now `shared/src/types/scene.ts`, + `sceneNodeKindSchema`) rendered as a
`THREE.CanvasTexture` on a plane, flat-mounted alongside `text_canvas`. Config
lives under `node.components.feed`: `{ template, css, width, height, padding,
fontSize, color, billboard? }`. Like the 2D layer it's a **config-free
consumer** of the bus by identity — it reads `global ∪ its own node id` (so a
`set_data` node targets it by picking the feed node as its `scope`).

Rendering sources content from the template, not a param. The hidden host,
re-capture and canvas are a **shared canvas source** per feed per page
(`createFeedCanvasSource` in `components/editor/feedCanvasTexture.ts`, held through
the registry `lib/canvasSources.ts`); `useFeedCanvasTexture` holds it and makes
the canvas's own texture of it. The host setup, CSS scoping, image wait and
`html-to-image` call are the **shared feed rasteriser `lib/feedRaster.ts`**, which
the assistant's one-shot capture (`lib/captureFeed.ts`) uses too. The node renders
the htm template into an **in-viewport React host hidden behind the app at
`z-index:-1`** (`createRoot`, committed synchronously via `flushSync`; the host
must be in the viewport because `html-to-image` clips by the visible rect),
inlines `url()` CSS assets via `lib/cssInline`, waits for emote `<img>`s, then
rasterises via **`html-to-image`** (`toCanvas`, an SVG `<foreignObject>` = the
browser's own CSS engine) → `drawImage` onto the CanvasTexture canvas. This
replaced `html2canvas`, which couldn't render **border-image** (`text_canvas`
still uses `html2canvas`). Going through real React (not an HTML string) keeps the
`<Emote>`/`with(channels)` semantics identical to the 2D layer; rasterising
(rather than drei `<Html>`) means it composites into WebGL and screen
recordings. `css` is scoped to the host via `@scope
([data-feed-scope="…"])`, same as the 2D layer. Transform/opacity overrides
apply (`useTransformWithOverride`/`useApplyOpacity`), so it's positionable and
animatable like any scene node.

**Re-capture.** The template re-renders into the host whenever its inputs change
(bus data, template, CSS, styling, the host itself after a resize). The texture
is re-captured whenever the host's DOM changes — a `MutationObserver`
(`watchFeedHost`) — because the `Countdown` / `Progress` helpers (250 ms tick)
and `State` holds change the DOM on their own, without new inputs.
`createRecapture` starts captures from the node's `useFrame` (through
`tickCanvasSource`), with at most one running, at least 250 ms between starts,
and after each capture a pause at least as long as that capture took. The
capture work itself runs in async continuations that the frame budget
(`components/frameBudget.tsx`) does not time; the pause keeps it to roughly half
the wall time. A feed with a running timer therefore captures about every
250 ms (slower if captures are slow), once per feed per page.

**One capture per feed per page.** **Decided** (user, 2026-12-22, audit P#6
option (c) plus off-air pause): every canvas on the page that shows a feed
shares one capture of it, and captures pause while the page is off air.
`lib/canvasSources.ts` holds `CanvasSource`s by key, counted: the first
`acquireCanvasSource(key, create)` creates the source, the last release
disposes it (host, React root, rasteriser). The feed's key is
`feed:<node id>:<editor|output>:<scope>:<w>x<h>` — the editor viewport shows
demo data and the editor placeholder, camera views and output pages
(`viewerMode`) don't, so they hold separate sources; a resize moves to a new
one. Each holder (one per R3F canvas, so one per WebGL context) makes its own
`CanvasTexture` of the shared canvas and sets `needsUpdate` when the source
signals a redraw (`subscribe`). Every holder pushes its content
(`setContent`); the latest wins. The host's look (colour, size, padding, custom
properties, `data-*` attributes) is written only where it differs from what is
there, and React leaves the template's DOM alone when nothing differs, so equal
content leaves the DOM unchanged and schedules no capture. `tickCanvasSource` skips ticks while the page's frame
rate is capped (`frameCapped()`, set by the off-air route in
`video/offAir.ts`, see [video-output.md](video-output.md)); a change made meanwhile stays pending and is captured on
the first tick back on air. The user plans to replace the 3D feed with a
compose-scene display (a compose scene on a plane in 3D); the `CanvasSource`
interface (a canvas, `subscribe`, optional `tick`, `dispose`) is written so
such a source can be held the same way — that display is not built.

### Shared template engine — `lib/feedTemplate.tsx`

The htm template machinery is shared by both feed surfaces (2D layer + 3D node):
`html` (htm bound to `createElement`), the `Emote` and `Countdown` helpers, `compileTemplate`
(cached `new Function` compile), `FeedContent` (the try/catch render wrapper),
`FeedErrorBoundary`, and the `FEED_DEFAULT_TEMPLATE`/`FEED_DEFAULT_CSS` chat
defaults. `ComposeLayerStack.FeedLayer`, `Viewport.FeedCanvasNode`,
`ComposeTree`, and `SceneGraph` all import from here.

**`<Countdown>` helper** (added for the stream widgets,
[composites.md](composites.md)). **Decided (user, 2026-11-09):** no per-second
updates from the backend — a timer's graph publishes only when its end time changes
(start, pause, time added), and the page counts down locally. `Countdown` takes
`state` (a `deadline` node's `state` output: `endsAt`, `remaining`, `running`, and the
publisher's `now`) or `to` (epoch seconds), plus `format` (`auto` = `M:SS` under an
hour else `H:MM:SS`; `hh:mm:ss`; `mm:ss`) and `className`. While running it re-renders
every 250 ms from `endsAt`, corrected by the skew between the publisher's `now` and the
viewer's clock; while paused it shows the frozen `remaining`. Usage:
`<${Countdown} state=${timer} />`. `formatCountdown` is exported alongside.

**`<Progress>` helper** (added for plugin now-playing widgets, plugin-system phase 4):
a progress bar that advances on the page from `{ startedAt (epoch ms), durationMs,
isPlaying, progressMs? }` — the same no-per-second-updates rule as `Countdown`.
Renders an outer element (`className`) with one inner element whose width is the
progress (style it as `.bar > *`). `<${Progress} state=${spotifyNowPlaying}
className="bar" />`. `progressFraction` is exported alongside; the helper is in
scope for both the renderer and `validateFeedTemplate`.
`validateFeedTemplate` in `packages/shared/src/feedValidation.ts` mirrors the extra
`Countdown` parameter, so templates using it validate.

**Function-child form for `Progress` / `Countdown` — implemented:** both helpers
take an optional function child (render prop) that receives the current position, so a
look or template can use it in any markup, not only the bar width:

```
<${Progress} state=${spotifyNowPlaying}>${(p) => html`
  <span className="time">-${p.remaining}</span>
`}<//>
```

- `Progress` with a function child draws nothing of its own and calls the function every
  250 ms with `ProgressInfo` = `{ fraction (0–1), elapsedMs, remainingMs, durationMs,
  playing, elapsed, remaining }`. `elapsed` / `remaining` are clock strings via
  `formatCountdown` (elapsed rounds down, remaining rounds up). `progressInfo(state,
  nowMs)` is exported alongside `progressFraction`.
- `Countdown` with a function child calls it with `CountdownInfo` = `{ seconds (≥ 0),
  text (formatted in the helper's `format`), running }`.
- Without a function child both helpers render as described above.
- `validateFeedTemplate` (shared) needed no change — it only parses the template.
- Everything inside the function re-renders 4×/s; the user help recommends keeping only
  the moving part inside it (title, cover etc. outside).
- **Decided (user, 2026-12-21):** the function (render-prop) syntax, over CSS variables +
  nested helper components, because it is more versatile.
- Docs: user help `help/content/{en,de}/looks.md` section `{#time}` ("Time in a
  template"); the plugin SDK README's looks section mentions it (as of vspark 0.23).
  Tests: `packages/frontend/test/feedTemplate.progress.test.tsx`. No built-in look
  presets use the function-child form yet.

#### ImageColors helper

**`<ImageColors>` helper — implemented** on branch `feature/image-colors` (2026-12-21),
merged into `dev` at `d9ec49e7`. Colours from any image (e.g. an album cover) for use in a look.

- **Decided** (user, 2026-12-21): image colours are a general vspark look helper that
  works for any image, not something the Spotify plugin computes in its backend
  ("option 2"). Look-side context: [looks.md](looks.md#image-colours-in-looks).
- Code: `packages/frontend/src/lib/imageColors.ts` (palette + loading) and the
  `ImageColors` component in `feedTemplate.tsx`.

Template usage — `<${ImageColors} src=${url} className=... style=...>children<//>`:

- With ordinary children it renders a `div` carrying `className`, the four CSS variables
  `--img-background`, `--img-accent`, `--img-text`, `--img-accent-text`, and
  `data-dark` (from `dark`).
- With a function child it renders no element of its own and calls the function with the
  colours (`null` until they are known).
- While a new `src` loads, the previous colours stay, so CSS transitions on the variables
  blend from old to new. `src` null / empty → no colours.
- No fallback inside the helper: without colours the variables are simply unset, and the
  look's own CSS fallback applies, e.g. `var(--img-background, var(--card))`.
- Compiled-template parameter: 7th, after `State`. `validateFeedTemplate`
  (`packages/shared/src/feedValidation.ts`) now lists both `State` and `ImageColors` —
  `State` had been missing from that list before; harmless, since names resolve at render
  time.

`imageColors.ts`:

- `loadImageColors(src)` draws the image (`crossOrigin = 'anonymous'`) at 48×48 on a
  canvas and reads the pixels. Any failure — load error, tainted canvas because the host
  sends no CORS headers, no canvas available — returns `null`. Results are cached by URL
  (64 entries). `knownImageColors(src)` is the synchronous cache lookup;
  `imageColorVars(c)` builds the four `--img-*` variables.
- `paletteOf(rgbaPixels)`:
  - pixels with alpha < 128 are skipped; colours are grouped into boxes of 3 bits per
    channel;
  - `background` = average of the most common box;
  - `accent` = the box with the best score saturation × closeness of lightness to 0.55 ×
    sqrt(share), among boxes with ≥ 1 % share, saturation > 0.25 and contrast > 1.4
    against the background; if none qualifies, the background's hue made lighter or
    darker. The accent's lightness is then moved until its contrast with the background
    is ≥ 3;
  - `text` / `accentText` = near white (`#ffffff`) or near black (`#111111`), whichever
    contrasts more with background / accent;
  - `dark` = background luminance < 0.2.
- Tests: `packages/frontend/test/imageColors.test.tsx` (palette, readability contrasts,
  CSS variables in a template, function child).
- Docs: user help `help/content/{en,de}/looks.md` section `{#image-colors}`; the plugin
  SDK README has a bullet (vspark 0.23; guard with `typeof ImageColors === 'function'`
  for older hosts).

### Frontend read path — `mesh/runtime.ts`
There is no Zustand slice for data fields: the tab's mesh peer holds the
`data_field` collection in its replica, and the feed reads it through hooks in
`mesh/runtime.ts`. `useDataFields(scope)` returns one scope's fields as
`{ field: value }` (filtered from the whole collection, so a change of `scope`
is picked up). `useFeedFields(projectId, ownId)` merges three scopes, later
wins: global (`''`), the project's (`project:<projectId>`, see
`projectDataScope`), then the consumer's own id. A removed document simply
drops out of the replica, so a cleared field disappears without a separate
clear message. Consumers: `FeedLayer` (`ComposeLayerStack.tsx`, own id = the
layer id), the 3D feed node (`Viewport.tsx`, own id = the node id) and the
colour-set picture sources (`components/looks/colourSets.tsx`, no own scope).
`ComposeLayerStack` is shared by `Editor` and `ViewerPage`, so streamed output
matches the editor.

## Element state helper

Status: **implemented** on branch `feature/element-visibility` (2026-12-21, commit
9f1f57c5), merged into `dev` at `12af3b80`. Replaces the idle-only helper
(`useElementIdle`) from `feature/look-frames-idle-previews`, which was never
released.

**Decided** (user, 2026-12-21): what counts as idle / as a change comes from the
widget type by default ([composites.md](composites.md#widget-states)), and a look's
template can override it with the `State` helper. The element then applies its
Visibility setting — see
[compose.md](compose.md#element-visibility-and-layer-list) and
[looks.md](looks.md#look-frames-element-visibility-and-looks-library).

As built (`lib/feedTemplate.tsx`):

- `State` helper, passed to compiled templates as the 6th parameter. Props: `idle`
  (boolean) and `changed` (a key; a change is when its JSON value differs). The
  presence of a prop decides whether that `State` reports that part.
- `ElementStateSink` = `{ setIdle(owner, idle | null, fallback?), watchChanges(owner,
  on, fallback?), changed(owner) }`. The widget type reports with `fallback`; the
  look's reports (non-fallback) replace the type's — separately for idle and for
  changes.
- `useElementState(holdSeconds)` → `{ state: 'idle' | 'changed' | 'normal', recent,
  sink }`. The first value seen is never a change; each change restarts the hold.
  Idle wins over a change.
- 3D widgets (`Viewport` / `captureFeed`) provide no sink, so `State` and the type's
  `states` are no-ops there.
- Plugin SDK README (`packages/plugin-sdk/README.md`) documents `State`, with a
  `typeof State === 'function'` guard for older hosts.

## Wiring a chat overlay
1. In a project (or scoped) graph: `overlive_chat_feed` → `set_data`. On
   `set_data`, add a field named `chat`, then wire `feed.update → set_data.fire`
   and `feed.messages → set_data.chat`. Leave `scope` unset for a global overlay,
   or pick this feed layer to make the field private to it.
2. Add a `feed` compose layer (it ships a default chat `template` + `css`). The
   default template loops the bare field:
   `${(chat || []).map((m) => html`<div key=${m.id}>${m.displayName}: <${Emote} html=${m.html} /></div>`)}`.
3. Chat arrives → messages append + render; emotes show via `<Emote>`.

Adding more labeled fields to one `set_data` (e.g. `donors`, `nowPlaying`) makes
them all available to every in-scope template by name, confirming the layer is
data-shape-independent.

## Cross-references
- [overlive.md](overlive.md) — event nodes, account/channel routing the chat
  buffer reuses.
- [runtime-overrides.md](runtime-overrides.md) — the sibling bus this mirrors
  (snapshot-on-connect pattern, `set_text` ↔ `set_data`).
- [compose.md](compose.md) — compose layer model the `feed` layer extends.
- [signal-graph.md](signal-graph.md) — node model, `Any`/wildcard typing.

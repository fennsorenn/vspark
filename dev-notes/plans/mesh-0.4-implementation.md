# Plan: mesh 0.4 and the vspark migration

> **Status:** design-only
> Branches: one per phase (named in each phase), mesh phases in the mesh repo first, then
> vspark phases. This plan is the seed context for the implementing sessions. It is a
> starting point, not an airtight spec: ask the user before guessing, and ask before
> merging a phase.

## Goal

Build the decisions of the mesh structure review
([mesh-structure-review-notes.md](mesh-structure-review-notes.md), summary at its top) as
one breaking mesh release, **0.4**, and move vspark onto it. The aim, decided 2026-10-04:
the mesh is used like a store. Put a document in and every granted peer sees it, bind a
field and it syncs, and everything else is a one-time declaration.

This plan states the final form of each decision. Where a decision changed during the
review, only the result is written here; the review notes keep the history. Links point to
the review-notes section with the reasoning.

## Where things are

- **mesh repo:** `~/projects/mesh`, GitHub `fennsorenn/mesh`, branches `dev` and `main`.
  Start every mesh phase from `origin/dev` in a new worktree under `~/projects/mesh-wt/`.
  `~/projects/mesh` itself stays on its old `dev` checkout: rpg_manager and volleyball
  link to it. Packages: `packages/mesh` (core, `src/peer.ts` about 5300 lines,
  `collection.ts`, `replica.ts`, `containment.ts`, `channels.ts`, `model.ts`, `lazy.ts`,
  `blobs.ts`, `wire.ts`, `sync.ts`, `grants.ts`, `home.ts`, `share.ts`, `paths.ts`,
  `fracIndex.ts`, `siblings.ts`), `mesh-react`, `mesh-svelte`, `mesh-transports`. Tests in
  `packages/<pkg>/test/`. Docs in `dev-notes/` (`modules/mesh.md`, `plans/`).
- **vspark:** worktrees under `~/projects/vspark-wt/`. The user's live checkout
  `~/projects/vspark` is never touched. Models in `packages/shared/src/models/`, the
  backend glue in `packages/backend/src/mesh/`, the frontend glue in
  `packages/frontend/src/mesh/`. Module doc: `dev-notes/modules/mesh.md`.
- **Node:** `export PATH=/home/fennsorenn/.nvm/versions/node/v22.22.2/bin:$PATH`.

## Constraints

- **[decided]** Everything listed under "Decisions" below (user, 2026-12-29/30). Reversing
  any of them needs the user.
- **[decided]** (user, 2026-12-30) The release is **0.4**; 1.0 once vspark and rpg_manager run
  on it without further breaking changes.
- **[decided]** (user) The user publishes to npm (2FA). Sessions never publish, tag a mesh
  release or hand-tag a vspark release; vspark releases come from the PR label.
- **[decided]** (user) The mesh carries all client ↔ server traffic; no new REST routes.
- **[decided]** (user) Commits only on AI-owned feature branches, conventional messages,
  with the session's attribution trailers.
- **[decided]** (user) vspark e2e runs only on isolated ports:
  `PW_FRONTEND_PORT=5391 PW_BACKEND_PORT=3191`; the user's dev servers use 5173 / 3001.
- **[decided]** (user) rpg_manager and volleyball are not migrated here; their 0.3
  migration is not finished. Do not touch their checkouts.
- **[observed]** vspark depends on `@fennsorenn/mesh`, `-react`, `-transports` `^0.3.0`.
- **[observed]** mesh gates: `pnpm typecheck`, `pnpm test`, `pnpm build` at the mesh repo
  root. vspark gates: `pnpm lint`, `pnpm test`, `pnpm autoload:check`, the coverage gates
  (`test:coverage` per package), e2e `pnpm --filter @vspark/e2e e2e` and the multiplayer
  e2e `pnpm --filter @vspark/e2e e2e:mp`, both on the isolated ports.
- **[observed]** Known red before this work: e2e `cov-video-offair-frames` fails on
  v0.24.0 and later (frame rate above its limit); shared branch coverage is 87.4% against a
  90% gate; two backend tests time out under coverage only. Do not count these against a
  phase, and do not lower a gate.

## Decisions

The final state, grouped. Each line links to its reasoning.

### Tree, ids, order

1. **The parent is mesh-managed.** Every document carries `{ rtype, id }` as its parent,
   outside the app's fields. The writer sets it at create and changes it with a move.
   The app reads it through accessors (`parentOf`, `children`, grouped as `peer.tree.*`).
   *Amended by decision 107:* the document object also carries its parent in mesh
   internals, read with `parentOf(doc)` from the root without a peer.
   Models declare the allowed parent types as plain data; parent functions (`static
   parent`, `either`, `scopedTo`, `homeOf`) go. No mirrored app field.
   [Review](mesh-structure-review-notes.md#one-parent-field-inside-the-mesh-2026-12-30)
2. **Default parent:** a create without a parent goes under the writing peer's home; for a
   browser tab that is the tab's own (short-lived) home, so tabs name a parent explicitly
   most of the time (user, 2026-12-30). A model whose allowed parents exclude the home
   refuses such a create with an error.
   [Review](mesh-structure-review-notes.md#default-parent-2026-12-30)
3. **Sibling order is in the mesh:** one fractional order across all children of a
   parent, whatever their type; on by default, off for types with only a lossy layer
   (streams). A move takes a position (`before` / `after` a sibling; append after the
   last child of any type). The key travels on create and move only; equal keys tie by
   id; the mesh rebalances grown keys. Rights: a reorder within one parent needs update on
   the child; a move to another parent needs create at the new parent. Order inside a
   document (keyframes, lanes, keyed maps) stays app data.
   [Review](mesh-structure-review-notes.md#one-parent-field-inside-the-mesh-2026-12-30)
4. **Ids:** the containment index stays keyed by id alone and refuses a document whose id
   another type already uses, with a clear error. A companion document has its own id;
   one that exists once per parent derives it from the parent with a type prefix
   (`pb:<clipId>`); the parent is never read out of the id.
   [Review](mesh-structure-review-notes.md#correction-to-q4)
5. **Removing a document removes its whole subtree on every peer**: every document below
   it, with all its layers, whatever channels its values sit on. There is no separate
   kind of "runtime document": a document whose values only sit on non-persisted layers
   (status, presence, streams) is an ordinary document. Removals are stamped; undo
   restores the persisted layers, and values on non-persisted layers stay gone until their
   writer sets them again. Undo restores from the home: it keeps the last state of
   removed subtrees next to their tombstones for the undo window, the storage adapter
   keeps unloaded parts the same way (soft delete), and undo asks the home to restore
   (user, 2026-12-30). No rights over descendants are needed; a write arriving for a
   removed parent is dropped.
   [Review](mesh-structure-review-notes.md#removal-takes-the-subtree-2026-12-30)

### Models, collections, subscriptions

6. **The model class declares the whole document;** collections are typed by the class
   (no per-call-site generic). Deep shapes may stay `json` fields with a TypeScript type.
   [Review](mesh-structure-review-notes.md#q2--one-shape-declaration)
7. **Every declared model is opened when the peer is created.** An op for an unknown type
   is refused with an error, never dropped silently.
8. **One collection per model class, base classes included.** Inheritance may be
   non-abstract. A document's type is the class it was created as; a base class's
   collection shows its own documents and its subclasses'. One document, one replica
   entry; a write through any collection that contains it happens once. The class
   hierarchy is part of the declarations.
9. **Declarations are hashed by the mesh** (models, hierarchy, allowed parents, channels,
   priorities) and the hash replaces the hand-bumped `MODELS_VERSION` in the version
   check. (Inferred from 1 and 8: plain-data declarations make the hash possible; confirm
   with the user if it turns out to be hard.)
10. **Subscription units are the lazy units.** A read that touches a document subscribes
    its unit; inside a held unit reads are synchronous; standing scopes hold what a peer
    always needs. Types in a subscription are exact. Heuristic unit splitting is later
    work, not in 0.4.
    [Review](mesh-structure-review-notes.md#opening-subscribing-and-collections-per-class-2026-12-30)
11. **App annotations sit next to the mesh's** on the model class, under the app's own
    `context.metadata` key. [Review](mesh-structure-review-notes.md#wire-encoding-field-annotations-mount-stamps-2026-12-30)

### Grants

12. **A tab is a peer its server sends a strong grant to.** No static grant
    declarations, no implicit access for a server's own tabs.
    [Review](mesh-structure-review-notes.md#q3--tab-rights)
13. **Grants are mesh-owned documents on the issuing side** (a `grant` document under the
    issuer's home; `share` stays its mirror on the receiving side). Writing one issues it,
    changing it narrows or widens it, removing it revokes it; the check is the issuing
    rule (grant only what you hold), not create rights. Visibility follows the type filter
    like any document. They are always in memory on the issuer, loaded before it serves.
    Ids are the issuer's choice; several grants per root are allowed. Undo: not on the
    normal undo stack (proposed; confirm during the build).
    [Review](mesh-structure-review-notes.md#grants-as-documents-2026-12-30)
14. **Types in a grant are exact.** No "all" grant; a base class covers only documents
    created as that class; a helper builds a full list at issue time.
15. **Rights per channel:** a grant's rights can be limited to named channels (e.g.
    update on `runtime` only); without a list they cover every layer channel. Rights
    include write-without-read (secrets); verify the mesh handles an update by a peer that
    may not read the document.
    [Review](mesh-structure-review-notes.md#open-points-settled-before-the-implementation-plan-2026-12-30)
16. **Mount time** is mesh bookkeeping, never reconciled against.

### Channels and layers

17. **A channel is a layer of the document**, a patch attached to it, one per channel.
    Layers are a mesh feature. Readers get the effective value, the layer stack of a
    field (precedence order), shortcuts (`effective`, `saved`, `isLive`) and custom
    resolvers; the default resolver is "top value wins".
    [Review](mesh-structure-review-notes.md#layers-are-a-mesh-feature-2026-12-30)
18. **Channel declaration:** a type (a template) plus overrides. Values: precedence
    (declaration order, optional explicit priority, ties by declaration order),
    reliability, persistence, what clears it (e.g. the preview is cleared by a commit),
    lifetime (dropped when the writer's link drops: a per-channel flag), rights (15),
    stamps per (channel, path). Standard types: `committed` (reliable, persisted, base),
    `preview` (lossy, cleared by a commit, dropped with the writer's link), `runtime`
    (reliable, not persisted, kept over commits, dropped with the writer's link), `local`
    (never sent). Channel declarations are part of the hashed declarations.
19. **Local channels** are never sent; local code writes them (pushed values first; a
    pull provider later if needed). Used for values derived from synced inputs (clip
    output) and for local divergence fed from a patch document in the peer's own home.
20. **Previews end** by an explicit cancel (e.g. `col.cancelPreview(id, path?)`), by their
    origin's link dropping (overlays remember their origin; relays pass "origin gone"
    on), and by a generous backstop timeout (the sender re-sends a held preview; window
    length decided during the build).
    [Review](mesh-structure-review-notes.md#ending-previews-2026-12-30)
21. **A pathless preview is flattened** to one overlay per leaf field; a type can declare
    its whole document as the unit (streams).
    [Review](mesh-structure-review-notes.md#smaller-points-from-the-store-test)
22. **Keys are removed** by an exported sentinel (e.g. `REMOVE`) in `set` / `update`, or
    by an explicit method. `undefined` is not a remove and throws. A removed key gets a
    stamped per-path delete marker on the wire and in the replica. Dots in paths are
    escaped through a helper (e.g. `path(...segments)`).
    [Review](mesh-structure-review-notes.md#paths-key-removal-and-layers-2026-12-30)

### Messages, streams, blobs, wire

23. **Messages go to mailboxes.** A message type is declared on a model class (same
    fields). A mailbox is an explicit node in the tree for one message type, with its own
    id and place; apps subscribe to it for callbacks. Sending needs a grant naming the
    message type, rooted at or above the mailbox. Every subscriber gets every message.
    Delivery follows the channel settings: reliable channels keep messages until a
    timeout, which may be unlimited, with a delivery position per subscriber and an
    explicit unsubscribe; lossy channels may drop. The mailbox's home hosts the queue. A
    queue that must survive a restart sits on a persisted channel. Requests reply along
    the same path. [Review](mesh-structure-review-notes.md#messages-go-to-mailboxes-2026-12-30)
24. **Streams are state:** a document whose only values sit on a lossy, unpersisted
    layer (only the latest frame counts).
25. **Blob lifetime follows persisted references:** on the peer holding the document, a
    blob referenced from a persisted channel lives while a reference exists; the storage
    adapter keeps it. Otherwise a TTL, as today. Fetched copies are an LRU cache.
    [Review](mesh-structure-review-notes.md#blob-lifetime-2026-12-30)
26. **Wire shapes are negotiated by the transport:** keys once, then values, with the
    schema as the "convex hull" of fields seen (presence bitmap per frame; a new field
    extends the hull); churn falls back to JSON. Optional precision and mode annotations,
    never a hand-written schema. Key order dropped unless a flag keeps it. Schema ids
    belong to the origin; relays forward frames unchanged and send schemas ahead on each
    hop, reliably, re-sent after a reconnect.
    [Review](mesh-structure-review-notes.md#wire-encoding-field-annotations-mount-stamps-2026-12-30)

### Writes, undo, API

27. **Write outcomes:** a peer-wide observer (e.g. `peer.onOutcome(cb)`) for every write
    that does not end acked or unguarded, with `{ rtype, id, path, op, channel }`; a
    `quiet` option per write; `console.error` when no observer is registered; `ack` stays.
    [Review](mesh-structure-review-notes.md#write-outcomes-peer-wide-2026-12-30)
28. **Batches:** membership stays bound at issue, and the mesh warns about writes after an
    await inside `batch()`. A batch across two homes is split into one set per home, each
    decided whole by its home, one undo step locally (a refusal by one home does not undo
    the other's part).
29. **The undo guard compares per field:** only the paths the undo entry wrote.
30. **Public surface:** `PeerCore` bookkeeping (`indexUpsert`, `indexRemove`,
    `placeByParent`, `noteTouched`, `noteRemoved`, `noteMount`, `notifyLater`,
    `localWrite`, `removedChainOf`) is hidden; tree queries are grouped (`peer.tree.*`,
    `peer.decider`). Three export tiers: the root is the app API, an integration subpath
    (e.g. `@fennsorenn/mesh/integration`) serves transports, stores and adapters, the
    rest is hidden. The name-by-name sorting is decided during the build, with the user.
    [Review](mesh-structure-review-notes.md#public-surface-2026-12-30),
    [Q6](mesh-structure-review-notes.md#q6--the-public-surface-of-meshpeer)

### Persistence

31. **Storage adapters live outside the mesh core.** The core reports on every change what
    an adapter needs, including a cached document's share and its field stamps (missing
    in 0.3). Two adapters: a generic JSON table (rpg_manager's shape) and typed tables with
    a mapping per type (vspark's shape); a base class maps onto one table with the type as
    discriminator. Unloaded subtrees are deleted in storage by the adapter (inferred:
    `lazy-types.md` point 8 gave this to the app; the adapter now does it for apps that
    use one). [Review](mesh-structure-review-notes.md#q1--persistence)
32. **Open, decide with the user during the build:** whether the typed-tables row mapping
    and the "persists here" rule are derived from the model class (documents spanning
    several tables, like a track clip, would need storage hints). The mesh repo's draft
    [store-adapters.md](https://github.com/fennsorenn/mesh/blob/dev/dev-notes/plans/store-adapters.md)
    is input.

### vspark-only

33. **`scene` and `scene_node` become separate mesh types** sharing an app base class;
    `scene` is a lazy boundary. A node cannot become a scene (a new document instead).
34. **Graph activation per peer:** a graph's `enabled` field is its home's state; another
    peer keeps its own record in its own home (off without one); the creating peer turns
    it on at creation, on every creation path (create, duplicate, paste, import, undo of
    a delete). A UI toggle on a non-home peer writes its own record.
    [Review](mesh-structure-review-notes.md#graph-activation-per-peer)
35. **Graph output on mounted content is shared truth:** a graph on B writes A's document
    tree (A decides as its home); local divergence uses a local channel.
    [Review](mesh-structure-review-notes.md#q5--shared-truth-and-state-that-diverges)
36. **Variables:** one committed document plus a runtime layer; `runtime_variable` goes.
37. **Carried over from the runtime-value-layers plan** (branch
    `feature/runtime-layer-plan`, superseded by this plan): whether a field accepts a live
    value is a per-field opt-out, and adding a field needs no per-renderer code (user,
    2026-12-22); the settings panel shows the saved value, marks a field with a live value
    and shows it, refreshed at a low rate (the "Live" marker; user, 2026-12-22); live values
    are keyed by document path, with the old names (`position.x` …) kept as read-side
    aliases for good plus a migration of the project's own graphs, clips and presets (D2,
    user, 2026-12-22). *Open, see V5 below:* the existing registry `shared/src/paramPaths.ts`
    is an opt-in list (type, default, range, animatable, kinds, path aliases). Not decided
    there and open now: the field registry's form (now
    likely app annotations on the model class, decision 11) and whether drags and clips
    fold into the same layer model at once.

### Settled after M1 (2026-12-30)

38. **Forwards are dumb; trust does not depend on the path** (user, 2026-12-30). A peer
    that passes a message on does not vouch for it, and a home judges a write the same
    whichever way it arrived. Consequence: the claimed origin of a write is proven by the
    write itself, through **signed writes**. Each peer (tabs included) has a key pair; a
    grant document names the grantee's public key; the home checks the signature against
    the claimed origin's grant; the signature covers the write's stamp (replays fall to
    the existing duplicate checks). Every key and signature names its algorithm: Ed25519
    now, a post-quantum or hybrid scheme addable later without a protocol change
    (inferred recommendation, agreed by the user). Built in M4 (keys in grants, checks)
    and M8 (wire); **required before the 0.4 release**. Until then dev keeps only the
    path-independent check from M1 (a write claiming to come from the receiving peer or
    its own tabs is refused); other claimed origins are trusted.
    [Review](mesh-structure-review-notes.md#settled-after-m1-2026-12-30)
39. **Placement by intent:** a writer sends where a document goes (`start`, `end`,
    `before X`, `after Y`), not only an order key; the home picks the key from its full
    sibling list and the writer's optimistic key is corrected as usual. A writer that sees
    only some siblings (grants per type, decision 2's one order across types) still lands
    where it meant. The home needs neighbour lookups, not the whole list: first / last key
    under a parent and the key next to a given key. In memory until M9; from M9 a storage
    adapter method (typed tables: an index on (parent, order)), so very long lists never
    load whole.
40. **A create below a parent the home has never seen is refused**, as a move there
    already is; a parent created earlier in the same batch counts as known.
41. **Small M1 follow-ups:** undoing a removal without the right to create reports a
    rejected outcome (decision 27) instead of returning `true`; a document that is not an
    object is refused.


### Settled during M2 (2026-12-31)

42. **Types are declared only as `@model` classes.** Record declarations and opening an
    undeclared type go; an undeclared type throws. rpg_manager and volleyball turn their
    records into classes when they move to 0.4.
43. **Peer-local checks are a subclass in `models`.** A subclass without its own `@model`
    is a local refinement of its parent's type (same type name and collection, not in the
    declaration hash, adds only `validate`); a subclass with its own `@model('name')` is a
    new type (decision 8). vspark's backend checks become such subclasses in V1.
44. **The declaration hash covers the declared fields** (name and kind) besides types,
    bases, parents, channels, order, lazy and clock fields; an optional app version stays
    for changes the hash can't see. Strict equality is fine for now (user); treating
    added fields as compatible is a later option, best looked at with M8's wire shapes.
45. **Every base class with a collection is a named `@model`**, optionally
    `{ abstract: true }` (no documents of its own; creating one is refused).


### Settled during M3 (2026-12-31)

46. **Layer order is per model:** a model's channel list is its stack, bottom to top; a
    channel's priority overrides, equal priorities go by the list. Channels shared across
    models are constants the models list (user: layers exist per model, so their order
    does too). A type that extends another takes over its parent's channel list and may
    add channels but not reorder the inherited ones (inferred, agreed by the user).
47. **Rights per channel are a list per right:** `{ read: true, update: ['runtime'] }`;
    each right is `true` (all channels) or a list; create and delete stay whole-document.
    Write-only is `update` without `read`.
48. **Every document has a base channel:** the channel it was created on, which decides
    its persistence and lifetime (user: plenty of documents are never persisted, e.g. a
    variable a graph creates, a whole-document preview of something being dragged in,
    documents created by graph or clip output). Saving it later promotes the base to
    `committed` (same id, layers above stay); a dropped preview becomes the saved
    document or is discarded. Place, removal and rights do not depend on the base
    channel. Changes on non-persisted channels are not undoable. A layer write for a
    document that does not exist is refused.
49. **A document whose base channel has the lifetime flag goes with its creator's link**,
    with its subtree; the creator keeps it and re-sends it after reconnecting. A channel
    without the flag keeps its documents. A document on a persisted base cannot be placed
    below one whose base goes with its creator's link.


### Settled by the supervising session (delegated by the user, 2026-12-31)

On 2026-12-31 the user handed the rest of the 0.4 process to the supervising session
("lead it through the rest of the process autonomously"). The decisions below are that
session's, made under that delegation, not the user's own; the user may reverse any of
them.

50. **Undoing a save returns the document to unsaved** (its previous base channel) while
    its creator is still connected; only otherwise does it remove it. (M3 follow-up; M3
    built "undo of a save removes the document".)
51. **Lossy channels are validated unless the channel opts out** (a channel flag), so
    previews are checked and streams can skip it. (M3 follow-up; M3 built "lossy
    channels skip validation".)
52. **The Svelte binding registers a field's cleanup itself** when created inside a
    component, as React does. (M3 follow-up; M3 required a manual `field.cancel()`.)
53. **Convergence gets its own phase, M11, before release prep:** repair on reconnect
    (the two sides of a link compare document versions per share and resend what
    differs), so a missed or stale value is fixed when a link comes back, not at the
    next full sync. Reason: each phase's random tests fix some divergences and find new
    ones (M3: 3–10% of layered runs with link drops diverge); one-off fixes do not
    converge. M11 also takes the known gaps below (seed 94016, unacked writes crossing a
    removal or refusal, both links down) and the hidden-parent snapshot-only case.
54. **Signing covers both directions** (follows from decision 38's path independence):
    each write carries its writer's signature through to every subscriber, who checks it
    against the writer's grant; messages the home originates (acks, refusals, restated
    state, snapshots) are signed by the home, a snapshot as a whole. Whether lossy layers
    are signed is measured in M8.
55. **Windowed reading of very long sibling lists is out of scope for 0.4** (no vspark
    or rpg_manager need); a documented limit.

56. **Undoing a save of a document that began as a preview removes it** (decision 50
    applies to channels a commit does not clear). Built as a small commit on M4's branch.
57. **Ed25519 through `@noble/curves`**, a new runtime dependency of the mesh (synchronous;
    WebCrypto is async and missing on plain-HTTP LAN pages, which vspark uses). A host can
    pass its own sign / verify, e.g. `node:crypto` (about 10x faster), as it can for the
    blob hasher. Measured by the M3/M4 session in Node, 400-byte message: noble 0.29 ms
    sign / 1.2 ms verify; node:crypto 0.03 / 0.09 ms.
58. **Tab keys come from key statements signed by their server:** a tab makes a key pair
    at start and gives the public key to its server; the server signs "tab T has key K"
    (tab id, key, issue time, expiry renewed while connected) and sends it with its
    grants. A peer accepts it only if T is one of that server's own tabs and the
    signature checks against the key in the server's grant. Anyone may forward a
    statement; writes signed before it expires stay valid. One grant to a server still
    covers its tabs.
59. **Signing is split M4 / M8:** M4 builds keys, key statements, writer signatures on
    every acked write (as the writer sent it) and the home refusing a missing or wrong
    signature; M8 carries writer signatures to subscribers, signs the home's acks,
    corrections, state and snapshots, sets the encoding and measures lossy layers.

60. **Grant issuing (M4, accepted):** a server's own tabs may issue grants for it, only
    for rights they hold; changing or revoking a grant needs the normal right on the
    grant type; other servers never write grants there (no re-sharing). Grant changes are
    not undoable. Grant ids are mesh-unique. Grants the mesh derives (a tab's grant on its
    own home, a server's narrowing grants) are not documents. Moves and removals of
    unsaved documents are signed too.
61. **A grant without a key is pinned once (trust on first direct link):** the grantee's
    key is written into the grant document at its first direct link, never from a relayed
    message; afterwards a different key is refused. (M4 built "accept the key shown on the
    link" each time, which leaves identity to the transport.) Built at the start of M5.

62. **What subscribes a unit on a read (M5):** a read of a lazy type (or a type that can
    sit below one) on a peer **without a loader** for that type subscribes its unit; a
    peer with a loader loads from storage. Decided by the loader, not by peer kind (peers
    stay equal). Servers keep getting other servers' documents through mounts.
63. **A plain read holds its unit for a grace time** (configurable, 30 s default,
    restarted by each read); observers, hooks and explicit subscriptions hold it while
    they exist, with the same delay after the last holder.
64. **`children` / `subtree` on a peer without a loader hold only that document's unit;**
    lazy documents below are listed only when a subscription names their type (vspark:
    types `['scene']` rooted at the project).
65. **Explicit hold:** `peer.subscribe({ unit: { rtype, id } })`, beside `{ types, root }`.

66. **M5 as built (accepted):** a get of a present document does not subscribe; a miss,
    listing or observer does; nothing is requested when a type subscription covers it or
    the document is known removed; `isLoading` stays true until answered; creating or
    moving into an unheld unit counts as reading it; `subscribe({ unit })` follows its
    document across units; a server without a loader requests units too; grants to tabs
    and to `'*'` are not pinned. **Ids are not confidential** (contents are): the source
    tells a subscriber the ids above a unit within its grants; apps must not put secrets
    in ids.
67. **Undo after a unit was released re-subscribes the unit, then applies;** `undo()`
    returns once the step is queued and a failure goes to the outcome observer. First
    commit of M6.
68. **M8: the source sends the ids of hidden parents**, so updates and creations below a
    parent the subscriber may not see arrive live (the inherited snapshot-only case, which
    also covers edits).
69. **M9: a storage adapter answers "documents of type T under root R" without loading
    their contents**, so a rooted type subscription on a loading server (vspark: listing
    scenes under a project, V3) does not load whole subtrees.

70. **Mailboxes are a built-in document type** (`mailbox`: id, message type, channel,
    timeout), like `share` and `grant`, made with e.g. `peer.mailboxes.create(Msg, {...})`;
    the message class's `parents` say where its mailboxes may sit.
71. **Delivery is at least once:** a subscriber's position moves past a message after its
    callback finishes; each message has an id to recognise repeats; a throwing callback is
    logged and the message counts as delivered.
72. **A position's lifetime is per subscription, not per peer kind:** a keep time after
    the subscriber's link drops (default 60 s, `Infinity` allowed, then persisted); an
    explicit unsubscribe always ends it.
73. **Persisted queues use a small store interface defined in M6** (load a queue, add a
    message, set a position, drop messages), tested with an in-memory store; M9's adapter
    implements it.

74. **M6 as built (accepted):** messages have their own queue and wire messages (not
    documents); sending needs create on the message type, subscribing needs read, at or
    above the mailbox; the first reply counts, only a current subscriber may reply;
    sending to an unreachable home fails at once with `unreachable` (nothing waits at the
    sender); a mailbox's type and channel are fixed; default timeout 60 s, unlimited on a
    persisted channel; lossy mailboxes deliver only to connected subscribers; mail goes
    through the server, not sibling tab links (later topic: direct-path mail); blobs in a
    message stay fetchable 10 minutes.
75. **M7 starts with two M6 follow-ups:** clock fields in replies are converted to the
    receiver's clock; an unlimited mailbox without subscribers warns past a configurable
    size (never drops).

76. **M7 as built (accepted):** without an observer, refused and reverted writes are
    logged, corrected ones are not; refused mailbox sends are reported, requests are not
    (the caller gets the outcome); the batch-await warning appears once per batch; a write
    whose home is unknown refuses the whole batch; a part confirmed after its undo becomes
    its own undo step; changing a document that is not here is refused with `not-found`.
77. **A tap's write made because of a write that is then refused is taken back**, for a
    peer's own writes as for incoming ones. First commit of M8.
78. **For M11 (from M7):** about 1 in 100 random batch runs diverge (same seeds before
    M7); a refused removal followed by reuse of the id for another type in another home
    leaves acks hanging; an undo that times out keeps its redo step.

79. **Signing scope (M8):** every channel is signed by default, lossy ones included; a
    channel flag `signed: false` skips it, documented as "such values are only as
    trustworthy as the servers they pass through". vspark sets it on its pose and
    blendshape stream channels in V1; previews stay signed. Measured by the M8 session,
    per avatar at 60 Hz pose + 60 Hz blendshapes: checking costs a Node server 0.9% of a
    core, a browser 4%, a slow laptop's browser 17%; a signature adds 64 bytes per frame
    (7% on pose, 28% on blendshapes). Reliable unsaved channels (runtime, status) are
    signed, one signature per message.
80. **Snapshots:** a subscribing server checks the home's signature; its tabs check their
    own server's signature on the snapshot it builds for them (a tab already relies on its
    server for its key and grants). Live writes keep the original writer's signature.

81. **Signature reach narrows decision 54** (supervising session, with the user's explicit
    permission for this answer, 2026-12-31): the home checks every write (signed whatever
    path it took); a peer accepts a home's documents, acks and snapshots only from that
    home, or for a tab from its own server. Signatures are not carried on to subscribers
    and the home does not sign. Reason: for state there are no forwarders (a third server
    is never a relay; a tab's own server is its trust anchor, decision 80); the one gap
    found (a server granting access to a tree it only caches was accepted as a source) is
    closed by the rule. **Precondition, decided:** relays or offline sources of a home's
    documents require home-signed documents first; the signing code keeps an
    algorithm-named signature slot on documents so that needs no protocol break.

82. **float32 is a field annotation that rounds only on unsaved channels** (streams,
    previews, runtime), at write time so the signature covers what is sent; saved values
    stay exact. Prototype sizes per frame (243 B header included), full / float32: pose
    with 55 bones 2040 / 1160 B (JSON 7028), blendshapes 682 / 474 B (JSON 2248).
83. **A server passing frames on decodes once for its own copy and forwards the received
    value bytes unchanged** (only the readable header may be rewritten). Servers on the
    path hold the document, so they consume every frame; decision 26's "relays don't
    unpack" holds as "no re-encoding".
84. **The encoder and schema cache live in the mesh core;** a transport gets one optional
    method to send a frame of bytes (reliable or lossy); a transport without it keeps
    JSON.
85. **The handshake stays strict in 0.4** (decision 44); tolerating added fields can come
    in a later release.

86. **M8 as built (accepted):** wire shapes are kept per document, not per type (a shape
    holds keys and constant values, so a per-type shape could leak one document's parts to
    a reader of another); binary starts at the third frame with the same keys, with
    longer waits after each new shape, and values under 3 columns, batches, mail and
    snapshots stay JSON; only the writer encodes; the home downloads blobs it must keep up
    to `maxBlobBytes`; blob stores get an optional `refer(doc, hashes)` that the M9
    adapter stores. Measured: pose frame 5395 B JSON / 2042 B binary / 1161 B float32;
    52 blendshapes 2231 / 677 / 469 B; a server passes a pose frame on in about 14 µs
    (39 µs as JSON).
87. **Blobs referenced by a removed subtree kept for undo stay while it is kept**; the 10
    minute grace starts when nothing refers to a blob. (M8 built a flat 10 minutes; the
    user decided undo restores from the home.) First commit of M9.
88. **A document whose home is unknown is not changed on a non-home source's word**; the
    peer keeps its copy and resolves the home first. (M8 believed the source; this
    tightens decision 81.) Early in M9.

89. **Decision 32 settled: the typed-tables mapping is derived from the model class's
    fields** (camelCase → snake_case, booleans 0/1, objects as JSON); a type may rename
    columns or supply its own load / save / delete (vspark's track clips). These settings
    live on the server side (adapter or backend subclass), not on the shared class.
90. **What is stored follows the mesh's facts, no per-type rule:** saved documents of this
    server's home go to their type's table, mounted ones to the cache table, anything else
    is not stored. An app that wants a document refused does it in its check.
91. **One package, `@fennsorenn/mesh-storage`,** with subpaths `/json` and `/typed` over a
    shared part, built like `mesh-transports`.
92. **Adapters talk to the database through a small SQL interface** the app passes (run,
    query, transaction; sync or async; dialect SQLite or Postgres); the adapter writes the
    SQL and ships table definitions as SQL for the app's migrations. No Drizzle
    dependency.

93. **M9 merged.** For M11 (from M9): a write from another home already on its way when
    the last mount of its share is removed leaves that document in memory until a restart.

94. **Repair runs on reconnect, after a server caught up with the home, and on a live link
    once it has been quiet after changes** (about 2 s, configurable). Reason: all known
    scripted divergences happen on links that never drop, and one comparison heals them
    all. Every comparison that finds a difference is counted and reported at debug level
    and exposed to tests, so divergences repair hides stay visible.
95. **Unsaved values are re-sent by their writer** during the comparison when newer by
    stamp; the home checks grants as usual; a refused one is dropped at the writer.
96. **The comparison is one hash per subscription, then a list of ids with short hashes,
    then the differing documents.** Per-document hashes are kept up to date on write and
    combined per subscription order-independently; partial grants filter them.

97. **M10 splits `peer.ts` into modules** before the surface work, without changing
    behaviour (same tests, same public API), e.g. tree / placement, writes and outcomes,
    repair, grants and signing, units, mailboxes, link handling. Reason: `peer.ts` grew
    from about 5,300 lines before 0.4 to about 11,900 after M11 (the whole core is about
    22,800); hiding `PeerCore` bookkeeping (decision 30) is easier once the parts are
    separate.

98. **M11 merged.** Two-server random runs with dropped links: about 8% diverged before,
    0 of 2,096 new seeds after (half with layers); about 3,000 other random runs clean;
    every gap listed for M11 is a passing named test. Repair retries with growing waits
    (up to 5 min), a difference counts as stuck from the 7th try, every repair is listed in
    `peer.comparisons`. Limits: units and incomplete servers still send a full snapshot on
    reconnect; direct tab links are not compared; a tab offline while its server drops a
    cached part for good can keep its copy (from reading, test added in M10). The protocol
    stays 7 (no 0.4 dev build is deployed).

99. **How `peer.ts` is split (decision 97):** about 12-15 internal part classes, one file
    each, owning their methods and fields and reaching each other through one internal
    object; `MeshPeer` becomes a small front with only the public API, which also hides
    the `PeerCore` bookkeeping (decision 30). Measured first: about 440 methods and 110
    fields in 30 sections, 959 calls across sections against 444 within, so narrow
    interfaces would be a redesign. Moved a few parts per commit, gates and short random
    runs green after each, test checks unchanged.

100. **`peer.ts` is split into 29 parts** (9 commits, gates and random tests green after
     each, public API identical, same speed); `peer.ts` itself is about 500 lines.
101. **Surface names (decision 30):** `peer.decider.of / isSelf / reachable` replace
     `homeOf`, `deciderFor`, `reachable` and `isOwnHome` (vspark renames 4 calls);
     `connected(peer)` stays flat. vspark's old sync helpers (`evaluateAccess`,
     `granteeCandidates`, `subscriptionMatches`, `ContainmentIndex`, `parseKey`,
     `makeOffsetTracker`) are hidden; `compareHLC` goes to the integration entry. Root:
     `path`, `getPath`, `setPath`, `REMOVE`; hidden: `deepEqual`, `flattenToLeaves`;
     integration: `createLoopbackPair` (app tests change one import).

102. **M10 done:** 26 parts around a shared core (`incoming.ts` about 1,500 lines is the
     largest); three export tiers; `Collection.replica` stays public read-only (used by
     mesh-react, mesh-svelte, mesh-storage); README covers storage with a tested
     example; version 0.4.0; 1,460 mesh tests. The limit "a tab offline while its server
     drops a cached part keeps its copy" is confirmed by an expected-to-fail test.

103. **All mesh phases merged into mesh dev (a3c9f99), not released.** Notes for the V
     phases and the other apps, from the M10 report: every peer upgrades together
     (protocol 7 does not talk to 0.3); there is no converter for stored data (each stored
     document needs its place on load, or it lands under the loading peer's home: V8 and
     the rpg_manager migration must handle this); with an asynchronous database a crash
     loses acked writes still waiting to be stored (rpg_manager); key creation needs
     Node 20 or later (`engines` added before release). Moving real 0.3 data to 0.4 is
     untested.

104. **V1 is split in two gated parts** (user, 2027-01-02). V1a switches vspark to 0.4
     while documents keep `parentId` and similar as a temporary copy, written in the same
     batch as a move; the server refuses a write where copy and tree disagree. V1b removes
     the copies type by type and reads the parent through the accessors. All gates incl.
     e2e after each part. This bends decision 1 (no mirrored field) only until V1b.
     Reason: after the version bump 128 files failed the type check and about 850 field
     reads need checking one by one.
105. **Also for V1** (user, 2027-01-02, on the session's recommendations):
     - The mailbox half of V6 moves into V1 (0.4 removed `control`, `request`, `reply`,
       which vspark's commands use); V6 keeps only the write-outcome observer.
     - Sound cues go to one mailbox per project and per shared scene; `sound_cue` leaves the
       scene's type list, and the collab link's sound switch issues or revokes its own grant
       for it, so peers with sounds off never receive cues.
     - vspark stores a separate mesh signing key next to the identity key in
       `server_identity` (one migration), so login-challenge and write signatures stay apart.
     - Temporary, to keep behaviour unchanged: `ordered: false` on all types plus a local
       copy of the order-key helpers until V7; `endsWithWriter: false` on the runtime
       channel until V5.

106. **V1a accepted** (supervising session, delegated, 2027-01-02): 213/214 e2e (the known
     `cov-video-offair-frames`), e2e:mp 8/8, frontend 1,863/1,864 (`nodeLock` times out
     under coverage on 0.3 too); shared branch coverage 87.8% (87.4% before). A sound cue
     older than the link's sound switch is dropped, so peers with sounds off never receive
     it (follows decision 105). The typed collection casts go in V8. Left for the user:
     the backend crashes without a display once a hotkey action exists (older bug), and a
     gap in mesh 0.4.0: recreating an existing document under a home the server has never
     heard of is not refused (vspark blocks it for projects; the mesh needs a fix).

107. **The parent sits on the document object, in mesh internals** (user, 2027-01-02:
     "the parent should be on the object, but in internals"). Every document object the
     mesh hands out carries its parent under a symbol key, read with `parentOf(doc)` from
     the root; JSON never sees it, so it is not stored or sent, and decision 1 (no parent
     data field) holds. Writes ignore the slot or refuse one that disagrees with the tree;
     a parent change stays an explicit move. Code that reads a parent uses `parentOf(node)`
     and needs no peer. This goes into mesh first (0.5.0, with the fix for the gap in
     decision 106), then V1b builds on it. Rejected: views with computed old field names
     at vspark's read entry points, and passing the tree to every helper.

108. **V1b reviewed** (supervising session, delegated, 2027-01-02): no mesh document names
     its parent in a field; code reads `parentOf(doc)`; tests use `asDoc` around
     `withParent`. The home stamps (`home`, `server`, `of`) went too, ahead of V2. SQLite
     columns, REST answers and the old `/ws` messages keep the parent columns until V8
     (`models/rows.ts`). Mounted scene nodes answer `project_id: null` over REST. e2e
     213/214 (the known red), e2e:mp failed once in eight runs on the direct tab-to-tab
     link. Merge into vspark dev once the bundle and coverage are rerun and that failure
     is shown to predate V1b (10 runs on dev against 10 on the branch).

109. **V1 merged into vspark dev** (75855db5, supervising session, delegated, 2027-01-02).
     Bundle passes; backend coverage passes; frontend coverage is red only through
     `nodeLock` (7 s against a 5 s limit under coverage, also on 0.3); shared branches
     87.69% against 90% (dev was already below). The direct tab-to-tab link test passed
     10/10 on old dev and 10/10 on the branch but failed once in 18 branch runs, trace
     lost: open, and every later e2e:mp run keeps a failing test's trace.

110. **Develop the rest against a linked mesh, release once at the end** (user, 2027-01-02:
     "I wanna avoid a republish for every step for minor changes"). Mesh fixes go to
     `feature/mesh-next` (worktree `~/projects/mesh-wt/next`, from mesh dev with the
     mesh-react missed-change fix and the 0.5.1 bump). vspark phases V2–V8 branch from and
     merge into the integration branch `feature/mesh-vspark`, which points the mesh packages
     at that worktree through `pnpm.overrides` with `link:` (one React copy via
     `resolve.dedupe`). vspark dev stays on mesh 0.5.0 until the end; then the user
     publishes mesh once, the override goes, and the integration branch merges into dev
     after the full gates. Reason for a separate branch: a `link:` path works only on this
     machine and from one folder depth, so it cannot be on dev (CI, release workflow, the
     user's checkout).

**Open:**

- Signing in both directions: settled, decision 54.
- Found in M2, already on dev before it (seed 94016): a tab adds a document without an
  ack under a node being removed while the link between two servers drops; one server
  keeps the document under a node that no longer exists. Fix before the 0.4 release.
- Grants and subscriptions that name an undeclared type pass silently (M2 left it):
  refuse them in M4 / M5.
- For V1 (noted by the M2 session): a base class's `onCommitted` also reports the
  documents of the types that extend it (`change.rtype` tells them apart), so a store
  listening to every collection must not save them twice.
- Whether lossy layers and streams are signed: measure verification cost at vspark's
  pose rate first (M8).
- Windowed reading: settled, decision 55.
- Found by the M1 session, already in dev before 0.4: a document created below a parent
  the subscriber may not see arrives only with the next snapshot, not live (live when
  that parent is the grant's root). Look at it in M5 (subscriptions by unit).
- Known after the M1 follow-up (documented in the mesh repo, not fixed): a write without
  an ack that crosses the removal of its parent or the refusal of its batch can leave
  some peers without the document until their next full sync; and the case where a tab's
  link and its server's link are both down.

## Phases

Each phase is its own branch, verified by its gates and merged into `dev` of its repo
after the user agrees. A phase lists the decisions it builds. Write tests for every
decision the phase touches; a decision without a test is not done.

The mesh phases change the API a step at a time on mesh `dev`; vspark keeps using 0.3.0
until the release. Order matters where noted; otherwise phases may be reordered with the
user.

### M1 — tree: parent, order, ids, subtree removal

- Branch `feature/mesh-0.4-tree`. Decisions 1–5, 29.
- `model.ts` (allowed-parent declaration replaces the `parent` decorator and parent
  functions), `containment.ts` (parent from the document's mesh field; id clash is an
  error), `replica.ts` and `wire.ts` (parent and order key on create and move; per-field
  undo guard), `peer.ts` (`removeTree` takes every channel's descendants; move with
  position; default parent; `peer.tree.*` accessors), `fracIndex.ts` (internal; rebalance).
- Tests: new `test/tree.test.ts` (parent set at create, move with position, default
  parent, refusal of a disallowed parent, id clash error, subtree removal with runtime
  descendants, write for a removed parent dropped, rebalance); update `undo.test.ts`
  (per-field guard), `model.test.ts`, `models.test.ts`.

- Follow-up on the same branch after the merge, before M2: decisions 39–41 and the
  origin check of decision 38.

### M2 — models, collections, declaration hash

- Branch `feature/mesh-0.4-models`. Decisions 6–9, 11. Needs M1.
- `model.ts` (whole-document declaration, inheritance, hierarchy in the metadata),
  `collection.ts` (collections typed by the class; base-class collections as views),
  `peer.ts` (open every declared model at creation; unknown type is an error; declaration
  hash in the version handshake), `wire.ts` (`VersionMsg` carries the hash).
- Tests: `models.test.ts`, `model.test.ts`, `compat.test.ts` (hash mismatch refuses the
  link), new `inheritance.test.ts` (non-abstract base, view collection, write once).

### M3 — channels as layers

- Branch `feature/mesh-0.4-layers`. Decisions 17–22, 15 (the channel part of rights).
  Needs M2.
- `channels.ts` (channel types as templates, priority, persistence, clearing, lifetime,
  local), `replica.ts` (one patch per channel per document, stamps per (channel, path),
  per-path delete markers, overlay origin), `collection.ts` (layer reads: effective,
  stack, custom resolver; `cancelPreview`; `REMOVE` and the explicit remove method;
  `undefined` throws), `paths.ts` (escaping helper), `peer.ts` (drop a writer's layers
  when its link drops; backstop timeout and re-send), `grants.ts` / `sync.ts` (rights per
  channel), `mesh-react` (hooks for the layer stack and `isLive`).
- Tests: `replica.test.ts`, `control.test.ts`, `ephemeralPlacement.test.ts`, new
  `layers.test.ts` (precedence, clearing by commit, lifetime on link drop, local channel
  never sent, custom resolver, key remove beats an older concurrent set, escaped dots,
  rights limited to a channel, write-only right).

### M4 — grants as documents

- Branch `feature/mesh-0.4-grants`. Decisions 12–16, 38 (keys in grants, signature
  checks). Needs M3 (rights per channel).
- `grants.ts`, `sync.ts`, new built-in `grant` model next to `share.ts` / `home.ts`,
  `peer.ts` (issuing by writing a grant document; revoke on remove; always loaded on the
  issuer; exact types; list helper; mount time on mount documents).
- Tests: `grants.test.ts`, `shares.test.ts`, `cacheRule.test.ts`, new
  `grantDocs.test.ts` (issue / narrow / revoke through documents, visibility by type
  filter, several grants per root, base class covers only its own documents, restart
  re-issues from stored documents with the loopback transport).

### M5 — subscriptions by unit

- Branch `feature/mesh-0.4-units`. Decision 10. Needs M2.
- `lazy.ts`, `peer.ts` (read-triggered unit subscriptions, standing scopes, release when
  nothing holds a unit), `mesh-react` and `mesh-svelte` (hooks subscribe their unit).
- Tests: `lazy.test.ts`, `subscribeSignal.test.ts`, new `units.test.ts` (a read subscribes
  its unit once, reads inside are synchronous, release after the last holder).

### M6 — mailboxes

- Branch `feature/mesh-0.4-mailboxes`. Decisions 23, 24. Needs M3 and M4.
- New `mailbox.ts` (declaration, queue at the home, per-subscriber position, unsubscribe,
  timeout), `peer.ts` / `collection.ts` (send, subscribe, request / reply on mailboxes;
  streams as lossy-layer documents), `wire.ts`.
- Tests: new `mailbox.test.ts` (every subscriber gets every message, late subscriber
  within the window, unlimited timeout, lossy drop, send needs the type in a grant,
  request / reply); update `control.test.ts`.

### M7 — writes, batches, outcomes

- Branch `feature/mesh-0.4-writes`. Decisions 27, 28.
- `peer.ts` (outcome observer, default `console.error`, `quiet`; warn on writes after an
  await in `batch`; split a cross-home batch per home), `collection.ts`.
- Tests: `tx.test.ts` (split per home, one undo step), `undo.test.ts`, new
  `outcomes.test.ts`.

### M8 — blobs and wire encoding

- Branch `feature/mesh-0.4-wire`. Decisions 25, 26, 38 (signatures on the wire,
  algorithm named).
- `blobs.ts` (lifetime from persisted references, reported to the adapter), `wire.ts` and
  `mesh-transports` (shape negotiation, hull, presence bitmap, JSON fallback, annotations,
  relays forwarding without decoding).
- Tests: `blobs.test.ts`; new `wireShapes.test.ts` (hull with fields dropping out, churn
  fallback, relay forwards bytes unchanged, schema re-sent after reconnect). Measure
  against the review's numbers (pose frame 5.5 KB as JSON, about 0.9 KB as float32).

### M9 — storage adapters

- Branch `feature/mesh-0.4-storage`. Decisions 31, 32, 39 (neighbour lookup) (decide 32 with the user first).
  Needs M1–M4 (what a change reports depends on them).
- `peer.ts` / `replica.ts` (`AppliedChange` gains the share and field stamps), new
  package (suggested, not decided: `mesh-storage` with the two adapters as subpaths, as
  `mesh-transports` does; confirm with the user). Synchronous write mode inside a set
  (vspark) and asynchronous after the set (rpg_manager).
- Tests: the adapters against an in-memory database; restart keeps field stamps; cached
  documents and their tombstones; grant documents and mount time round-trip.

### M11 — convergence: repair on reconnect

- Branch `feature/mesh-0.4-converge`. Decision 53. Needs M9 (stored stamps) and M4/M8
  (what is compared is signed). Runs before M10.
- On (re)link, both sides compare per-share document versions (a digest first, then the
  differing documents) and resend what differs, layers included; the known divergence
  seeds become named tests; the two-server random test with dropped links must reach
  zero failures over a fixed seed range, with and without layers.

### M10 — public surface and release prep

- Branch `feature/mesh-0.4-surface`. Decision 30. Last mesh phase.
- `packages/mesh/src/index.ts` and a new integration entry point, `package.json`
  `exports`; `MeshPeer` bookkeeping made private. Sort each name with the user.
- Tests: `readme.test.ts` (the README examples compile against the root export only);
  typecheck of `mesh-transports` against the integration subpath.
- Docs: `dev-notes/modules/mesh.md` and the README describe 0.4; spawn doc-updater.
- Release: version 0.4.0 in every package; the user merges `dev` into `main` and
  publishes. Do not publish.

### V1 — vspark on 0.4 (switch)

- *Done (decisions 104–109).* Superseded in the text below: "use the accessors" (107: `parentOf(doc)`),
  "publish 0.4 prereleases" (104 split, then 110: linked mesh).
- Branch `feature/mesh-0.4-switch` from vspark `dev`. Needs the published 0.4.0. Builds
  decisions 1–2, 7, 9, 30 on the vspark side; behaviour unchanged otherwise.
- Bump the three dependencies. Models in `packages/shared/src/models/*.ts` declare allowed
  parents instead of parent rules (`parents.ts` goes); creates pass the parent; reads of
  `parentId`, `nodeId`, `rootSceneNodeId` … that mean the tree parent use the accessors
  (about 150 + 50 + part of 174 sites; check each). `TAB_MODELS` opening and
  `MODELS_VERSION` go. Imports move to the root or integration subpath. The typed-tables
  mapping keeps the existing columns: until V8, the persistence tap writes the mesh parent
  into today's `parent_id` / `node_id` / … columns.
- `node_stream` gets its own id (e.g. `stream:<nodeId>`) with its node as parent here, not
  in V2: 0.4 refuses a document whose id another type uses, so the old shared id would
  break V1 (`backend/src/mesh/streams.ts`).
- If V1 is too large to verify in one step, stop and ask the user whether to publish
  0.4 prereleases and follow them phase by phase instead.
- Gates: all vspark gates, e2e and e2e:mp on the isolated ports.

### V2 — ids and removal

- Branch `feature/mesh-0.4-ids`. Decisions 4, 5, 2.
- `backend/src/mesh/streams.ts` (`node_stream` as a document whose only layer is lossy,
  per decision 24; its own id moved to V1), `shared/src/audioOutput.ts`
  and `models/output.ts` (`vp:` presence parented by the mesh, not read from its id), the
  `home` field stamped on server-written documents goes (default parent), app cleanup of
  documents below removed nodes goes (`clearStatusOf`, `clearAllForTarget`, manager
  cleanups).
- Tests: backend Vitest for streams and presence; e2e:mp for collab streaming.

### V3 — scenes, collections, units

- Branch `feature/mesh-0.4-scenes`. Decisions 8, 10, 33.
- `shared/src/models/scene.ts` (`SceneModel`, `SceneNodeModel` and their base),
  `backend/src/routes/scene-nodes.ts` (refuse a `kind` change across scene / node), the
  typed mapping onto `scene_nodes` with `kind` as discriminator, the tab subscribes its
  server's own documents plus the open project's units instead of every project
  (`frontend/src/mesh/peer.ts`, the read hooks drop their project filters where the unit
  makes them redundant), the ~33 `kind === 'scene'` checks.
- Tests: frontend Vitest for the hooks; e2e opening and switching projects; e2e:mp for
  mounted scenes.

### V4 — grants

- Branch `feature/mesh-0.4-grants`. Decisions 12–16.
- One place issues the tab grants (replacing about 15 call sites and `@stored({ clients })`
  / `grantTabsForBindings`); collab grants (`backend/src/mesh/collab.ts`) and object shares
  (`backend/src/mesh/shares.ts`) become grant documents (re-issue from `collab_scenes` and
  the `grants`-table mirror go, with a DB migration); plugin-name grants stay app-side as a
  rule over grant documents.
- Tests: backend Vitest for collab and shares; e2e:mp for share, mount, revoke.

### V5 — layers and runtime values

- Branch `feature/mesh-0.4-layers`. Decisions 17–22, 35–37. Also removes the V1 temporary
  `endsWithWriter: false` on the runtime channel (decision 105). Split it with the user if it
  grows (runtime values first, clips and the "Live" marker second).
- Runtime overrides (`backend/src/runtime_overrides/manager.ts`,
  `backend/src/mesh/runtime.ts`, `frontend/src/mesh/runtime.ts`) become the `runtime`
  layer of their target document, keyed by document path with aliases and the D2
  migration; variables become one document plus a runtime layer (`shared/src/variables.ts`,
  `backend/src/mesh/variables.ts`, `frontend/src/mesh/variables.ts`; `runtime_variable`
  goes); spawn and data-field patches on mounted content become writes to A's tree; clip
  values become a local channel (`useTrackClipEvaluator`); the hand-merges in
  `Viewport.tsx`, `ComposeLayerStack.tsx`, `compositor.ts` read the mesh's effective
  value; the settings panel shows the "Live" marker. Preview handling uses cancel and the
  layer reads (`liveNodes` / `liveLayers`, `previewSmoother` and the throttle: keep, fold
  or remove after measuring; ask the user). i18n and help pages for the "Live" marker.
- Tests: frontend Vitest for the layer hooks; backend for overrides, variables, aliases
  and the migration; e2e for graph-driven values and clip playback; e2e:mp for B → A
  previews (not verified today) and runtime values on mounted content.

### V6 — messages and outcomes

- *Superseded in part by decision 105:* the command modules already became mailboxes in
  V1a; V6 only registers the one outcome observer in `writeFeedback.ts`.
- Branch `feature/mesh-0.4-messages`. Decisions 23, 27.
- ~~The command modules become mailboxes~~ (done in V1a) The command modules become mailboxes (`backend/src/mesh/obsCommands.ts`,
  `projectArchiveCommands.ts`, `themeFileCommands.ts`, `hotkeyCommands.ts`,
  `libraryCommands.ts`, plugin commands; their frontend counterparts in
  `frontend/src/mesh/`); `writeFeedback.ts` registers one outcome observer (`watch`,
  `reportFailed` and the per-call wiring go).
- Tests: backend Vitest per mailbox; e2e for OBS, archive export / import, theme files.

### V7 — sibling order

- Branch `feature/mesh-0.4-order`. Decision 3. Also removes the V1 temporaries
  (decision 105): `ordered: false` on all types and vspark's local copy of the order-key
  helpers.
- `compose_layer.orderKey`, `look.order`, `behavior.sort_order` move to the mesh order
  (`frontend/src/mesh/layerWrites.ts`, `looks.ts`, `components/editor/composeGroup.ts`,
  behavior reorder), with a DB migration.
- Tests: frontend Vitest for reorders; e2e for layer and behavior reordering.

### V8 — storage adapter and graph activation

- Branch `feature/mesh-0.4-storage`. Decisions 25, 31, 34. Also: stored documents get their
  mesh parent from today's parent columns on load (decision 103, no converter exists), the
  typed collection casts go (106), and `models/rows.ts` stops mirroring parent columns
  into REST, `/ws` and SQLite where the adapter takes over (108). The `link:` override is
  not part of V8; it goes in the final step (110).
- The persistence tap and hydration in `backend/src/mesh/index.ts` give way to the
  typed-tables adapter (field stamps persisted; tombstones; cached documents; grant
  documents; mount time per decision 16); graph activation records per peer, set on every
  creation path, and the UI toggle on non-home peers.
- Tests: backend restart tests keep stamps; e2e:mp for a guest-created graph running
  only on the guest.

## Out of scope

- rpg_manager and volleyball migrations (separate sessions, after this).
- Heuristic splitting of subscription units.
- One overlay per origin for concurrent drags (not taken up).
- mesh-sole-channel W7 legacy paths (`/ws` hub, `_share_*`, `clientMesh`), except where a
  phase replaces one anyway.
- 1.0.

## Acceptance / verification

- Every decision above has a test in the phase that builds it.
- mesh: `pnpm typecheck`, `pnpm test`, `pnpm build` green per phase.
- vspark: `pnpm lint`, `pnpm test`, `pnpm autoload:check`, coverage gates (no lowering),
  e2e and e2e:mp on the isolated ports, per phase; the known reds listed under
  Constraints excepted.
- Docs: each phase updates `dev-notes/modules/mesh.md` of its repo (spawn doc-updater);
  stale statements found on the way are flagged.

## Output

Per phase: commit and push its branch, then ask the user before merging into `dev`.
Never merge into `main`, publish or tag.

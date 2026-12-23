# Mesh structure review — notes and decisions

> **Status:** review of 2026-12-23. Its decisions are built by
> [`mesh-home-tree.md`](./mesh-home-tree.md), phases 0–6, on the stacked
> `feature/mesh-home-*` branches (not merged into `dev`); later decisions made during
> those phases are recorded here too. Seeded by
> [`mesh-structure-review.md`](./mesh-structure-review.md).
> Marks: **Decided** = the user decided it (date given). *Inferred* = this session's
> reading, not a decision. Everything else describes the code as it was at the review,
> before the redesign.

## Why the review

The user (2026-12-23): the mesh was meant as a simple abstraction of shared state between
peers. With one user it was: one store, no permission questions, channels mapping levels of
security, reliability and persistence. A second user with different state brought the
complexity, and tackling its problems one by one lost much of the simplicity.

## What the model has to do

Sources: D = decided earlier (where recorded), I = inferred from a decision about a
mechanism.

Store surface
1. D (user, 2026-10-04): app code puts documents, binds fields, and declares models,
   channels and grants once. Nothing in app code knows peers, paths, roles or transports.
2. D (§8, 2026-06-11): identical API on every peer; no durability in the package
   (hydrate, persist through taps).
3. D (principle 2): a document has one truth; diverging views are local copies or local
   patch documents.
4. D (§8.10/8.12): last-write-wins per path (HLC), no CRDTs.
5. D: undo per peer, for its own edits.

Delivery
6. D (§8.3): channels are delivery semantics (reliable/lossy, stamped, retained, acked).
7. D (principles 7, 8): the mesh is the only client↔server channel; most direct path;
   relays only the endpoints' own servers. Blobs travel the mesh.

Several users
8. D (principle 9): whitelist grants, admission at the source, validate on receive, no
   owner bypass — a server's own tabs get grants too.
9. D (§8.5, step 2): one peer decides each document; three-outcome acks.
10. D (2026-10-04): collab is one way; the author decides.
11. D (2026-12-22, P#1): a collaborator removing a mounted scene removes it from their
    project only; undo brings it back; the author's delete is a real delete.
12. D (2026-12-22, P#2): runtime state lives while its writer runs; stale copies go after
    the writer restarts.
13. D (principle 4): a mount is not a reconnect; old local delete records must not erase
    the author's scene.
14. I (from the `tx` decision, 2026-12-22): a write over several documents is decided as
    one unit, never half applied.

## How it is built now (2026-12-23, `bugfix/audit-r3`)

```
MeshPeer (peer.ts, ~3400 lines)
  replica + containment index · channels · grants + per-path egress projection
  who decides: 4-step rule per op (override → own server → write grantor → self)
  acks / corrections / undo
  added for several users: tx + caps · beforeTx hooks · TxVerdict.evict · EvictMsg
  · resubscribe drop (7 conditions) · mount stamps · tombstone ancestry · presence
  owners · descendantsOnly grants
backend glue: validate reads SQLite (+ ctx.tx) and has side effects (filePath
  localizing, ensurePeerProject, asset follow-ups) · persists() · scene_node beforeTx
  · collab.ts grants/subscriptions/unlink · isOurs / ownProject / isMountedHere /
  authoredHere
frontend glue: subscribes to every rtype server-wide, hooks filter by project, mounted
  scenes via connectionsStore over REST · removeMountedScene: removeTree + a hand-written
  undo step (re-mount over REST, 30 s wait)
```

*Inferred:* the model has no notion of whose a document is, or why a peer holds it. Each
several-user bug answered one of those questions in its own place:

| question | answered today by |
|---|---|
| who decides this document? | 4-step rule per op |
| is this mine or a cached copy? | `persists`, `isOurs`, `ownProject`, `isMountedHere`, `authoredHere` |
| I stop seeing this — then what? | `evict`, resubscribe drop, decision A (planned), revoke cleanup |
| my old delete records beat the author's documents | mount stamps |
| leave vs delete | `beforeTx` intercepting a remove + `descendantsOnly` |
| a check needs a document of the same batch | `ValidateContext.tx` |

## Target model

### Homes are tree roots

- **Decided** (user, 2026-12-23): a home is the root of a document tree. Every document is
  a child of its home or a descendant of it. The home decides and persists its tree.
- **Decided** (user, 2026-12-23): types with no parent today get one — the home root or,
  where the document belongs to a project's content, the project. A collection document
  between the home and its documents is not needed (type-based grants select by type).
- Proposed placement, *inferred* from the declaration comments in
  `packages/shared/src/models.ts`, to be checked per type:

  | parent: project | parent: home root |
  |---|---|
  | `action`, project-owned `logic`, `variable`, `runtime_variable`, `emotion_profile`, `audio_settings`, `video_settings`, `audio_route`, `video_route`, `plugin_account`, `plugin_app` | `project`, `plugin`, `plugin_catalog`, `plugin_status`, `server_status` without `of`, `viewer_presence`, command types (`plugin_command`, `obs_command`, `hotkey_command`, `project_archive`, `theme_file`, `library_command`) |

- *Inferred consequence:* moving a document between homes is copy + delete, not a reparent.

### Everywhere else the replica is a cache

*Inferred* (proposed this session, accepted by the user as a direction):
- A peer holds a document if it is its home or a subscription covers it.
- A snapshot from the home — or from a cache whose subscription to the home is current —
  is complete for its scope: what it lacks is dropped locally, no delete record, except
  this peer's own pending writes. A direct-link tab's snapshot never counts as complete
  (it serves only what it wrote).
- Unsubscribing or losing a grant drops what nothing else covers.
- A cache may be persisted (a mounted scene) and is still a cache.
- **Decided** (user, 2026-12-23, during phase 4): when the author withdraws a scene share,
  or the receiver unlinks it, the receiver's cached copy goes with it, like any cache.
  The detached local scene kept until then is dropped; placed objects behave the same.
  A "create local copy" action stays parked with the offline work (phase 7).
- This absorbs `evict` / `EvictMsg`, the resubscribe drop and decision A. Mount stamps are
  probably unnecessary, since caches keep no lasting delete records — *to verify with a
  test.*
- A tab is a cache of its server; the server is home for its projects. With one user this
  is the original store: one home, N caches. Undo follows the author, not the home.

### Grants

- **Decided** (user, 2026-12-23): a grant is (root node, types, rights). The root may be
  any node, not only the home root. Grants stay explicit whitelists. The editor gets full
  rights on most types; restricted data (e.g. secrets) is a type it is not granted.
- **Decided** (user, 2026-12-23): field-level grants are cut; restrict access by nesting
  the restricted fields into a child document of a more restrictive type. Reverses the
  field-level part of principle 9. The only path grant today (`plugins.ts`,
  `pathPrefix: 'name'`) becomes a split plugin document.
- **Decided** (user, 2026-12-23): read and update cover the grant root; create means
  children of the root or below; delete never covers the grant root. No flag for now. A
  `deleteRoot` flag is noted for when a real case needs it (sharing a single leaf
  someone may delete).
- *Inferred consequence:* `entityId '*'`, `includeDescendants`, `descendantsOnly`, the path
  axis, per-path egress projection and merge-patch-of-writable-leaves go; who decides is a
  lookup of the tree's root instead of the 4-step rule.
- References are not containment (camera view → camera, scene instance → scene, look
  references, mount → remote root): a grant on one tree says nothing about what its
  references point into. Blobs keep deriving access from references.

### Mounts are local documents

- **Decided** (user, 2026-12-23): a mounted scene is a local scene document (home: the
  mounting peer) that mounts a subtree from another home; placed objects work the same
  way. Deleting the mount document ends the mount; undo recreates it and it subscribes
  again. Reverses the 2026-08-15 decision in mesh.md principle 3 (collab scenes don't take
  the container shape). Its two reasons are answered: the mount is opened as a scene, not
  nested, and grants keep co-editing.
- *Inferred consequence:* `beforeTx`, `TxVerdict.evict`, the descendantsOnly collab split,
  the REST re-mount undo step and the REST mount list go; the collab link becomes a
  document. Costs: scene lists, scene instances, camera views and project filters resolve
  through the mount; `collab_scenes` rows migrate to mount documents.

### Runtime documents

- **Decided** (user, 2026-12-23, accepting this session's suggestion): runtime state a peer
  writes about another home's documents lives in the writer's own tree, as a local patch
  merged at render time (principle 2). Removes the `authoredHere` exception.
- **Decided for now, flagged for review** (user, 2026-12-23, during phase 6): a
  collaborator's runtime patches (spawns, data fields on a mounted scene) are seen by the
  writer and its tabs only; the author no longer sees them in its editor, OBS sources or
  viewers. The alternative — the writer sharing its patch tree back to the author (a
  reverse share, merged at render time) — is to be reviewed.

### Writes and checks

- *Inferred* (proposed, accepted as direction): a batch goes to its home as one message and
  is decided whole; a batch across two homes is refused when written. Checks read a store
  view that includes the batch, so `ValidateContext.tx` goes.
- *Inferred* (proposed, accepted as direction): `validate` only checks and corrects against
  the store. Side effects run after commit (`onCommitted`). File-path localizing goes once
  documents reference blobs by hash (§8.9, P#13).

### Offline writes — two options in the mesh

- **Decided** (user, 2026-12-23): the read-only-while-the-home-is-offline behaviour is not a
  fixed rule any more (it was recorded in §8.5 / §8.12 and `mesh-store-surface.md` step 2).
  The mesh offers both behaviours as options:
  - **gate:** writes are refused while the home is unreachable (today);
  - **queue:** caches keep writes, including deletes, in a durable pending queue and
    replay them to the home on reconnect; the home decides each.
- **Open:** which one vspark uses — the user is still thinking it over.
- Where the option sits: whether a write *can* be queued at all is a channel property
  (user, 2026-12-23: "sounds more like a channel property"); whether a cache *may* queue
  for a home could be set per grant (user: "per grant might make sense"). Not decided.
- **Decided** (user, 2026-12-23): whether the queue is persisted, and where, is deferred
  until the queue is tackled.
- Details for the queue (*inferred*, not decided): stamp when made (honest LWW); refused
  replays need a visible report and drop their undo entries; whether an edit to a
  document the home deleted meanwhile revives it (today: the newer delete record wins).
  With runtime state in its writer's own tree, runtime writes are always made at their
  home and never need queueing.
- Things to avoid until it is decided (*inferred*): building "Create local copy" for
  offline editing; much read-only UI for mounted scenes. Undo logs a tab's write only once
  its server confirms it; the queue option needs it logged at once and removed on
  refusal.

## Design points, second pass (2026-12-23)

Recorded in full in [`mesh-home-tree.md`](./mesh-home-tree.md) § Design points. In short:

- **Decided** (user): every peer, tabs included, has a home document matching its peer
  address; a tab's home is short-lived.
- **Decided** (user): a cached subtree hangs off a built-in *cache root* document on the
  receiving peer (what "Shared with you" shows; remote home, shared root, grant and link
  state). Mount documents only point at a cached subtree; one subtree can be mounted in
  several places. The user challenged the ancestor-stub idea as circular (giving S a parent
  because the system is built so S needs one); conceded: S's data names its parent, but
  resolving it was only needed for the walk-to-root, which the cache root ends.
- **Decided** (user): the share exists on its own and carries the grant; it requests the
  documents lazily, only while mounted somewhere (one cache root per share, inferred).
- **Decided** (user): the mesh creates the share document from grant delivery.
- **Decided** (user): grants form delegation chains (issuer + the grant they narrow),
  checked by the home, trusted by connection now; signatures deferred. Per-grant signing
  was deferred before too (`permissioned-sync-mesh.md` §2). No re-sharing. Hardening a
  tab's authentication to its own server is noted as the first place to invest, out of
  scope.
- **Decided** (user): peers upgrade together; compatibility (protocol + models version)
  is checked as a mesh concept on link setup, replacing `caps`.
- **Decided** (user): placement of routes and commands as in the plan; commands sit in the
  tree of the peer receiving them.
- **Decided** (user): presence is the home document, a built-in mesh type extensible by
  child types.
- **Decided** (user): shared roots — no home, possibly "everyone decides", any member may
  refuse a change; reconciliation deferred until a project needs it (e.g. `../volleyball`
  match state). Room left, not built.

## Effect on other work

- Round 4 (`bugfix/audit-r4`) item 7, decision A ("a snapshot from your own server is
  complete"): superseded by the cache rule above. **Decided** (user, 2026-12-23): the
  redesign is built independently; round 4 is left alone and not told.
- Implementation plan: [`mesh-home-tree.md`](./mesh-home-tree.md), built on this branch.

## Stale docs found

- `modules/mesh.md` "Backend parallel-run wiring" hydrates with `HLC.parse(row.syncV)`;
  the code has no `syncV` and stamps hydration from `updated_at` / `created_at`
  (`backend/src/mesh/index.ts` `bindCollection`).
- `shared/src/models.ts` `logic` comment: "there is no `project` rtype" — there is one.

## Open

1. Offline: which option vspark uses; channel property + per-grant setting to confirm.
2. Per-type placement under project vs home root (table above, to check).
3. How tabs subscribe: per open project + server-wide types, replacing the hook filters.
4. Older peers: how much compatibility with a collaborator on the current wire.
5. Not yet discussed: runtime value layers, presence details.

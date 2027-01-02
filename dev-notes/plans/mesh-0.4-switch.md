# V1: vspark on mesh 0.4 (branch `feature/mesh-0.4-switch`)

> **Status:** V1a done and accepted (decision 106); V1b paused until mesh 0.5.0 is published
> The overall plan is `mesh-0.4-implementation.md` (branch `feature/mesh-review-2`). This
> file holds what was settled for V1 and what V1 leaves in place only for a while.

## Settled (user, 2027-01-02)

- **V1 is split into two parts, each with all gates.** V1a switches to 0.4: the mesh
  manages every document's parent, and documents keep their parent fields (`parentId`,
  `nodeId`, `projectId`, `ownerId` ...) as a copy. V1b removes the copies, type by type,
  and reads the parent through the tree accessors.
- **Commands become mailboxes in V1a** (the mailbox half of V6), because 0.4 has no
  `control` channel, `request` or `reply`. V6 keeps only the write-outcome observer
  (decision 27).
- **Sound cues** go to one mailbox per project and one per shared scene. `sound_cue`
  leaves the scene's type list; a collab link's sound switch issues or revokes its own
  grant for it on that scene.
- **The mesh signs with its own key pair**, stored beside the identity key in
  `server_identity`. The identity key signs challenges that come from others, so the two
  stay apart.

## Settled for V1b (user, 2027-01-02)

- **The parent is on the object, but not as a data field.** From mesh 0.5 every document
  the mesh hands out carries its parent under a symbol key, and `parentOf(doc)` reads it.
  V1b drops the parent fields and its helpers and components read `parentOf(node)`; they
  need no peer. A changed parent is always a move.

## Temporary settings

Every one is marked in the code with `TEMP(mesh-0.4, <phase>)`. A phase is not done while
its marker is still found: `grep -rn "TEMP(mesh-0.4, V1b)" packages`.

| Temporary | Why | Removed in |
|---|---|---|
| Parent fields kept as a copy in the documents; create and move write both, the home refuses a write where they disagree | lets V1a be tested as a whole before about 850 reads change | **V1b** |
| `ordered: false` on every model | sibling order is still app data (`orderKey`, `order`, `sort_order`) | **V7** |
| Local copy of the order-key helpers (`keyBetween`, `compareByOrder` ...) | 0.4 no longer exports them | **V7** |
| The `runtime` channel stays when its writer's link drops (`endsWithWriter: false`) | as in 0.3: a mounted scene keeps its overrides while its author is offline | **V5** |
| Parent derived from today's columns when rows are loaded, and written back to them | no converter for stored data; the tap and the tables stay as they are | **V8** |
| `typedCollection` and the frontend's own `useCollection` cast a collection to the type of its documents | the model classes don't declare every field yet, and 0.4 types a collection by its class | **V8** (decision 106) |
| `packages/shared/src/legacyMesh.ts`: 0.3 helpers 0.4 no longer exports, for the object-share relay and the client mesh's clock | those paths run beside the mesh and aren't part of 0.4 | with those paths: W7 of `mesh-sole-channel.md` |

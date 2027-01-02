# vspark on mesh 0.4: V1 and after

> **Status:** V1a done and accepted (decision 106); V1b done and accepted, on mesh 0.5.0;
> V1 merged into `dev` at `75855db5` (branch `feature/mesh-0.4-switch`). V2, V3, V4, V6 and V7
> merged into the integration branch `feature/mesh-vspark`. From here on every phase branches from
> `feature/mesh-vspark` and merges back into it; `dev` gets everything together at the end
> (see "Integration branch").
> The overall plan is `mesh-0.4-implementation.md` (branch `feature/mesh-review-2`). This
> file holds what was settled for V1, what V1 leaves in place only for a while, and what V2
> changed.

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

### How V1b did it

- **No document field says where the document sits.** Gone: `parentId`, `rootSceneNodeId`,
  `rootComposeSceneId`, `projectId`, `nodeId`, `sourceNodeId`, `avatarNodeId`,
  `ownerNodeId` / `ownerLayerId`, `ownerKind` / `ownerId`, `themeId`, `clipId` of a
  playback, `targetId` of a media playback and of a runtime override, and the home stamps
  (`home`, `server`, `of`). The home stamps were planned for V2; that part of V2 is done.
- **Kept as data**, because the parent doesn't say it: `targetKind` (on a spawned copy it
  is the kind of what was copied), `scope` / `scopeKind` of a data field, `kind` /
  `sceneId` of a spawn, `projectId` / `sceneId` of a viewer presence, the targets of clip
  lanes and events, `clipId` of a scheduled animation, `boneAttachment`, `cameraNodeId`.
- **Rows keep the old form until V8** (table below). A REST row of a mounted node has
  `project_id: null`: the root of a shared scene sits under its `share` document, so the
  author's project isn't known here. For the same reason the local same-project check of a
  new scene instance is skipped there; the author's server checks.
- **The top level of a scene** is the scene root as parent. In the editor's functions
  `parentId: null` still means "top of the scene"; the write helpers in `mesh/docs.ts` turn
  it into the root.
- **Tests** write flat records and turn them into documents with `asDoc` / `placeIn`
  (`packages/shared/test/helpers/docs.ts`). `toEqual` against a plain literal ignores the
  parent a document carries (`packages/shared/test/setup.ts`); against a document made with
  `withParent` it compares it.

## V2: ids and removal

Removing a document removes everything below it in the mesh, so the app no longer does it.
`node_stream` ids and the home stamps, planned for V2, were already done in V1a / V1b.

**Removed**

- `clearStatusOf` and its call in the persistence tap; the status clear of plugin accounts.
- `RuntimeOverrideManager.clearAllForTarget` and `StoredComposeLayer.onRemoving`.
- `registerTarget` and its target-to-scene cache: `set` asks the replica (`ownsDocument`)
  whether this server holds and decides the target, else it drops the write with a log.
- `removePlayback`, and the separate playback removal in `commitClipDelete`. Undo of a clip
  delete brings its playback back from the home.
- The per-child removals in `commitPromoteLayerToNode`.
- `viewerPresenceHome`: a presence's page is its parent, never read from its id.

**Kept**, because they follow a reference, not the tree

- `camera_view` layers of a removed camera (`removeCameraViewsOf`).
- Spawns by source or clip (the spawn manager's tap). Its scene check is gone: removing a
  scene removes the source.
- Graph variables (`deleteVariablesInScope`).
- Data-field patches about a mounted scene.
- `clearStatus(kind, key)`: a stopped or disabled behavior or connection still exists.

New e2e:mp test: iFacialMocap frames on A's avatar reach B's tab, and end when the avatar
is deleted.

## V3: scenes, and what a tab holds

- **`scene` is a mesh type of its own** (decision 33), beside `scene_node`; both models
  share the plain class `SceneObject`. A scene's document has no `kind`. What can sit in a
  scene can sit under either (`SCENE_PARENTS`). A node can't become a scene or the other
  way round: REST and the server's check refuse it.
- **Rows are as before**: a scene is a row of `scene_nodes` with kind `scene`, and
  `owner_kind` stays `scene_node` for what a scene owns. `StoredScene` and
  `StoredSceneNode` share the table; `isSceneId` / `sceneOrNode` (`mesh/stored.ts`) tell
  which of the two an id is.
- **Shares** of a scene are rooted at a `scene`, shares of an object at a `scene_node`.
  Migration 078 rewrites `grants`, `mesh_shares` and `mesh_cache`.
- **A tab holds its server's own documents** (`HOME_TYPES`, types that can sit at a home)
  **and the open project** (`PROJECT_TYPES`), no longer every project:
  `frontend/src/mesh/projectScope.ts`. It subscribes to the open project, and to each
  shared root that project mounts. Opening another project ends the subscriptions of the
  one before and clears the undo steps.
- **Left for V8:** `lazy: true` on `scene`. Without the storage loader the server would ask
  every link for each id it doesn't know. The read hooks keep their project filters until
  then: they also leave out the content of placed objects, which the tab holds too.

## V4: grants

- **What a tab may do is one table** (`TAB_RIGHTS`, `packages/backend/src/mesh/tabRights.ts`),
  typed over every mesh type, so a new type needs an entry to compile. It replaces
  `@stored({ clients })` and the `tabs:` grants each module issued.
- **What this server shares is its `grant` documents** (`mesh/grants.ts`), kept in the
  `grants` table and loaded before the server serves. Ids: `share:`, `collab:` and
  `collab-sounds:` + `<peer>:<root id>`. Gone: the grants re-issued at every start, the
  mirror of the `grants` rows, `collab_scenes`, `sync/grants.ts`,
  `multiplayer/collabScene.ts` and its index of shared nodes. Migration 079 converts both
  tables.
- **A collab link has one grant.** Before, a second, narrower one lay beside it. So the
  legacy write path (`_share_write`) now lets a collab peer create and delete inside the
  scene too, as the mesh already did.
- **At start** the stored grants get the types of this version and the current name of what
  they share.
- **Plugin names** go to whoever holds a share of ours: a rule over the share grants
  (`mesh/plugins.ts`), issued anew at each start, as the tab grants are.
- **Undo:** grants are never on the undo stack; the mesh sees to that.

## V6: write outcomes

Built before V5, which waits for design answers; neither needs the other. The mailbox half
was done in V1a.

- **One observer on the tab's peer** (`observeOutcomes`, `frontend/src/mesh/writeFeedback.ts`)
  tells the user about every write that is refused. `watch`, `settled`, `reportRejected`,
  `reportFailed` and the wiring at each write are gone. Writes nobody followed before
  (Play, a keyframe, a node's place in a graph) are reported now too.
- **One notice per action.** A refused set reports each of its writes, all at once; they
  become one notice, which names the kind of document if the action had only one.
- **A write its home never answered** is reported as well, and counts as failed: a create
  throws, a delete resolves false. Before, both counted as done.
- **A refused undo or redo** has words of its own.
- **Quiet:** a clip reaching its end (`commitEnded`), which every tab writes unasked.

## V7: sibling order

- **The mesh orders layers, themes, looks and behaviors.** `orderKey`, `order` and
  `sortOrder` are gone from the documents. Lists read with `children` / `subtree` come in
  order; a write names the sibling it goes beside (`slotAt` in `frontend/src/mesh/docs.ts`).
  Concurrent inserts into one gap are sorted out by the home.
- **The tables keep the key** (`order_key`, for themes and looks `sort_key`), and the REST
  rows still show it. Setting it over REST is no longer possible: a new layer or behavior
  goes after its siblings.
- **Migration 080** gives every list new keys in its present order, a project's scenes and
  themes as one list, and turns `behaviors.sort_order` into `order_key`. An archive from
  before gets keys for its behaviors when it is read; its other lists keep theirs.
- **Theme files** list their looks in order. A file with order keys is still sorted by them.
- **A spawned copy** of a layer is drawn right in front of its source.
- **No UI moves a behavior.** The plan asks for an e2e test of that; the order is covered by
  unit tests instead (`behaviorWrites.test.tsx`, `mesh.siblingOrder.test.ts`).

## Integration branch

**Settled (user, 2027-01-02):** no mesh release per fix. `feature/mesh-vspark` runs on the
mesh checkout `~/projects/mesh-wt/next` (branch `feature/mesh-next`), through
`pnpm.overrides` with `link:` paths in the root `package.json`.

- The paths are relative (`../../mesh-wt/next/packages/...`), so they work from any
  worktree directly under `~/projects/vspark-wt/`, and nowhere else: CI can't install this
  branch.
- vspark runs mesh's `dist`: build there after a mesh change (`pnpm build`). Vite serves
  the linked files as they are, without its dependency cache.
- mesh-react brings its own React in that checkout. `resolve.dedupe` in `vite.config.ts`
  and `vitest.config.ts` keeps it to one copy; `meshReactLink.test.tsx` fails with two.
- **At the end:** mesh is published once, the overrides go, the three `package.json` files
  ask for that version, and `feature/mesh-vspark` merges into `dev`.

## Temporary settings

Every one is marked in the code with `TEMP(mesh-0.4, <phase>)`. A phase is not done while
its marker is still found: `grep -rn "TEMP(mesh-0.4, V1b)" packages`.

| Temporary                                                                                                                                                               | Why                                                                                                  | Removed in                                     |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `pnpm.overrides` in the root `package.json` (JSON has no comments, so no marker there)                                                                                  | the phases use mesh fixes that aren't published yet                                                  | the final merge into `dev`                     |
| The `runtime` channel stays when its writer's link drops (`endsWithWriter: false`)                                                                                      | as in 0.3: a mounted scene keeps its overrides while its author is offline                           | **V5**                                         |
| `scene` isn't lazy                                                                                                                                                      | the server has no storage loader yet, and a peer without one asks its links for what it doesn't hold | **V8**                                         |
| Rows: `packages/shared/src/models/rows.ts` turns a document into the record with today's parent columns and back, for SQLite, the REST answers and the old `/ws` echoes | no converter for stored data; the tap and the tables stay as they are                                | **V8**                                         |
| `typedCollection` and the frontend's own `useCollection` cast a collection to the type of its documents                                                                 | the model classes don't declare every field yet, and 0.4 types a collection by its class             | **V8** (decision 106)                          |
| `packages/shared/src/legacyMesh.ts`: 0.3 helpers 0.4 no longer exports, for the object-share relay and the client mesh's clock                                          | those paths run beside the mesh and aren't part of 0.4                                               | with those paths: W7 of `mesh-sole-channel.md` |

## Open

- **e2e:mp, "B's tab gets A's tab's traffic over a direct link"** has two failures that look
  alike (both take about 32 s):
  - **The direct link doesn't come up in 30 s**: once in V1b and once in V2. Its cause isn't
    known. The trace of the second one shows the offer, the answer and the ICE candidates
    crossing in 0.2 s; after that neither tab reported the link as used, and there was no
    redial. It has no WebRTC states, so it doesn't say whether the channel opened. It didn't
    come back in about 120 more tries. Keep the trace and the log of a failing run.
  - **Tab B shows "No scenes yet"**: three times in the repeats made for the first one. The
    tab had the documents; `useMeshSelector` in mesh-react 0.5.0 missed a change that came
    between the render and React's subscription. Fixed in mesh 0.5.1, which
    `feature/mesh-vspark` links; `meshReactLink.test.tsx` covers it.

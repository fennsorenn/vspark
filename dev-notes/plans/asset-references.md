# Plan: One asset reference for 2D and 3D, resolved by one service

> **Status:** design-only

> Branch: `feature/asset-references`

## Goal

Every media field in 2D and 3D refers to a file the same way: an asset id, or a web
address. One shared asset service turns that reference into something a renderer can
load.

This plan exists because of these findings. The audits live on
`feature/runtime-layer-plan` until it merges, so the links below resolve only there.

- [P#13](../audits/2026-12-22-sidestepped-systems.md): 3D fields store a file address
  as text, while compose layers store an asset id.
- [D#4](../audits/2026-12-22-duplication.md): asset lookups and node creation are
  written several times over.

The service is also where a later change switches files from `/uploads` over HTTP to
mesh blobs. Mesh-sole-channel W5 and W7 then become one change instead of one per
renderer.

## Constraints

**Decided** (user, 2026-12-22):

- **[decided]** References are by asset id.
- **[decided]** The reference shape is the same in 2D and 3D.
- **[decided]** A typed web address stays possible, in 3D as today and newly in 2D
  layers.
- **[decided]** A shared asset service or helper keeps 2D and 3D in line.
- **[decided]** Existing projects are migrated. Addresses that match no asset keep
  working through a fallback.
- **[decided]** *Grant follows reference.* A peer that can read a node or layer that
  references an asset may also read that asset's document. Access is derived the way
  blob access already is, not granted by hand. The alternatives were turned down:
  - storing the blob ref in each reference;
  - ids now and delivery later.
- **[decided]** (2026-12-07) Blob access is derived at egress.
- **[decided]** (mesh-sole-channel) Bytes travel through the mesh in the end. The mesh
  is the only client↔server channel.

**Observed:**

- **[observed]** 3D fields store addresses:
  - `filePath` on model nodes;
  - video and audio `sourceUrl`;
  - billboard `textureUrl`;
  - Live2D `modelUrl`;
  - camera `backgroundImage`;
  - particle textures (built-in or uploaded), via `resolveParticleTextureUrl`;
  - possibly more, so step 1 inventories them.
- **[observed]** Compose layers store `assetId`. They resolve it through
  `ComposeLayerStack.resolveAssetUrl`, which is passed an `assets` array.
- **[observed]** Asset lookup is written five ways: `mesh/assets` `useAssetUrl`,
  `ComposeLayerStack.resolveAssetUrl`, `AudioPage:65`, `ComposeView.previewBgStyle`
  and `LookView.useAssetUrlOf`.
- **[observed]** Stored paths have the form `/uploads/<projectId>/<sub>/<file>`. No code
  renames or moves the files.
- **[observed]** `asset_file` docs carry `hash` (the sha256 of the file), but no
  `{ $blob }` ref.
- **[observed]** Preset export bundles only a node's `filePath` and clip sources
  (`presets/serialize.ts:147`). The other media addresses are copied as text.
- **[observed]** Archive import rewrites ids inside paths (`projectArchive/remap.ts`).
  Sharing translates owner paths to local URLs (`meshProjection.registerAssetUrls`).
- **[observed]** Peers fetch assets through the legacy `_blob_*` transfer
  (`mesh/assets.ts`).
- **[observed]** Mesh grants select entities by rtype, id and containment
  (`mesh/src/grants.ts` `readScope`).
  - No rule lets one document's reference grant access to another document.
  - Blob access is derived in `mesh/src/blobs.ts` `noteEgress` from `{ $blob }` refs
    in what a peer is sent. A retained document's access is re-checked against the
    peer's read scope.

## Files in scope

- **`packages/shared`**:
  - an `AssetRef` type and helpers;
  - the `refs` declaration on `DocModel` in `models.ts`;
  - the asset-reference fields in the `scene_node` and `compose_layer` models.
- **`packages/mesh`**: derived read access to referenced documents, and delivery of
  those documents to subscribers. Lives in `grants.ts`, `peer.ts` and the blob service.
- **`packages/frontend`**:
  - a new asset service, e.g. `assets/assetService.ts`, with `useAssetSource(ref)` and
    `assetSourceNow(ref)`;
  - one asset picker component;
  - every 2D and 3D media renderer and panel;
  - `createKinds.ts`;
  - `AssetManager` creating nodes from assets (D#4).
- **`packages/backend`**:
  - a migration from addresses to ids;
  - preset serialize and deserialize;
  - archive import;
  - the share translation;
  - MCP tool schemas.

## Out of scope

- **Serving uploads over mesh blobs.** That is W5's remaining work. This plan only makes
  the service the one place where it later lands. It also adds the `{ $blob }` ref to
  `asset_file` docs, which unlocks derived blob access.
- **Removing `_blob_*`.** That is W7.
- **Animation clip sources**, unless step 1's inventory shows they are plain asset
  addresses. Clips have their own content-addressed ids.

## Approach

1. **Inventory.** List every media field in 2D and 3D with its current form, its
   readers, its writers and its preset/archive/MCP handling. Put the table in this plan.
2. **One reference shape, in shared.** For example:
   - `AssetRef = { assetId: string } | { url: string }`, stored under the field's
     existing name;
   - or `{ assetId?, url? }`, with the id winning when both are set.

   Pick one and record it here. Shared helpers: `refOf(value)`, which reads old string
   values too, plus `isAssetRef` and `assetIdsIn(doc)`.
3. **The asset service (frontend).** `useAssetSource(ref)` and `assetSourceNow(ref)`
   return a loadable URL and a status (missing, external, ok).
   - Today the URL is the asset's `storedPath`, or the address for `{ url }`.
   - Later it becomes a `blob:` URL from `peer.blobs.fetch`.
   - All five lookups go through it, and every 2D and 3D renderer uses it.
4. **One picker.** A component offering assets of the right kinds plus "or a web
   address", with `MixedMark` and multi-select support and a `vs-` handle. It is used by
   every 2D and 3D media field. i18n en/de, and a help section.
5. **The mesh: grant follows reference.**
   - `DocModel.refs?: (d) => { rtype, id }[]` is declared once in `models.ts`. Scene
     nodes and compose layers declare their asset refs.
   - Read access: a peer whose read scope covers a referencing document, or the
     referencing field within it, may read the referenced document. Model this on
     `noteEgress` and the re-check against current scope.
   - Delivery: a subscriber to the referencing subtree also receives the referenced
     documents, and their later changes and removal.
   - Add `file: { $blob, mime, size }` to `asset_file` docs. Blob access then follows
     on from the derived asset-doc access, with no new rule.
   - Tests in `packages/mesh`: access with and without a referencing doc; revoke when
     the reference is removed or the scope narrows; two hops.
   - Check this against the mesh store-simplicity aim: app code just writes an id.
6. **Migration.** Rewrite stored addresses to `{ assetId }` where an `asset_file` row in
   the same install matches by `stored_path`. Everything else becomes `{ url }`.
   Renderers read old string values through `refOf` until the migration has run
   everywhere, including collab partners on older versions.
7. **Presets, archives, sharing, MCP.**
   - Preset export bundles every referenced asset; import relinks by hash, as it does
     for models today.
   - Archive remap keeps working: ids are remapped already.
   - `registerAssetUrls` path translation goes once peers resolve by id. Keep `_blob_*`
     as the byte transport for now, keyed by asset id or hash.
   - MCP schemas take an asset id or a URL.
8. **Deleting an asset** warns with "used by N", using `assetIdsIn`.
9. **Docs.** Update `modules/mesh.md` (reference-derived access), the frontend and
   compose modules, and help.

## Acceptance / verification

- `pnpm lint` and all Vitest suites pass, including new mesh tests for
  reference-derived access.
- Every 2D and 3D media field uses the one picker and the one service. No file outside
  the service resolves an asset URL (check by grep).
- The migration has a test with a mixed project: matching paths become ids, others
  become web addresses, and an old string value still renders.
- A preset with a video node, a billboard and a camera background, imported into a new
  project, shows all its media (backend test, plus e2e on isolated ports).
- Collab: a partner who mounts a scene sees a billboard's image, and gets no asset docs
  of the project that the scene doesn't reference (mesh test).
- e2e: `cov-*` for the picker. `controls.mjs bless`.

## Output

Merge into `dev` with the user's approval (feature branches merge directly).

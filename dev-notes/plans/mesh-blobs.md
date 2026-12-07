# Plan: Mesh blobs (W5 core) — TTS audio first, optional sound cues for collaborators

> **Status:** shipped on branch `feature/mesh-blobs` (commits `f33bb471`, `a29edb23`,
> `3ce7beec`, `f446fb08`, `a7514a5c`), **pending merge** into `dev`. See *Outcome* below.

> Branch: `feature/mesh-blobs` (from `feature/plugin-audio-hooks`)

## Goal

Bytes travel through the mesh (principle 7). Build the core of
[mesh-sole-channel.md](./mesh-sole-channel.md) W5 — a content-addressed blob store
on the mesh links — and move the plugin TTS audio onto it, removing the HTTP side
route `GET /api/media/transient/<id>`. Also let an author optionally play a
project's sound cues for the peers that mount its shared scenes.

## Constraints

- **[decided]** (user, 2026-12-07) Build W5 core rather than reuse the legacy `_blob_*`
  transfer.
- **[decided]** Binary frames on every mesh transport (`[u32 header length][JSON
  header][bytes]`), chunks small enough for the 64 KB WebRTC message limit.
- **[decided]** Blob access is derived at egress: a peer may fetch a blob when a
  document/op sent to it (after projection) referenced it. For a retained
  document that is re-checked against the peer's current read scope when it asks;
  for unretained (control-channel) messages it expires after 10 minutes.
- **[decided]** Blob consumers this round: TTS audio only. Uploads, thumbnails,
  screenshots and sound assets for local tabs stay on `/uploads` (later W5/W7).
- **[decided]** Sound cues reach collaborators only when the author switches it on
  **per collab link** ("Play this project's sounds for them"), off by default.
- **[observed]** `sound_cue` is on the `control` channel, keyed by project, granted
  read only to the server's own tabs (`mesh/runtime.ts`), so no other server
  receives one today.
- **[observed]** Transports are JSON-text only; the legacy `_blob_*` path sends
  base64 chunks on a side channel.

## Approach

1. **Core (`packages/mesh/src/blobs.ts`)**
   - Blob reference value: `{ $blob: <sha256 hex>, mime, size }` anywhere in a
     document.
   - `peer.blobs.put(bytes, mime, { ttlMs })` returns a ref.
   - `peer.blobs.fetch(ref)` returns the bytes: from the local store, else from the
     peers that sent us a reference to the hash, verified by sha256 and cached.
   - A peer asked for a blob it doesn't hold fetches it from its own source first
     (pull-through), so relays stay limited to the endpoints' servers.
   - The access table is filled in `transmit` (egress); sources are filled on
     ingress.
   - In-memory store with TTL and a byte cap; pluggable.
2. **Wire/transports:** `PeerLink.sendBinary`, `TransportHandlers.binary`; WS
   server/client and WebRTC send binary frames, and WebRTC paces on
   `bufferedAmount`. Loopback implements it for tests.
3. **Backend:** `mediaControlManager.playAudio` puts the bytes in the blob store; the
   cue carries `audio: BlobRef`. The transient store and its route are removed;
   `ctx.media.play` is unchanged for plugins.
4. **Frontend:** resolve a `BlobRef` to an object URL via the tab's peer;
   `soundCues.ts` plays `cue.audio`.
5. **Sound cues for collaborators:**
   - `collab_scenes.share_sounds` (migration) and a toggle in the author's sharing UI.
   - When the toggle is on, the author also writes a scene-scoped cue
     (`sceneId`, parented to the scene) that the scene's collab grant carries.
     Asset cues are sent as blobs in that copy, because the mounting peer doesn't
     have the author's asset.
   - Mounting tabs play scene-scoped cues for scenes in their project; the author's
     tabs ignore their own copies.

## Out of scope

- Moving uploads, thumbnails, screenshots and local sound assets onto blobs;
  removing `_blob_*` (W7).
- Persisting blobs to disk.

## Acceptance / verification

- Mesh unit tests:
  - put/fetch over loopback, two hops (pull-through), hash mismatch rejected;
  - access denied without a reference, expiry of control refs, revocation of
    retained refs;
  - chunking across the size limit.
- Backend and frontend tests for the cue path; no `/api/media/transient` left.
- e2e: the collab-link toggle round-trips. Booted stack: a TTS cue plays in a
  viewer tab with no HTTP fetch of the audio.

## Outcome (2026-12-07)

As built: [mesh.md § Blobs](../modules/mesh.md#blobs),
[media.md § Generated audio](../modules/media.md#generated-audio-plugin-generated-sound),
[media.md § Sound cues for collaborators](../modules/media.md#sound-cues-for-collaborators).

- Approach steps 1–5 done. Additions beyond the approach text:
  - a write grantor may also fetch blobs referenced by writes sent to it;
  - binary frames also on the backend's server↔server `ServerMesh` (werift);
  - a mesh core fix: unstored (`control` / `preview`) whole-document writes are
    placed in the containment index by the parent they carry, which the
    scene-scoped cue copies need; an addressed (`to`) one is placed by its
    writer before transmit.
- **Deviation from approach step 5** (privacy fix, `a7514a5c`): one copy per
  scene reached every peer mounting it, whatever their switch said. The author
  now addresses one copy per switched-on link, and the mounting server rewrites
  it as a plain cue of its mounting project; tabs no longer see scene-scoped
  cues (the frontend `cueIsFor` filter is gone).
- **Verified:**
  - unit tests: mesh blobs (10), ephemeral placement, ws / webrtc / werift binary
    and blob tests, backend generated audio + collab sounds, and
    `mesh.soundCueCollab` end to end (author → mounting server → tab, with
    pull-through; a second mounting server with the switch off gets nothing);
  - booted stack with the TTS plugin: a real Chromium viewer tab played a TTS cue
    from a `blob:` URL with no HTTP audio request; warm trigger→play 317 ms.
- **Not verified / not covered:**
  - e2e for the Connections window toggle: the e2e harness runs with multiplayer
    disabled, so the acceptance item "e2e: the collab-link toggle round-trips" is
    covered only by the backend REST test;
  - two real servers with a real collab mount playing a cue (only in-process mesh
    tests).
- **Gap recorded, not a decision:** the per-link switch is a REST endpoint like
  the other collab endpoints, because collab links aren't mesh documents yet
  ([mesh-sole-channel.md](./mesh-sole-channel.md) W1).
- Remaining W5 work (out of scope here): uploads, thumbnails, screenshots, local
  sound assets on `/uploads`, a disk-backed blob store, and removing legacy
  `_blob_*` (W7).

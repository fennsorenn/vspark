/**
 * Connections REST — this server's identity + the paired-contacts list backing
 * the Connections window. Pairing and live connect/disconnect (which need the
 * rendezvous + WebRTC mesh) are added in a later step; this exposes the contact
 * CRUD + identity now.
 *
 * See dev-notes/plans/multiplayer-phase5.md.
 */
import { Router } from 'express';
import { getIdentity } from '../multiplayer/identity.js';
import { multiplayerManager } from '../multiplayer/manager.js';
import { getMeshPeer, isHomeProject } from '../mesh/index.js';
import { createSceneMount } from '../mesh/mounts.js';
import { incompatibleReason } from '../mesh/incompatible.js';
import { grantCollabSounds } from '../mesh/collab.js';
import { setCollabShareSounds } from '../multiplayer/collabScene.js';
import {
  listKnownPeers,
  getKnownPeer,
  removeKnownPeer,
  setPeerBlocked,
  setPeerDisplayName,
  hasActiveGrant,
  getProjectDisplayName,
  setProjectDisplayName,
} from '../multiplayer/peers.js';

const router: ReturnType<typeof Router> = Router();

/** Whether multiplayer is enabled + the rendezvous connection status. */
router.get('/connections/status', (_req, res) => {
  res.json({ ok: true, data: multiplayerManager.status() });
});

/** The per-project display name peers see you as. */
router.get('/connections/display-name/:projectId', (req, res) => {
  res.json({
    ok: true,
    data: { displayName: getProjectDisplayName(req.params.projectId) },
  });
});

/** Set the per-project display name + push it live to peers. */
router.put('/connections/display-name/:projectId', (req, res) => {
  const name = String(req.body?.name ?? '').slice(0, 64);
  setProjectDisplayName(req.params.projectId, name);
  if (multiplayerManager.isEnabled) multiplayerManager.setDisplayName(name);
  res.json({ ok: true, data: { displayName: name } });
});

/** This server's stable identity (peer id + public key) for display/pairing. */
router.get('/connections/identity', (_req, res) => {
  const id = getIdentity();
  res.json({ ok: true, data: id });
});

/** Paired contacts + their session-grant + live connection state. */
router.get('/connections/peers', (_req, res) => {
  const data = listKnownPeers().map((p) => ({
    ...p,
    sessionGranted: hasActiveGrant(p.peerId),
    connected: multiplayerManager.isConnected(p.peerId),
    // Connected, but the mesh refused the link: another vspark version.
    incompatible: incompatibleReason(getMeshPeer(), p.peerId),
  }));
  res.json({ ok: true, data });
});

router.put('/connections/peers/:peerId', (req, res) => {
  if (!getKnownPeer(req.params.peerId))
    return res.status(404).json({
      ok: false,
      error: { status: 404, message: 'peer not found', code: 'NOT_FOUND' },
    });
  const { displayName, blocked } = req.body ?? {};
  if (typeof displayName === 'string')
    setPeerDisplayName(req.params.peerId, displayName);
  if (typeof blocked === 'boolean') setPeerBlocked(req.params.peerId, blocked);
  res.json({ ok: true, data: getKnownPeer(req.params.peerId) });
});

router.delete('/connections/peers/:peerId', (req, res) => {
  // When multiplayer is live, route through the manager so it also tears down
  // any connection, notifies the peer (mutual unpair), and pushes the change to
  // our clients. Fall back to a bare DB removal when multiplayer is disabled.
  if (multiplayerManager.isEnabled)
    multiplayerManager.removePeer(req.params.peerId);
  else removeKnownPeer(req.params.peerId);
  res.json({ ok: true, data: { peerId: req.params.peerId } });
});

// --- pairing ---------------------------------------------------------------

/** Create a one-time pairing code to share with another server. */
router.post('/connections/pair/create', async (_req, res) => {
  if (!multiplayerManager.isEnabled)
    return res.status(503).json({
      ok: false,
      error: {
        status: 503,
        message: 'multiplayer is not enabled',
        code: 'MULTIPLAYER_DISABLED',
      },
    });
  try {
    const code = await multiplayerManager.pairCreate();
    res.json({ ok: true, data: { code } });
  } catch (e) {
    res.status(502).json({
      ok: false,
      error: {
        status: 502,
        message: e instanceof Error ? e.message : String(e),
        code: 'PAIR_FAILED',
      },
    });
  }
});

/** Join another server's pairing code; stores it as a contact. */
router.post('/connections/pair/join', async (req, res) => {
  if (!multiplayerManager.isEnabled)
    return res.status(503).json({
      ok: false,
      error: {
        status: 503,
        message: 'multiplayer is not enabled',
        code: 'MULTIPLAYER_DISABLED',
      },
    });
  const code = (req.body?.code as string)?.trim();
  if (!code)
    return res.status(400).json({
      ok: false,
      error: {
        status: 400,
        message: 'code required',
        code: 'VALIDATION_ERROR',
      },
    });
  try {
    const peer = await multiplayerManager.pairJoin(code);
    res.json({ ok: true, data: peer });
  } catch (e) {
    res.status(502).json({
      ok: false,
      error: {
        status: 502,
        message: e instanceof Error ? e.message : String(e),
        code: 'PAIR_FAILED',
      },
    });
  }
});

// --- connect / disconnect / accept / reject -------------------------------

const guarded = (
  fn: (peerId: string) => Promise<unknown> | unknown
): import('express').RequestHandler => {
  return async (req, res) => {
    if (!multiplayerManager.isEnabled)
      return res.status(503).json({
        ok: false,
        error: {
          status: 503,
          message: 'multiplayer is not enabled',
          code: 'MULTIPLAYER_DISABLED',
        },
      });
    const peerId = String(req.params.peerId);
    try {
      await fn(peerId);
      res.json({ ok: true, data: { peerId } });
    } catch (e) {
      res.status(502).json({
        ok: false,
        error: {
          status: 502,
          message: e instanceof Error ? e.message : String(e),
          code: 'CONNECT_FAILED',
        },
      });
    }
  };
};

router.post(
  '/connections/peers/:peerId/connect',
  guarded((id) => multiplayerManager.connect(id))
);
router.post(
  '/connections/peers/:peerId/disconnect',
  guarded((id) => multiplayerManager.disconnect(id))
);
router.post(
  '/connections/peers/:peerId/accept',
  guarded((id) => multiplayerManager.accept(id))
);
router.post(
  '/connections/peers/:peerId/reject',
  guarded((id) => multiplayerManager.reject(id))
);

// --- sharing ---------------------------------------------------------------

/** Grantees of an object (peer ids + maybe '*') — for the Share-with menu. */
router.get('/connections/objects/:objectId/grantees', (req, res) => {
  res.json({
    ok: true,
    data: multiplayerManager.grantees(req.params.objectId),
  });
});

/** Grant a peer (or '*') access to an object. */
router.post('/connections/objects/:objectId/share', (req, res) => {
  if (!multiplayerManager.isEnabled)
    return res.status(503).json({
      ok: false,
      error: {
        status: 503,
        message: 'multiplayer is not enabled',
        code: 'MULTIPLAYER_DISABLED',
      },
    });
  const granteePeerId = String(req.body?.granteePeerId ?? '');
  const shareKind = req.body?.shareKind === 'scene' ? 'scene' : 'object';
  const canWrite = req.body?.canWrite === true;
  if (!granteePeerId)
    return res.status(400).json({
      ok: false,
      error: {
        status: 400,
        message: 'granteePeerId required',
        code: 'VALIDATION_ERROR',
      },
    });
  multiplayerManager.share(
    req.params.objectId,
    granteePeerId,
    shareKind,
    canWrite
  );
  res.json({
    ok: true,
    data: { grantees: multiplayerManager.grantees(req.params.objectId) },
  });
});

/** Revoke a grant. */
router.post('/connections/objects/:objectId/unshare', (req, res) => {
  const granteePeerId = String(req.body?.granteePeerId ?? '');
  multiplayerManager.unshare(req.params.objectId, granteePeerId);
  res.json({
    ok: true,
    data: { grantees: multiplayerManager.grantees(req.params.objectId) },
  });
});

/** Owner: offer a scene for collaborative (peer-to-peer, persisted-on-both)
 *  editing. Distinct from object sharing's read-only projection. */
router.post('/connections/scenes/:sceneId/share-collab', (req, res) => {
  if (!multiplayerManager.isEnabled)
    return res.status(503).json({
      ok: false,
      error: {
        status: 503,
        message: 'multiplayer is not enabled',
        code: 'MULTIPLAYER_DISABLED',
      },
    });
  const granteePeerId = String(req.body?.granteePeerId ?? '');
  if (!granteePeerId)
    return res.status(400).json({
      ok: false,
      error: {
        status: 400,
        message: 'granteePeerId required',
        code: 'VALIDATION_ERROR',
      },
    });
  multiplayerManager.shareCollabScene(req.params.sceneId, granteePeerId);
  res.json({ ok: true, data: { sceneId: req.params.sceneId, granteePeerId } });
});

/** Owner: whether the project's sounds (sound cues) also play for one peer
 *  that mounts this shared scene. */
router.put('/connections/collab/:sceneId/peers/:peerId/sounds', (req, res) => {
  const on = req.body?.on;
  if (typeof on !== 'boolean')
    return res.status(400).json({
      ok: false,
      error: {
        status: 400,
        message: 'on (boolean) required',
        code: 'VALIDATION_ERROR',
      },
    });
  if (!setCollabShareSounds(req.params.sceneId, req.params.peerId, on))
    return res.status(404).json({
      ok: false,
      error: {
        status: 404,
        message: 'no such shared scene link',
        code: 'NOT_FOUND',
      },
    });
  const mesh = getMeshPeer();
  if (mesh) grantCollabSounds(mesh, req.params.peerId, req.params.sceneId, on);
  res.json({
    ok: true,
    data: { sceneId: req.params.sceneId, peerId: req.params.peerId, on },
  });
});

/** Receiver: mount a scene another server shares with us into one of our
 *  projects: writes a mount document (a kind 'scene' scene node pointing at
 *  the shared scene, mesh/mounts.ts). Works before the share has arrived;
 *  the content follows once it has and the author is reachable. */
router.post('/connections/collab/mount', async (req, res) => {
  const peer = getMeshPeer();
  if (!peer)
    return res.status(503).json({
      ok: false,
      error: { status: 503, message: 'store not ready', code: 'NOT_READY' },
    });
  const ownerPeerId = String(req.body?.ownerPeerId ?? '');
  const sceneId = String(req.body?.sceneId ?? '');
  const projectId = String(req.body?.projectId ?? '');
  if (!ownerPeerId || !sceneId || !projectId)
    return res.status(400).json({
      ok: false,
      error: {
        status: 400,
        message: 'ownerPeerId, sceneId, projectId required',
        code: 'VALIDATION_ERROR',
      },
    });
  if (!isHomeProject(projectId))
    return res.status(404).json({
      ok: false,
      error: { status: 404, message: 'project not found', code: 'NOT_FOUND' },
    });
  try {
    const mountId = await createSceneMount(
      peer,
      ownerPeerId,
      sceneId,
      projectId
    );
    res.json({ ok: true, data: { mountId, ownerPeerId, sceneId, projectId } });
  } catch (e) {
    res.status(400).json({
      ok: false,
      error: {
        status: 400,
        message: e instanceof Error ? e.message : String(e),
        code: 'MOUNT_REFUSED',
      },
    });
  }
});

/** Owner: everything this server currently shares with others. */
router.get('/connections/shares', (_req, res) => {
  res.json({ ok: true, data: multiplayerManager.sharedByMe() });
});

/** Owner: stop sharing an object/scene with everyone. */
router.post('/connections/objects/:objectId/unshare-all', (req, res) => {
  multiplayerManager.unshareAll(req.params.objectId);
  res.json({ ok: true, data: { objectId: req.params.objectId } });
});

/** The scenes this server shares for collaboration (author links, for the
 *  scene-graph "sharing" badge). */
router.get('/connections/collab-scenes', (_req, res) => {
  res.json({ ok: true, data: multiplayerManager.collabScenes() });
});

/** Receiver: subscribe / unsubscribe to a peer's shared object's streams and
 *  assets over the legacy path (the documents follow the placed container,
 *  a mount document). `streams` (default true): false when the tab holds a
 *  direct edge, and then this does nothing. */
router.post('/connections/peers/:peerId/subscribe', (req, res) => {
  const objectId = String(req.body?.objectId ?? '');
  const streams = req.body?.streams !== false;
  if (objectId)
    multiplayerManager.subscribeShared(req.params.peerId, objectId, streams);
  res.json({ ok: true, data: { peerId: req.params.peerId, objectId } });
});
router.post('/connections/peers/:peerId/unsubscribe', (req, res) => {
  const objectId = String(req.body?.objectId ?? '');
  if (objectId)
    multiplayerManager.unsubscribeShared(req.params.peerId, objectId);
  res.json({ ok: true, data: { peerId: req.params.peerId, objectId } });
});

export default router;

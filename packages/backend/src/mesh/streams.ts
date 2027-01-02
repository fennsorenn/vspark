/**
 * Live node streams over the mesh (§9 streams step).
 *
 * Pose, blendshape and IK frames on the nodes of collab scenes travel as
 * `node_stream` documents: one per node and kind of frame, under the node, on the
 * lossy `stream` channel (only the latest frame counts, none is saved or
 * signed). The collab grants and subscriptions of a scene list the type
 * (SCENE_TREE_TYPES), so the frames go where the scene's documents go, over any
 * number of servers.
 *
 * Receiver side: remote frames for nodes of collab scenes (ours, or shared
 * with us: found through their share document, mesh/mounts.ts) re-broadcast
 * to this server's tabs over /ws under their original kind (vmc_pose,
 * vmc_blendshapes, …) — same surface the legacy COLLAB_STREAM_RTYPE relay fed.
 * Frames matching only a placed-object subscription are dropped here:
 * object-share streams still ride the legacy `_share_stream` path (relay +
 * direct browser edges), so bridging them too would double-apply.
 *
 * What rides here is what cannot be derived — mocap pose, blendshapes, IK
 * targets. A drag preview is not in that set: it reaches every peer on the
 * `scene_node` collection's preview channel.
 *
 * A stream that stops ends its document after a moment, so a peer that comes
 * later isn't sent a pose from long ago.
 *
 * Tabs don't subscribe to this type, so they never receive these frames over
 * /mesh (no double with the /ws broadcast).
 */
import { parentOf } from '@fennsorenn/mesh';
import type { Collection, MeshPeer } from '@fennsorenn/mesh';
import { nodeStreamId, STREAM, typedCollection } from '@vspark/shared/models';
import { collabSceneForNode } from '../multiplayer/collabScene.js';
import { sceneShareOfNode } from './mounts.js';

export const NODE_STREAM_RTYPE = 'node_stream';

/** How long after its last frame a stream's document goes. */
export const STREAM_IDLE_MS = 2000;

interface StreamFrame {
  /** `nodeStreamId(nodeId, kind)` */
  id: string;
  kind: string;
  payload: Record<string, unknown>;
}

let _col: Collection<StreamFrame> | null = null;
/** When we last published each of our streams. */
const _sentAt = new Map<string, number>();
let _sweep: NodeJS.Timeout | null = null;

/** Register the stream collection + its receiver bridge. */
export function initMeshStreams(
  peer: MeshPeer,
  broadcast: (kind: string, payload: Record<string, unknown>) => void
): void {
  if (_col) return;
  // Server-to-server only: our tabs get no grant for it.
  _col = typedCollection<StreamFrame>(peer, NODE_STREAM_RTYPE);
  _col.observe('**', (c) => {
    if (c.origin === peer.id || !c.doc) return; // our own publish — tabs got /ws
    // The node the frame sits under: what its writer may write to.
    const nodeId = parentOf(c.doc)?.id;
    if (nodeId === undefined) return;
    // A node of a scene we share, or of a collab scene shared with us;
    // anything else (a placed object's node) is dropped here.
    if (!collabSceneForNode(nodeId) && !sceneShareOfNode(peer, nodeId)) return;
    broadcast(c.doc.kind, c.doc.payload);
  });
}

/** Publish one live frame for a collab-scene node (lossy, best-effort). */
export function publishNodeStream(
  nodeId: string,
  kind: string,
  payload: Record<string, unknown>
): void {
  if (!_col) return;
  const id = nodeStreamId(nodeId, kind);
  const frame: StreamFrame = { id, kind, payload };
  if (_col.get(id)) _col.set(id, '', frame, { channel: STREAM });
  else
    _col.create(frame, {
      parent: { rtype: 'scene_node', id: nodeId },
      channel: STREAM,
      quiet: true,
    });
  _sentAt.set(id, Date.now());
  _sweep ??= setInterval(endIdleStreams, STREAM_IDLE_MS).unref();
}

function endIdleStreams(): void {
  const before = Date.now() - STREAM_IDLE_MS;
  for (const [id, at] of _sentAt) {
    if (at > before) continue;
    _sentAt.delete(id);
    _col?.cancelPreview(id);
  }
  if (_sentAt.size || !_sweep) return;
  clearInterval(_sweep);
  _sweep = null;
}

/** Test seam — the next init rebuilds against a fresh peer. */
export function resetMeshStreams(): void {
  _col = null;
  _sentAt.clear();
  if (_sweep) clearInterval(_sweep);
  _sweep = null;
}

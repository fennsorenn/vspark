/**
 * Live node streams over the mesh (§9 streams step).
 *
 * Collab-scene pose/blendshape/IK/drag-preview frames ride a pure-stream
 * mesh collection (`node_stream`, preview channel only: lossy, unstamped,
 * unretained — never snapshotted or persisted). Frames are keyed by the
 * subject scene-node id, so the collab subscriptions (rooted at the scene,
 * over SCENE_TREE_TYPES, which lists node_stream) route them by node id with
 * zero extra wiring — and multi-hop topologies relay them exactly like
 * document ops.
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
 * targets. A drag preview is not in that set: it reaches every peer as
 * overlays on the `scene_node` collection's preview channel.
 *
 * The frontend tab subscriptions don't cover this rtype, so tabs never
 * receive these frames over /mesh (no double with the /ws broadcast).
 */
import type { Collection, MeshPeer } from '@fennsorenn/mesh';
import { CONTROL_CHANNEL } from './runtime.js';
import { collabSceneForNode } from '../multiplayer/collabScene.js';
import { sceneShareOfNode } from './mounts.js';

export { CONTROL_CHANNEL };

export const NODE_STREAM_RTYPE = 'node_stream';

interface StreamFrame {
  id: string; // subject scene-node id (replica key + containment hook)
  kind: string;
  payload: Record<string, unknown>;
  [k: string]: unknown;
}

let _col: Collection<StreamFrame> | null = null;

/** Register the stream collection + its receiver bridge. */
export function initMeshStreams(
  peer: MeshPeer,
  broadcast: (kind: string, payload: Record<string, unknown>) => void
): void {
  if (_col) return;
  // Server-to-server only: no `clients` grant, so tabs can't subscribe.
  _col = peer.collection<StreamFrame>(NODE_STREAM_RTYPE);
  _col.observe('**', (c) => {
    if (c.origin === peer.id || !c.doc) return; // our own publish — tabs got /ws
    // A node of a scene we share, or of a collab scene shared with us;
    // anything else (a placed object's node) is dropped here.
    if (!collabSceneForNode(c.id) && !sceneShareOfNode(peer, c.id)) return;
    broadcast(c.doc.kind, c.doc.payload);
  });
}

/** Publish one live frame for a collab-scene node (lossy, best-effort). */
export function publishNodeStream(
  nodeId: string,
  kind: string,
  payload: Record<string, unknown>
): void {
  _col?.set(nodeId, '', { id: nodeId, kind, payload }, { channel: 'preview' });
}

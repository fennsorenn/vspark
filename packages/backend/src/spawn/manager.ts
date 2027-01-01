/**
 * SpawnManager — spawned copies of a clip's owner, as `spawn` documents.
 *
 * `spawn_clip` calls `spawn(clipId)`. We write ONE runtime document
 * (@vspark/shared/spawn) naming the clip's owner as the copy's source, the clip
 * that runs on the copy, what the copy shows differently (always unhidden; a
 * scene node at its source's world pose, detached from its parent), and when it
 * starts and ends. Tabs expand it into the copy they draw and run the clip
 * against it; nothing else is written, so the copy follows every edit to its
 * source while it lives.
 *
 * A spawn ends — its document is removed — at `endsAt` (the clip lifecycle's
 * sweep; the earlier of the clip's end and the spawn's timeout), when its
 * clip's transport is stopped or its project switched off (`onClipStopped`),
 * on `stop`, or when its source, the source's scene or its clip is deleted.
 * The runtime channel is never persisted, so a restart clears every spawn this
 * server holds; a tab that stays open drops them when it resubscribes (see
 * spawn.md).
 *
 * See dev-notes/modules/spawn.md.
 */
import { randomUUID } from 'crypto';
import {
  SPAWN_ID_PREFIX,
  spawnEnded,
  spawnEndsAt,
  type SpawnDoc,
  type SpawnKind,
} from '@vspark/shared/spawn';
import { getMeshCollection, getMeshPeer } from '../mesh/index.js';
import { RUNTIME_CHANNEL, runtimeHome } from '../mesh/runtime.js';
import { spawnCollection } from '../mesh/spawns.js';
import { onClipStopped, onSweep } from '../track_clips/lifecycle.js';
import { runtimeOverrideManager } from '../runtime_overrides/manager.js';
import { nodeWorldTransform } from './worldTransform.js';
import { putDoc } from '../mesh/stored.js';

export type SpawnedKind = SpawnKind;

export interface SpawnRef {
  tmpNodeId: string;
  /** The spawn's id too: the clip that runs on the copy is its source's clip,
   *  and the spawn document is that run's transport. */
  tmpClipId: string;
  kind: SpawnedKind;
}

type Dto = Record<string, unknown>;

const OPTS = { channel: RUNTIME_CHANNEL } as const;

export class SpawnManager {
  private _unsubs: Array<() => void> = [];
  /** Spawns this server wrote. A collab peer's spawns arrive in the same
   *  collection; ending them is their author's business. */
  private readonly _mine = new Set<string>();

  init(): void {
    this.dispose();
    this._unsubs.push(onSweep((now) => this.sweep(now)));
    // Stopping the clip (or switching its project off) ends its spawns.
    this._unsubs.push(
      onClipStopped((clipId) => this._endWhere((s) => s.clip === clipId))
    );
    // Deleting a source (or its scene) ends its spawns, whoever deleted it;
    // so does deleting the clip that runs on the copy (it can never finish).
    for (const rtype of ['scene_node', 'compose_layer', 'track_clip']) {
      const col = getMeshCollection(rtype);
      if (!col) continue;
      this._unsubs.push(
        col.onCommitted((c) => {
          if (c.op === 'remove')
            this._endWhere(
              (s) => s.source === c.id || s.sceneId === c.id || s.clip === c.id
            );
        })
      );
    }
  }

  dispose(): void {
    for (const u of this._unsubs) u();
    this._unsubs = [];
  }

  /** Spawn a copy of the given clip's owner, playing the clip on it. With a
   *  timeout (seconds; missing or 0 = none) the spawn ends at the earlier of
   *  the clip's end and the timeout. Returns the SpawnRef payload (or null on
   *  lookup failure). */
  spawn(
    clipId: string,
    opts: { timeout?: number | null } = {}
  ): SpawnRef | null {
    const col = spawnCollection();
    if (!col) return null;
    const clip = getMeshCollection('track_clip')?.get(clipId);
    if (!clip) {
      console.warn(`[spawn] clip ${clipId} not found`);
      return null;
    }
    const kind: SpawnKind | null =
      typeof clip.ownerNodeId === 'string'
        ? 'scene_node'
        : typeof clip.ownerLayerId === 'string'
          ? 'compose_layer'
          : null;
    const source = (clip.ownerNodeId ?? clip.ownerLayerId) as string | null;
    if (!kind || !source) {
      console.warn(
        `[spawn] clip ${clipId} has no owner; cannot determine what to copy`
      );
      return null;
    }
    const placed =
      kind === 'scene_node'
        ? this._sceneNodeCopy(source)
        : this._composeLayerCopy(source);
    if (!placed) return null;

    const id = `${SPAWN_ID_PREFIX}${randomUUID()}`;
    const duration = typeof clip.duration === 'number' ? clip.duration : 0;
    const startedAt = Date.now();
    const loop = clip.loop === true;
    // A copy of another home's content (a mounted scene's clip) is a
    // writer-tree patch: it hangs off this server's home rather than the
    // source's scene, so this server decides and keeps it (mesh-home-tree.md
    // phase 6). Without a mesh peer it is treated as our own, as before.
    const peer = getMeshPeer();
    const home =
      peer && !peer.decider.isSelf(kind, placed.sceneId) ? runtimeHome() : null;
    const doc: SpawnDoc = {
      id,
      kind,
      source,
      clip: clipId,
      sceneId: placed.sceneId,
      overrides: placed.overrides,
      startedAt,
      // A looping clip without a timeout runs until it is stopped (spawn.md).
      endsAt: spawnEndsAt(startedAt, { duration, loop }, opts.timeout),
      loop,
      ...(home ? { home } : {}),
    };
    // `set_*_param` writes against the copy during the same event chain find
    // its scene without a database row.
    runtimeOverrideManager.registerTarget(id, placed.sceneId);
    this._mine.add(id);
    putDoc(col, doc, OPTS);
    return { tmpNodeId: id, tmpClipId: id, kind };
  }

  /** End one spawn now. Returns whether it was live. */
  stop(spawnId: string): boolean {
    if (!this._mine.has(spawnId)) return false;
    this._end(spawnId);
    return true;
  }

  /** End the spawns that have run past their `endsAt`. Returns their ids. */
  sweep(now = Date.now()): string[] {
    return this._endWhere((s) => spawnEnded(s, now));
  }

  private _endWhere(match: (s: SpawnDoc) => boolean): string[] {
    const col = spawnCollection();
    const ended: string[] = [];
    for (const id of [...this._mine]) {
      const doc = col?.get(id);
      if (!doc || match(doc)) {
        this._end(id, doc);
        ended.push(id);
      }
    }
    return ended;
  }

  private _end(id: string, doc = spawnCollection()?.get(id)): void {
    this._mine.delete(id);
    // Overrides on the copy go with it, so a late joiner is not handed state
    // for an entity that no longer exists.
    if (doc) runtimeOverrideManager.clearAllForTarget(doc.kind, id);
    const col = spawnCollection();
    if (col?.get(id)) col.remove(id, OPTS);
  }

  /** A scene node's copy: unhidden, at the scene root, at the source's WORLD
   *  pose. Detaching it keeps it visible when its template's parent is hidden
   *  (a hidden group doesn't render its children); scene-node transforms are
   *  local, so the ancestors' translate/rotate/scale is baked in or a child's
   *  copy would land in the wrong place. Spatial fields only — opacity and
   *  shadow flags (also on components.transform) follow the source. */
  private _sceneNodeCopy(
    sourceId: string
  ): { overrides: Dto; sceneId: string } | null {
    const src = getMeshCollection('scene_node')?.get(sourceId);
    if (!src || typeof src.rootSceneNodeId !== 'string') {
      console.warn(`[spawn] scene_node ${sourceId} not found`);
      return null;
    }
    const w = nodeWorldTransform(sourceId);
    return {
      sceneId: src.rootSceneNodeId,
      overrides: {
        // Templates are typically hidden so they don't render alongside
        // their spawns.
        hidden: false,
        parentId: null,
        boneAttachment: null,
        components: {
          transform: {
            x: w.x,
            y: w.y,
            z: w.z,
            rx: w.rx,
            ry: w.ry,
            rz: w.rz,
            sx: w.sx,
            sy: w.sy,
            sz: w.sz,
          },
        },
      },
    };
  }

  /** A compose layer's copy: visible, where its source is (same parent, same
   *  place in the stack). */
  private _composeLayerCopy(
    sourceId: string
  ): { overrides: Dto; sceneId: string } | null {
    const src = getMeshCollection('compose_layer')?.get(sourceId);
    if (!src) {
      console.warn(`[spawn] compose_layer ${sourceId} not found`);
      return null;
    }
    // A layer belongs to its compose scene; a compose scene is its own root.
    const sceneId =
      src.kind === 'compose_scene' ? sourceId : src.rootComposeSceneId;
    if (typeof sceneId !== 'string' || !sceneId) {
      console.warn(`[spawn] compose_layer ${sourceId} is in no compose scene`);
      return null;
    }
    return { sceneId, overrides: { visible: true } };
  }
}

export const spawnManager = new SpawnManager();

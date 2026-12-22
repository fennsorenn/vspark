import { SignalNode } from '@vspark/shared/signal';
import { Node, type Emitter } from '@vspark/shared/node';
import { eventIn, valueIn, eventOut } from '@vspark/shared/node_decorators';
import type { SignalTypeMap } from '@vspark/shared/signal';
import { spawnManager } from '../../spawn/manager.js';

interface SpawnClipConfig {
  clipId?: string;
  timeout?: number | string | null;
}

/** Seconds, or undefined for none (empty, 0, negative or not a number). */
function timeoutSeconds(v: unknown): number | undefined {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : undefined;
}

/**
 * Copy-and-play.
 *
 * Writes a `spawn` document (spawn/manager.ts): a copy of the clip's owner
 * entity (scene node or compose layer) that every tab draws, with the clip
 * running on it. The copy is removed when the clip ends, after `timeout`
 * seconds if that comes first (empty or 0: no timeout), when the clip is
 * stopped, or when its project is switched off. Nothing touches SQLite.
 *
 * Emits a `spawned` event carrying the `SpawnRef` (tmpNodeId — the copy's id —
 * tmpClipId, kind) so downstream `set_*_param` nodes can address the copy
 * during its lifetime.
 *
 * See dev-notes/modules/spawn.md.
 */
@SignalNode({
  label: 'Spawn Clip',
  description:
    'Shows a copy of the clip’s owner entity and plays the clip on the copy. The copy is removed when the clip ends, after the optional timeout (seconds), when the clip is stopped, or when the project is switched off.',
  tags: ['clips'],
  color: '#c97a3a',
})
export class SpawnClip extends Node {
  static readonly kind = 'spawn_clip';

  @valueIn('clipId', 'String') clipId!: () => string | undefined;
  /** Seconds; empty or 0 means no timeout. */
  @valueIn('timeout', 'Float') timeout!: () => number | undefined;

  @eventOut('spawned', 'SpawnRef') spawned!: Emitter<SignalTypeMap['SpawnRef']>;

  @eventIn('fire', 'Trigger')
  onFire(): void {
    const cfg = (this.config ?? {}) as SpawnClipConfig;
    const clipId = this.clipId() || cfg.clipId;
    if (!clipId) return;
    const timeout = timeoutSeconds(this.timeout() ?? cfg.timeout);
    const ref =
      timeout === undefined
        ? spawnManager.spawn(clipId)
        : spawnManager.spawn(clipId, { timeout });
    if (!ref) return;
    this.spawned.emit(ref);
  }
}

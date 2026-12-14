/**
 * Fast-forwarding VRM spring bones (hair, clothes) so they don't visibly fall
 * and swing into place: when a model appears, when its first pose source
 * (animation or tracking) takes over, and when the avatar jumps (teleport,
 * a large transform change).
 */

/** Simulated time per settle, s — long enough for typical hair to come to rest. */
export const SETTLE_SECONDS = 2;
/** Fixed step of the fast-forward, s. */
export const SETTLE_STEP = 1 / 60;
/** A per-frame move of the model's root above this many metres counts as a jump. */
export const JUMP_DISTANCE = 0.5;
/** How long after a load the first pose source still triggers a settle, s.
 *  Later (tracking starting minutes after load) the hair is already moving
 *  naturally and a sudden settle would be a visible snap. */
export const POSE_WAIT = 3;

export interface SpringBones {
  reset(): void;
  update(delta: number): void;
}

/**
 * Run `seconds` of spring-bone physics now, in fixed steps, against the pose
 * the bones hold this frame. With `reset`, the joints first return to their
 * rest state — after a jump, so the tails don't whip across the distance.
 */
export function settleSpringBones(
  bones: SpringBones,
  { reset = false, seconds = SETTLE_SECONDS } = {}
): void {
  if (reset) bones.reset();
  const steps = Math.max(1, Math.round(seconds / SETTLE_STEP));
  for (let i = 0; i < steps; i++) bones.update(SETTLE_STEP);
}

type Vec3 = { x: number; y: number; z: number };

/** Did the root move further than {@link JUMP_DISTANCE} since last frame? */
export function isJump(prev: Vec3 | null, cur: Vec3): boolean {
  if (!prev) return false;
  const dx = cur.x - prev.x;
  const dy = cur.y - prev.y;
  const dz = cur.z - prev.z;
  return dx * dx + dy * dy + dz * dz > JUMP_DISTANCE * JUMP_DISTANCE;
}

/** Per-avatar settle bookkeeping, read once per frame (see {@link next}). */
export class SpringSettler {
  private pending: 'load' | 'resume' | null = null;
  private poseSettled = false;
  private sinceLoad = 0;
  private prev: Vec3 | null = null;

  /** A model was (re)loaded: settle on its first frame. */
  loaded(): void {
    this.pending = 'load';
    this.poseSettled = false;
    this.sinceLoad = 0;
    this.prev = null;
  }

  /** The page is back from a frame-rate rest (off-air cap lifted,
   *  frameBudget.ts): settle on the next frame instead of taking the whole
   *  rest as one physics step. A pending load settle covers it already. */
  resumed(): void {
    this.pending ??= 'resume';
  }

  /**
   * What to do this frame instead of the normal `update(delta)`:
   * `null` — update normally; otherwise settle (with `reset` after a jump).
   * `posed` — a pose source (animation or tracking) drives the model now;
   * `delta` — this frame's time, s.
   */
  next(root: Vec3, posed: boolean, delta: number): { reset: boolean } | null {
    this.sinceLoad += delta;
    const jumped = isJump(this.prev, root);
    this.prev = { x: root.x, y: root.y, z: root.z };
    if (jumped) {
      if (this.pending === 'resume') this.pending = null;
      return { reset: true };
    }
    if (this.pending === 'resume') {
      this.pending = null;
      return { reset: false };
    }
    if (this.pending === 'load') {
      this.pending = null;
      if (posed) this.poseSettled = true;
      return { reset: false };
    }
    if (posed && !this.poseSettled && this.sinceLoad <= POSE_WAIT) {
      // The first animation / tracking pose replaced the rest pose the load
      // settle ran against: settle again for it.
      this.poseSettled = true;
      return { reset: false };
    }
    return null;
  }
}

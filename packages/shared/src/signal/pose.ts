/** Pose payloads carried on signal ports: raw and normalized bone rotations,
 *  blendshapes, interceptor frames and the broadcast `PoseFrame`.
 *  Re-exported from `signal.ts`. */
import type { VRMBoneName } from './bones.js';
import { Quaternion } from './quaternion.js';

// ──────────────────────────────────────────────────────────────────────────────
// BoneRotations — raw VMC input, keyed by source app bone name
// ──────────────────────────────────────────────────────────────────────────────

export class BoneRotations {
  private readonly _bones: Map<string, Quaternion>;

  constructor(entries: Iterable<readonly [string, Quaternion]> = []) {
    this._bones = new Map(entries);
  }

  static fromRecord(
    rec: Record<string, readonly [number, number, number, number]>
  ): BoneRotations {
    return new BoneRotations(
      Object.entries(rec).map(([k, v]) => [k, Quaternion.fromArray(v)] as const)
    );
  }

  get(bone: string): Quaternion | undefined {
    return this._bones.get(bone);
  }
  has(bone: string): boolean {
    return this._bones.has(bone);
  }
  get size(): number {
    return this._bones.size;
  }
  entries(): IterableIterator<[string, Quaternion]> {
    return this._bones.entries();
  }
  keys(): IterableIterator<string> {
    return this._bones.keys();
  }

  map(fn: (q: Quaternion, bone: string) => Quaternion): BoneRotations {
    return new BoneRotations(
      Array.from(this._bones.entries()).map(([b, q]) => [b, fn(q, b)] as const)
    );
  }

  filter(fn: (bone: string, q: Quaternion) => boolean): BoneRotations {
    return new BoneRotations(
      Array.from(this._bones.entries()).filter(([b, q]) => fn(b, q))
    );
  }

  toRecord(): Record<string, [number, number, number, number]> {
    const out: Record<string, [number, number, number, number]> = {};
    for (const [b, q] of this._bones) out[b] = q.toArray();
    return out;
  }
}

// ──────────────────────────────────────────────────────────────────────────────
// NormalizedPose — VRM-mapped, coordinate-corrected bone rotations
// ──────────────────────────────────────────────────────────────────────────────

/** A bone translation offset, `[x, y, z]`, as a fraction of the avatar's hip height. */
export type BoneOffset = readonly [number, number, number];

export class NormalizedPose {
  private readonly _bones: Map<VRMBoneName, Quaternion>;
  /**
   * Optional per-bone TRANSLATION, carried alongside the rotations.
   *
   * The pose pipeline is rotation-first and every mapper, calibration and merge
   * step only ever touches `_bones`; offsets ride along untouched through `map`
   * and `with` so none of them had to learn about translation. Currently only the
   * hips are ever offset (by the stylizer's body-shift channels), and the unit is
   * deliberately RELATIVE — a fraction of the avatar's own hip height — so a rig
   * authored on one model reads the same on a taller or shorter one.
   */
  private readonly _offsets: Map<VRMBoneName, BoneOffset>;

  constructor(
    entries: Iterable<readonly [VRMBoneName, Quaternion]> = [],
    offsets: Iterable<readonly [VRMBoneName, BoneOffset]> = []
  ) {
    this._bones = new Map(entries);
    this._offsets = new Map(offsets);
  }

  /** This bone's translation offset, if the pose carries one. */
  offset(bone: VRMBoneName): BoneOffset | undefined {
    return this._offsets.get(bone);
  }
  offsetEntries(): IterableIterator<[VRMBoneName, BoneOffset]> {
    return this._offsets.entries();
  }
  get offsetCount(): number {
    return this._offsets.size;
  }

  /** Copy with one bone's translation offset set (rotations untouched). */
  withOffset(bone: VRMBoneName, value: BoneOffset): NormalizedPose {
    const next = new Map(this._offsets);
    next.set(bone, value);
    return new NormalizedPose(this._bones, next);
  }

  /** Wire form for the offsets. Empty when the pose is rotation-only. */
  offsetsToRecord(): Record<string, [number, number, number]> {
    const out: Record<string, [number, number, number]> = {};
    for (const [b, v] of this._offsets) out[b] = [v[0], v[1], v[2]];
    return out;
  }

  get(bone: VRMBoneName): Quaternion | undefined {
    return this._bones.get(bone);
  }
  has(bone: VRMBoneName): boolean {
    return this._bones.has(bone);
  }
  get size(): number {
    return this._bones.size;
  }
  entries(): IterableIterator<[VRMBoneName, Quaternion]> {
    return this._bones.entries();
  }
  keys(): IterableIterator<VRMBoneName> {
    return this._bones.keys();
  }

  with(bone: VRMBoneName, q: Quaternion): NormalizedPose {
    const next = new Map(this._bones);
    next.set(bone, q);
    return new NormalizedPose(next, this._offsets);
  }

  map(fn: (q: Quaternion, bone: VRMBoneName) => Quaternion): NormalizedPose {
    return new NormalizedPose(
      Array.from(this._bones.entries()).map(([b, q]) => [b, fn(q, b)] as const),
      this._offsets
    );
  }

  toRecord(): Record<string, [number, number, number, number]> {
    const out: Record<string, [number, number, number, number]> = {};
    for (const [b, q] of this._bones) out[b] = q.toArray();
    return out;
  }
}

// ──────────────────────────────────────────────────────────────────────────────
// Blendshapes — VRM expression weights, clamped to [0, 1]
// ──────────────────────────────────────────────────────────────────────────────

export class Blendshapes {
  private readonly _values: Map<string, number>;

  constructor(entries: Iterable<readonly [string, number]> = []) {
    this._values = new Map(entries);
  }

  static fromRecord(rec: Record<string, number>): Blendshapes {
    return new Blendshapes(Object.entries(rec));
  }

  get(name: string): number {
    return this._values.get(name) ?? 0;
  }
  has(name: string): boolean {
    return this._values.has(name);
  }
  get size(): number {
    return this._values.size;
  }
  entries(): IterableIterator<[string, number]> {
    return this._values.entries();
  }

  with(name: string, value: number): Blendshapes {
    const next = new Map(this._values);
    next.set(name, Math.max(0, Math.min(1, value)));
    return new Blendshapes(next);
  }

  map(fn: (value: number, name: string) => number): Blendshapes {
    return new Blendshapes(
      Array.from(this._values.entries()).map(([n, v]) => [n, fn(v, n)] as const)
    );
  }

  toRecord(): Record<string, number> {
    return Object.fromEntries(this._values);
  }
}

// ──────────────────────────────────────────────────────────────────────────────
// InterceptorFrame — opaque token passed through the pose interceptor chain
// ──────────────────────────────────────────────────────────────────────────────

export interface InterceptorFrame {
  /** Scene node the broadcast is addressed to. */
  readonly nodeId: string;
  /** Pose at the point this interceptor was invoked. */
  readonly pose: NormalizedPose;
  /** Priority of the on_pose_broadcast node that produced this frame. */
  readonly priority: number;
}

/**
 * The blendshape counterpart of `InterceptorFrame` — passed through the
 * blendshape interceptor chain (see the Expression Limits behavior). Kept as a
 * separate type (rather than widening `InterceptorFrame`) so a pose frame can
 * never be wired into a blendshape terminal.
 */
export interface BlendshapeInterceptorFrame {
  /** Scene node the broadcast is addressed to. */
  readonly nodeId: string;
  /** Blendshapes at the point this interceptor was invoked. */
  readonly blendshapes: Blendshapes;
  /** Priority of the on_blendshapes_broadcast node that produced this frame. */
  readonly priority: number;
}

// ──────────────────────────────────────────────────────────────────────────────
// PoseFrame — fully assembled frame, wire format for server → client broadcast
// ──────────────────────────────────────────────────────────────────────────────

export class PoseFrame {
  constructor(
    public readonly behaviorId: string,
    public readonly pose: NormalizedPose,
    public readonly blendshapes: Blendshapes,
    public readonly timestamp: number
  ) {}

  toWire(): {
    bones: Record<string, [number, number, number, number]>;
    blendshapes: Record<string, number>;
    offsets?: Record<string, [number, number, number]>;
  } {
    return {
      bones: this.pose.toRecord(),
      blendshapes: this.blendshapes.toRecord(),
      // Omitted entirely for rotation-only poses, which is nearly all of them.
      ...(this.pose.offsetCount > 0
        ? { offsets: this.pose.offsetsToRecord() }
        : {}),
    };
  }
}

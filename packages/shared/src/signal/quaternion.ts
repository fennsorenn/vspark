/** Immutable unit quaternion. Re-exported from `signal.ts`. */

// ──────────────────────────────────────────────────────────────────────────────
// Quaternion — immutable unit quaternion with full algebra
// ──────────────────────────────────────────────────────────────────────────────

export class Quaternion {
  constructor(
    public readonly x: number,
    public readonly y: number,
    public readonly z: number,
    public readonly w: number
  ) {}

  static readonly IDENTITY = new Quaternion(0, 0, 0, 1);

  static fromArray(a: readonly [number, number, number, number]): Quaternion {
    return new Quaternion(a[0], a[1], a[2], a[3]);
  }

  toArray(): [number, number, number, number] {
    return [this.x, this.y, this.z, this.w];
  }

  get magnitudeSquared(): number {
    return (
      this.x * this.x + this.y * this.y + this.z * this.z + this.w * this.w
    );
  }

  get isValid(): boolean {
    return this.magnitudeSquared > 1e-9;
  }

  normalize(): Quaternion {
    const len = Math.sqrt(this.magnitudeSquared);
    if (len < 1e-9) return Quaternion.IDENTITY;
    return new Quaternion(
      this.x / len,
      this.y / len,
      this.z / len,
      this.w / len
    );
  }

  invert(): Quaternion {
    const m2 = this.magnitudeSquared;
    if (m2 < 1e-9) return Quaternion.IDENTITY;
    const s = 1 / m2;
    return new Quaternion(-this.x * s, -this.y * s, -this.z * s, this.w * s);
  }

  multiply(rhs: Quaternion): Quaternion {
    const { x: ax, y: ay, z: az, w: aw } = this;
    const { x: bx, y: by, z: bz, w: bw } = rhs;
    return new Quaternion(
      aw * bx + ax * bw + ay * bz - az * by,
      aw * by - ax * bz + ay * bw + az * bx,
      aw * bz + ax * by - ay * bx + az * bw,
      aw * bw - ax * bx - ay * by - az * bz
    );
  }

  premultiply(lhs: Quaternion): Quaternion {
    return lhs.multiply(this);
  }

  /**
   * Spherical linear interpolation towards `to` by `t` (clamped to [0, 1]),
   * along the shortest arc. Falls back to a normalized lerp when the two
   * rotations are nearly parallel (where the sine denominator is unstable).
   */
  slerp(to: Quaternion, t: number): Quaternion {
    const k = t <= 0 ? 0 : t >= 1 ? 1 : t;
    if (k === 0) return this;
    if (k === 1) return to;

    const a = this.normalize();
    let b = to.normalize();
    let dot = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
    // Shortest arc: flip the destination when the rotations point apart.
    if (dot < 0) {
      b = new Quaternion(-b.x, -b.y, -b.z, -b.w);
      dot = -dot;
    }

    if (dot > 0.9995) {
      // Nearly parallel — lerp + renormalize (slerp's denominator → 0 here).
      return new Quaternion(
        a.x + (b.x - a.x) * k,
        a.y + (b.y - a.y) * k,
        a.z + (b.z - a.z) * k,
        a.w + (b.w - a.w) * k
      ).normalize();
    }

    const theta = Math.acos(dot);
    const sinTheta = Math.sin(theta);
    const wa = Math.sin((1 - k) * theta) / sinTheta;
    const wb = Math.sin(k * theta) / sinTheta;
    return new Quaternion(
      a.x * wa + b.x * wb,
      a.y * wa + b.y * wb,
      a.z * wa + b.z * wb,
      a.w * wa + b.w * wb
    );
  }

  /**
   * Build a unit quaternion from intrinsic ZYX Euler angles (radians):
   * Rz(roll) · Ry(yaw) · Rx(pitch). pitch = X axis, yaw = Y axis, roll = Z axis.
   * Matches the `euler_to_quaternion` signal node convention; `toEuler` is its inverse.
   */
  static fromEuler(pitch: number, yaw: number, roll: number): Quaternion {
    const cx = Math.cos(pitch / 2),
      sx = Math.sin(pitch / 2);
    const cy = Math.cos(yaw / 2),
      sy = Math.sin(yaw / 2);
    const cz = Math.cos(roll / 2),
      sz = Math.sin(roll / 2);
    return new Quaternion(
      sx * cy * cz - cx * sy * sz,
      cx * sy * cz + sx * cy * sz,
      cx * cy * sz - sx * sy * cz,
      cx * cy * cz + sx * sy * sz
    ).normalize();
  }

  /**
   * Decompose into intrinsic ZYX Euler angles (radians), the inverse of `fromEuler`.
   * Returns `{ pitch, yaw, roll }` (X, Y, Z). Near the yaw = ±90° singularity
   * (gimbal lock) the roll/pitch split is ambiguous; this collapses the coupled
   * rotation onto `roll` and returns `pitch = 0` — acceptable for manual calibration.
   */
  toEuler(): { pitch: number; yaw: number; roll: number } {
    const { x, y, z, w } = this.normalize();
    const sinYaw = 2 * (w * y - x * z);
    if (Math.abs(sinYaw) > 0.99999) {
      // Gimbal lock: yaw at ±90°, pitch and roll are coupled.
      return {
        pitch: 0,
        yaw: Math.sign(sinYaw) * (Math.PI / 2),
        roll: Math.atan2(2 * (x * y - w * z), 1 - 2 * (x * x + z * z)),
      };
    }
    return {
      pitch: Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)),
      yaw: Math.asin(sinYaw),
      roll: Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)),
    };
  }
}

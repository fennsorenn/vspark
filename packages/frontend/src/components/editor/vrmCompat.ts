/**
 * VRM 0.x compatibility for poses.
 *
 * Every pose producer (VMC, iFacialMocap, MediaPipe, behaviors) emits
 * normalized bone rotations in the VRM 1.0 convention, where the model faces
 * +Z. A VRM 0.x model faces −Z, so its normalized bone frames are the VRM 1.0
 * ones turned 180° about Y: the same rotation reads with X and Z negated
 * (the conversion three-vrm's own examples apply). Without it a VRM 0.x head
 * nods and tilts the wrong way. The scene-level facing (`faceCameraYaw`) only
 * turns the model to the camera; it does not change the bone frames.
 */

/** True for a VRM 0.x model (three-vrm's `meta.metaVersion === '0'`). */
export function isVrm0(
  vrm: { meta?: { metaVersion?: string } | null } | null | undefined
): boolean {
  return vrm?.meta?.metaVersion === '0';
}

/** A VRM 1.0 normalized rotation, as the same rotation on a VRM 0.x model. */
export function vrm0Rotation(
  q: readonly [number, number, number, number]
): [number, number, number, number] {
  return [-q[0], q[1], -q[2], q[3]];
}

/** A model-space offset (e.g. a hips shift), mirrored for a VRM 0.x model. */
export function vrm0Offset(
  v: readonly [number, number, number]
): [number, number, number] {
  return [-v[0], v[1], -v[2]];
}

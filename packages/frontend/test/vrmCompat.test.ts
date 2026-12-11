/**
 * VRM 0.x pose conversion: the same rotation expressed in a frame turned 180°
 * about Y (a VRM 0.x model faces −Z, producers assume +Z). Pitch and roll flip;
 * yaw about the vertical axis is unchanged.
 */
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  isVrm0,
  vrm0Offset,
  vrm0Rotation,
} from '../src/components/editor/vrmCompat';

const close = (a: number[], b: number[]) =>
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 6));

describe('vrmCompat', () => {
  it('detects VRM 0.x by metaVersion', () => {
    expect(isVrm0({ meta: { metaVersion: '0' } })).toBe(true);
    expect(isVrm0({ meta: { metaVersion: '1' } })).toBe(false);
    expect(isVrm0(null)).toBe(false);
  });

  it('equals the rotation seen from a frame turned 180° about Y', () => {
    const q = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(0.3, -0.5, 0.7, 'XYZ')
    );
    const ry = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      Math.PI
    );
    const expected = ry.clone().multiply(q).multiply(ry.clone().invert());
    close(vrm0Rotation([q.x, q.y, q.z, q.w]), [
      expected.x,
      expected.y,
      expected.z,
      expected.w,
    ]);
  });

  it('flips a nod, keeps a turn', () => {
    const nod = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(1, 0, 0),
      0.4
    );
    const turn = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      0.4
    );
    close(vrm0Rotation([nod.x, nod.y, nod.z, nod.w]), [-nod.x, 0, 0, nod.w]);
    close(vrm0Rotation([turn.x, turn.y, turn.z, turn.w]), [
      0,
      turn.y,
      0,
      turn.w,
    ]);
    expect(vrm0Offset([1, 2, 3])).toEqual([-1, 2, -3]);
  });
});

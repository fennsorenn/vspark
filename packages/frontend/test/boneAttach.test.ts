/**
 * Props attached to an avatar bone: hiding the prop (its wrapper group) hides
 * it under the bone, and detaching returns it to where it was mounted — not to
 * the scene root, which left deleted props behind in the scene.
 */
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  attachToBone,
  detachFromBone,
  syncBoneAttachmentVisibility,
} from '../src/components/editor/boneAttach';

function setup() {
  const scene = new THREE.Scene();
  const wrapper = new THREE.Group(); // <group visible={…}> of the prop node
  const group = new THREE.Group(); // the prop's registered group
  const bone = new THREE.Bone();
  scene.add(wrapper, bone);
  wrapper.add(group);
  return { scene, wrapper, group, bone };
}

describe('bone attachment', () => {
  it('follows the bone and keeps the local transform', () => {
    const { group, bone } = setup();
    group.position.set(1, 2, 3);
    const a = attachToBone(group, bone);
    expect(group.parent).toBe(a.holder);
    expect(a.holder.parent).toBe(bone);
    expect(group.position.toArray()).toEqual([1, 2, 3]);
  });

  it('hides with its wrapper or a hidden ancestor', () => {
    const { scene, wrapper, group, bone } = setup();
    const a = attachToBone(group, bone);
    syncBoneAttachmentVisibility(a);
    expect(a.holder.visible).toBe(true);
    wrapper.visible = false;
    syncBoneAttachmentVisibility(a);
    expect(a.holder.visible).toBe(false);
    wrapper.visible = true;
    scene.visible = false;
    syncBoneAttachmentVisibility(a);
    expect(a.holder.visible).toBe(false);
  });

  it('detaches back to its wrapper, never to the scene root', () => {
    const { scene, wrapper, group, bone } = setup();
    const a = attachToBone(group, bone);
    detachFromBone(a);
    expect(group.parent).toBe(wrapper);
    expect(bone.children).toHaveLength(0);
    expect(scene.children).not.toContain(group);
  });

  it('a deleted prop stays out of the scene', () => {
    const { scene, wrapper, group, bone } = setup();
    const a = attachToBone(group, bone);
    scene.remove(wrapper); // the node unmounts: its wrapper leaves the scene
    detachFromBone(a);
    let inScene = false;
    scene.traverse((o) => {
      if (o === group) inScene = true;
    });
    expect(inScene).toBe(false);
  });
});

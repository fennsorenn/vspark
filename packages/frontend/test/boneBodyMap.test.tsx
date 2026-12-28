/**
 * The body map (BoneBodyMap.tsx), the "Attached to" row in Properties
 * (AttachedToRow.tsx) and the re-attach helpers behind it (boneReattach.ts).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as THREE from 'three';
import {
  renderWithProviders,
  fireEvent,
  createEvent,
  waitFor,
} from './helpers/render';
import { useEditorStore } from '../src/store/editorStore';
import type { StageObject } from '../src/store/editorStore';
import { seedEditor } from './helpers/mesh';

const viewportMock = vi.hoisted(() => ({
  groups: new Map<string, unknown>(),
}));
vi.mock('../src/components/editor/Viewport', () => ({
  getNodeGroup: (id: string) => viewportMock.groups.get(id) ?? null,
}));
const commitNodePatch = vi.hoisted(() => vi.fn());
vi.mock('../src/mesh/writes', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/mesh/writes')>()),
  commitNodePatch,
}));
vi.mock('../src/help/HelpButton', () => ({
  HelpButton: () => <span data-testid="mock-help-button" />,
}));

import {
  BoneBodyMap,
  nearestBodyMapBone,
  searchBones,
} from '../src/components/editor/BoneBodyMap';
import { AttachedToRow } from '../src/components/editor/properties/AttachedToRow';
import {
  detachFromBoneKeepPlace,
  reattachToBone,
} from '../src/components/editor/boneReattach';

function node(o: Partial<StageObject>): StageObject {
  return {
    id: 'n',
    rootSceneNodeId: 'scene-1',
    projectId: 'proj-1',
    parentId: null,
    name: 'N',
    kind: 'prop',
    components: {},
    ...o,
  };
}

beforeEach(() => {
  viewportMock.groups.clear();
  commitNodePatch.mockClear();
  useEditorStore.setState({
    hoveredBoneName: null,
    hoveredBoneNodeId: null,
    bodyMapNodeId: null,
  });
});

describe('body map helpers', () => {
  it('finds the dot under a point, among the bones the avatar has', () => {
    const all = new Set(['head', 'neck', 'leftHand']);
    expect(nearestBodyMapBone(75, 24, all)).toBe('head');
    expect(nearestBodyMapBone(124, 132, all)).toBe('leftHand');
    // Far from every dot.
    expect(nearestBodyMapBone(5, 5, all)).toBeNull();
    // The rig has no head: the head dot doesn't count.
    expect(nearestBodyMapBone(75, 24, new Set(['neck']))).toBeNull();
  });

  it('searches bones by every word, by label or by rig name', () => {
    const bones = ['head', 'leftHand', 'leftIndexProximal', 'rightHand'];
    const label = (b: string) =>
      ({
        head: 'Head',
        leftHand: 'Left hand',
        leftIndexProximal: 'Left index finger (base)',
        rightHand: 'Right hand',
      })[b]!;
    expect(searchBones('', bones, label)).toEqual([]);
    expect(searchBones('left', bones, label)).toEqual([
      'leftHand',
      'leftIndexProximal',
    ]);
    expect(searchBones('index left', bones, label)).toEqual([
      'leftIndexProximal',
    ]);
    expect(searchBones('righthand', bones, label)).toEqual(['rightHand']);
  });
});

describe('BoneBodyMap', () => {
  it('pick mode: a dot per bone, click or search to pick', () => {
    const onPick = vi.fn();
    const { container } = renderWithProviders(
      <BoneBodyMap
        avatarId="av"
        bones={['head', 'leftHand', 'leftIndexProximal']}
        mode="pick"
        current="head"
        onPick={onPick}
        onClose={() => {}}
      />
    );
    // Fingers have no dot.
    expect(container.querySelectorAll('.vs-bone-dot')).toHaveLength(2);
    expect(useEditorStore.getState().bodyMapNodeId).toBe('av');
    const hand = container.querySelector(
      'button[aria-label="Left hand"]'
    ) as HTMLButtonElement;
    fireEvent.mouseEnter(hand);
    expect(useEditorStore.getState().hoveredBoneName).toBe('leftHand');
    expect(useEditorStore.getState().hoveredBoneNodeId).toBe('av');
    fireEvent.click(hand);
    expect(onPick).toHaveBeenLastCalledWith('leftHand');

    const search = container.querySelector(
      '.vs-bone-search'
    ) as HTMLInputElement;
    fireEvent.change(search, { target: { value: 'index' } });
    const results = container.querySelectorAll('.vs-bone-search-result');
    expect(Array.from(results).map((r) => r.textContent)).toEqual([
      'Left index finger (base)',
    ]);
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onPick).toHaveBeenLastCalledWith('leftIndexProximal');
  });

  it('drop mode: the dot under the drag lights up and takes the drop', () => {
    const onDropBone = vi.fn();
    const { container, unmount } = renderWithProviders(
      <BoneBodyMap
        avatarId="av"
        bones={['head', 'hips']}
        mode="drop"
        onDropBone={onDropBone}
      />
    );
    // No search while dragging.
    expect(container.querySelector('.vs-bone-search')).toBeNull();
    const map = container.querySelector('.bbm-map') as HTMLElement;
    map.getBoundingClientRect = () =>
      ({ left: 100, top: 200, width: 150, height: 250 }) as DOMRect;
    // jsdom has no DragEvent: put the pointer on the event by hand.
    const at = (ev: Event) => {
      Object.defineProperty(ev, 'clientX', { value: 175 });
      Object.defineProperty(ev, 'clientY', { value: 224 });
      return ev;
    };
    const dataTransfer = { dropEffect: 'move' };
    fireEvent(map, at(createEvent.dragOver(map, { dataTransfer })));
    expect(container.textContent).toContain('Release to attach.');
    expect(useEditorStore.getState().hoveredBoneName).toBe('head');
    fireEvent(map, at(createEvent.drop(map, { dataTransfer })));
    expect(onDropBone).toHaveBeenCalledWith('head', expect.anything());
    expect(useEditorStore.getState().hoveredBoneName).toBeNull();
    unmount();
    expect(useEditorStore.getState().bodyMapNodeId).toBeNull();
  });
});

describe('Attached to (Properties)', () => {
  it('shows the bone, re-attaches through the map and detaches', async () => {
    const avatar = node({ id: 'av', name: 'Avatar', kind: 'avatar' });
    const ears = node({
      id: 'ears',
      name: 'Cat Ears',
      parentId: 'av',
      boneAttachment: 'head',
    });
    seedEditor({
      projectId: 'proj-1',
      nodes: [avatar, ears],
      vrmBonesByNode: { av: ['head', 'leftHand'] },
    });
    const { container } = renderWithProviders(<AttachedToRow node={ears} />);
    const btn = container.querySelector('.vs-attached-to') as HTMLElement;
    expect(btn.textContent).toBe('Head');
    fireEvent.click(btn);
    fireEvent.click(container.querySelector('button[aria-label="Left hand"]')!);
    await waitFor(() =>
      expect(commitNodePatch).toHaveBeenCalledWith('ears', {
        parentId: 'av',
        boneAttachment: 'leftHand',
      })
    );
    expect(container.querySelector('.vs-bone-map')).toBeNull();

    fireEvent.click(container.querySelector('.vs-attached-detach')!);
    await waitFor(() =>
      expect(commitNodePatch).toHaveBeenLastCalledWith('ears', {
        parentId: null,
        boneAttachment: null,
      })
    );
  });

  it('renders nothing for a node on no bone', () => {
    const { container } = renderWithProviders(
      <AttachedToRow node={node({ id: 'x' })} />
    );
    expect(container.querySelector('.vs-attached-to')).toBeNull();
  });
});

describe('boneReattach', () => {
  it('keeps the world placement when re-attaching and detaching', async () => {
    // A node drawn at world (1, 2, 3); the new bone sits at world (1, 1, 0).
    const scene = new THREE.Group();
    const obj = new THREE.Group();
    obj.position.set(1, 2, 3);
    scene.add(obj);
    const bone = new THREE.Object3D();
    bone.position.set(1, 1, 0);
    const avatarGroup = new THREE.Group();
    avatarGroup.add(bone);
    scene.add(avatarGroup);
    avatarGroup.userData.__vrm = {
      humanoid: { getRawBoneNode: (n: string) => (n === 'head' ? bone : null) },
    };
    viewportMock.groups.set('ears', obj);
    viewportMock.groups.set('av', avatarGroup);

    await reattachToBone('ears', 'av', 'head');
    const patch = commitNodePatch.mock.calls[0]![1];
    expect(patch.parentId).toBe('av');
    expect(patch.boneAttachment).toBe('head');
    const t = patch.components.transform;
    expect([t.x, t.y, t.z].map((v: number) => +v.toFixed(5))).toEqual([
      0, 1, 3,
    ]);

    await detachFromBoneKeepPlace('ears');
    const p2 = commitNodePatch.mock.calls[1]![1];
    expect(p2.parentId).toBeNull();
    const w = p2.components.transform;
    expect([w.x, w.y, w.z].map((v: number) => +v.toFixed(5))).toEqual([
      1, 2, 3,
    ]);
  });

  it('only moves the attachment when the node is not drawn', async () => {
    await reattachToBone('ears', 'av', 'head');
    expect(commitNodePatch).toHaveBeenCalledWith('ears', {
      parentId: 'av',
      boneAttachment: 'head',
    });
  });
});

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
  act,
} from './helpers/render';
import { useEditorStore } from '../src/store/editorStore';
import type { StageObject } from '../src/store/editorTypes';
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
  BACK_DWELL_MS,
  BoneBodyMap,
  DETAIL_DWELL_MS,
  boneLabel,
  boneSetOf,
  detailViewOf,
  dwellAt,
  nearestBodyMapBone,
  searchBones,
  useBoneLookup,
  viewOfBone,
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
        bones={boneSetOf(null, ['head', 'leftHand', 'leftIndexProximal'])!}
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
        bones={boneSetOf(null, ['head', 'hips'])!}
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

describe('body map views', () => {
  const fingers = [
    'leftHand',
    'leftThumbMetacarpal',
    'leftIndexProximal',
    'leftIndexDistal',
  ];

  it('opens a detail view only where the rig has more bones', () => {
    const all = new Set(['head', 'neck', 'leftEye', ...fingers, 'rightHand']);
    expect(detailViewOf('head', all)).toBe('head');
    expect(detailViewOf('leftHand', all)).toBe('leftHand');
    // No right-hand fingers; the neck alone doesn't make a head view.
    expect(detailViewOf('rightHand', all)).toBeNull();
    expect(detailViewOf('head', new Set(['head', 'neck']))).toBeNull();
    expect(detailViewOf('spine', all)).toBeNull();
  });

  it('dwell: head/hand dots switch views, the back arrow returns', () => {
    const all = new Set(['head', 'jaw', ...fingers]);
    expect(dwellAt('body', 75, 24, all)).toEqual({
      key: 'bone:head',
      to: 'head',
      delay: DETAIL_DWELL_MS,
    });
    expect(dwellAt('body', 126, 134, all)?.to).toBe('leftHand');
    // Off the dot's reach, or a dot with no detail view: nothing.
    expect(dwellAt('body', 75, 60, all)).toBeNull();
    expect(dwellAt('head', 10, 10, all)).toEqual({
      key: 'back:head',
      to: 'body',
      delay: BACK_DWELL_MS,
    });
    // In a detail view, only the arrow leads anywhere.
    expect(dwellAt('leftHand', 88, 204, all)).toBeNull();
    // The body view has no back arrow.
    expect(dwellAt('body', 10, 10, all)).toBeNull();
  });

  it('finds detail dots and the view a bone is on', () => {
    const all = new Set(fingers);
    expect(nearestBodyMapBone(62, 118, all, 'leftHand')).toBe(
      'leftIndexProximal'
    );
    // The right hand is the left hand's mirror image.
    expect(
      nearestBodyMapBone(
        150 - 62,
        118,
        new Set(['rightIndexProximal']),
        'rightHand'
      )
    ).toBe('rightIndexProximal');
    expect(viewOfBone('leftIndexDistal')).toBe('leftHand');
    expect(viewOfBone('rightEye')).toBe('head');
    expect(viewOfBone('head')).toBe('body');
    expect(viewOfBone('leftToes')).toBe('body');
  });

  it('pick mode: the magnifier opens the hand, the arrow goes back', () => {
    const onPick = vi.fn();
    const { container } = renderWithProviders(
      <BoneBodyMap
        avatarId="av"
        bones={boneSetOf(null, ['head', 'neck', ...fingers])!}
        mode="pick"
        onPick={onPick}
        onClose={() => {}}
      />
    );
    // Only the hand has fingers here: one magnifier.
    const zooms = container.querySelectorAll('.vs-bone-zoom');
    expect(zooms).toHaveLength(1);
    fireEvent.click(zooms[0]!);
    const labels = () =>
      Array.from(container.querySelectorAll('.vs-bone-dot')).map((d) =>
        d.getAttribute('aria-label')
      );
    expect(labels()).toEqual([
      'Left hand',
      'Left thumb (palm)',
      'Left index finger (base)',
      'Left index finger (tip)',
    ]);
    const tip = container.querySelector(
      'button[aria-label="Left index finger (tip)"]'
    )!;
    fireEvent.mouseEnter(tip);
    expect(useEditorStore.getState().hoveredBoneName).toBe('leftIndexDistal');
    fireEvent.click(tip);
    expect(onPick).toHaveBeenLastCalledWith('leftIndexDistal');
    fireEvent.click(container.querySelector('.vs-bone-map-back')!);
    expect(labels()).toContain('Head');
  });

  it('pick mode opens on the view of the current bone', () => {
    const { container } = renderWithProviders(
      <BoneBodyMap
        avatarId="av"
        bones={boneSetOf(null, ['head', ...fingers])!}
        mode="pick"
        current="leftIndexDistal"
        onClose={() => {}}
      />
    );
    expect(container.querySelector('.vs-bone-map-back')).not.toBeNull();
    expect(
      container.querySelector('.bbm-current')?.getAttribute('aria-label')
    ).toBe('Left index finger (tip)');
  });

  it('drop mode: holding on a hand opens it; drop on a finger; back', () => {
    vi.useFakeTimers();
    try {
      const onDropBone = vi.fn();
      const { container } = renderWithProviders(
        <BoneBodyMap
          avatarId="av"
          bones={boneSetOf(null, ['head', 'hips', ...fingers])!}
          mode="drop"
          onDropBone={onDropBone}
        />
      );
      const map = container.querySelector('.bbm-map') as HTMLElement;
      map.getBoundingClientRect = () =>
        ({ left: 0, top: 0, width: 150, height: 250 }) as DOMRect;
      const at = (ev: Event, x: number, y: number) => {
        Object.defineProperty(ev, 'clientX', { value: x });
        Object.defineProperty(ev, 'clientY', { value: y });
        return ev;
      };
      const dataTransfer = { dropEffect: 'move' };
      const over = (x: number, y: number) =>
        fireEvent(map, at(createEvent.dragOver(map, { dataTransfer }), x, y));
      // On the hand, but moving off it before the second is up: no switch.
      over(126, 134);
      act(() => vi.advanceTimersByTime(DETAIL_DWELL_MS - 100));
      over(75, 120);
      act(() => vi.advanceTimersByTime(500));
      expect(container.querySelector('.vs-bone-map-back')).toBeNull();
      // Held: the hand view opens.
      over(126, 134);
      over(127, 135); // still within reach: the wait goes on
      act(() => vi.advanceTimersByTime(DETAIL_DWELL_MS));
      expect(container.querySelector('.vs-bone-map-back')).not.toBeNull();
      // Drop on the index tip.
      over(58, 60);
      expect(useEditorStore.getState().hoveredBoneName).toBe('leftIndexDistal');
      fireEvent(map, at(createEvent.drop(map, { dataTransfer }), 58, 60));
      expect(onDropBone).toHaveBeenCalledWith(
        'leftIndexDistal',
        expect.anything()
      );
      // Held on the back arrow: back to the body.
      over(10, 10);
      act(() => vi.advanceTimersByTime(BACK_DWELL_MS));
      expect(container.querySelector('.vs-bone-map-back')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('All bones', () => {
  const skeleton = [
    { name: 'mixamorig:Hips', parent: -1, humanoid: 'hips' },
    { name: 'mixamorig:Head', parent: 0, humanoid: 'head' },
    { name: 'Ponytail', parent: 1, humanoid: null },
    { name: 'Joint', parent: 1, humanoid: null },
    { name: 'Joint', parent: 1, humanoid: null },
  ];

  it('boneSetOf: humanoid names, then raw refs of uniquely named bones', () => {
    expect(boneSetOf(skeleton, null)).toEqual({
      humanoid: ['hips', 'head'],
      skeleton,
      refs: ['hips', 'head', 'raw:Ponytail'],
    });
    // Before load: the asset's (VRM 0.x) names, as VRM 1.0.
    expect(boneSetOf(null, ['leftThumbIntermediate'])?.humanoid).toEqual([
      'leftThumbProximal',
    ]);
    expect(boneSetOf([], [])).toBeNull();
  });

  it('pick mode: a collapsed tree of every bone; click picks', () => {
    const onPick = vi.fn();
    const { container } = renderWithProviders(
      <BoneBodyMap
        avatarId="av"
        bones={boneSetOf(skeleton, null)!}
        mode="pick"
        onPick={onPick}
        onClose={() => {}}
      />
    );
    const toggle = container.querySelector(
      '.vs-bone-all-toggle'
    ) as HTMLElement;
    expect(toggle.textContent).toBe('All bones (5)');
    expect(container.querySelector('.vs-bone-all-row')).toBeNull();
    fireEvent.click(toggle);
    const rows = Array.from(container.querySelectorAll('.vs-bone-all-row'));
    expect(rows.map((r) => r.textContent)).toEqual([
      'mixamorig:HipsHips',
      'mixamorig:HeadHead',
      'Ponytail',
      'Joint',
      'Joint',
    ]);
    // Indented by depth.
    expect((rows[2] as HTMLElement).style.paddingLeft).toBe('26px');
    fireEvent.mouseEnter(rows[2]!);
    expect(useEditorStore.getState().hoveredBoneName).toBe('raw:Ponytail');
    fireEvent.click(rows[2]!);
    expect(onPick).toHaveBeenLastCalledWith('raw:Ponytail');
    // A humanoid bone is stored by its humanoid name.
    fireEvent.click(rows[1]!);
    expect(onPick).toHaveBeenLastCalledWith('head');
    // Same-named bones can't be chosen.
    expect(rows[3]!.tagName).toBe('DIV');
    fireEvent.click(rows[3]!);
    expect(onPick).toHaveBeenCalledTimes(2);

    // The search finds rig names too.
    const search = container.querySelector(
      '.vs-bone-search'
    ) as HTMLInputElement;
    fireEvent.change(search, { target: { value: 'pony' } });
    expect(
      Array.from(container.querySelectorAll('.vs-bone-search-result')).map(
        (r) => r.textContent
      )
    ).toEqual(['Ponytail']);
    fireEvent.change(search, { target: { value: 'mixamorig:head' } });
    expect(
      Array.from(container.querySelectorAll('.vs-bone-search-result')).map(
        (r) => r.textContent
      )
    ).toEqual(['Head']);
  });

  it('a rig with no humanoid bones gets the list only, in drop mode too', () => {
    const tail = [
      { name: 'Root', parent: -1, humanoid: null },
      { name: 'Tail_01', parent: 0, humanoid: null },
    ];
    const onDropBone = vi.fn();
    const { container } = renderWithProviders(
      <BoneBodyMap
        avatarId="m"
        bones={boneSetOf(tail, null)!}
        mode="drop"
        onDropBone={onDropBone}
      />
    );
    expect(container.querySelector('.bbm-map')).toBeNull();
    expect(container.querySelector('.vs-bone-all-toggle')).toBeNull();
    const row = container.querySelectorAll('.vs-bone-all-row')[1]!;
    const dataTransfer = { dropEffect: 'move' };
    fireEvent(row, createEvent.dragOver(row, { dataTransfer }));
    expect(useEditorStore.getState().hoveredBoneName).toBe('raw:Tail_01');
    fireEvent(row, createEvent.drop(row, { dataTransfer }));
    expect(onDropBone).toHaveBeenCalledWith('raw:Tail_01', expect.anything());
  });

  it('a humanoid rig in drop mode shows no list', () => {
    const { container } = renderWithProviders(
      <BoneBodyMap
        avatarId="av"
        bones={boneSetOf(skeleton, null)!}
        mode="drop"
      />
    );
    expect(container.querySelector('.bbm-tree')).toBeNull();
  });
});

describe('useBoneLookup', () => {
  it('prefers the loaded skeleton, for models too', () => {
    const skeleton = [
      { name: 'Root', parent: -1, humanoid: null },
      { name: 'Tail', parent: 0, humanoid: null },
    ];
    const model = node({ id: 'm', kind: 'model' });
    seedEditor({ projectId: 'proj-1', nodes: [model] });
    useEditorStore.setState({ skeletonByNode: { m: skeleton } });
    let got: ReturnType<ReturnType<typeof useBoneLookup>> = null;
    let again: typeof got = null;
    const Probe = () => {
      const lookup = useBoneLookup();
      got = lookup(model);
      again = lookup(model);
      return null;
    };
    renderWithProviders(<Probe />);
    expect(got).toEqual({
      humanoid: [],
      skeleton,
      refs: ['raw:Root', 'raw:Tail'],
    });
    // The same object while the bones don't change.
    expect(again).toBe(got);
    useEditorStore.setState({ skeletonByNode: {} });
  });

  it('labels a raw bone by its own name', () => {
    const t = ((k: string) => k) as unknown as Parameters<typeof boneLabel>[0];
    expect(boneLabel(t, 'raw:Tail_03')).toBe('Tail_03');
  });
});

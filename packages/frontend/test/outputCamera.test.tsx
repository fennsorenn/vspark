/**
 * Output cameras (camera_view layers and the single-camera viewer) render
 * through the camera's resolved world transform — track clip, graph override
 * and parent groups — like the editor's camera gizmo, and both routes share
 * one camera view (CameraCanvas). The camera's own visibility (hidden flag,
 * graph override, hidden ancestor) is for its editor gizmo only: outputs keep
 * rendering through it; hiding the layer blanks a camera_view.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  Children,
  isValidElement,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { Route, Routes, MemoryRouter } from 'react-router-dom';
import { render } from '@testing-library/react';
import { renderWithProviders } from './helpers/render';
import { MeshProvider } from '@fennsorenn/mesh-react';
import { seedEditor, testPeer } from './helpers/mesh';
import { useOverridesStore } from '../src/store/overridesStore';
import { type StageObject } from '../src/store/editorTypes';
import {
  getTransform,
  nodeWorldMatrix,
  nodeWorldMatrixNow,
  resolveTransform,
} from '../src/components/editor/nodeTransform';
import { computeSendTo3DPlacement } from '../src/components/editor/composeSendTo3D';
import {
  isMountedInTree,
  selectSceneNodes,
  viewCameraMount,
} from '../src/components/editor/sceneTreeMount';
import { FrameBudget } from '../src/components/frameBudget';
import { ComposeLayerStack } from '../src/components/editor/ComposeLayerStack';
import type { ComposeLayerRecord } from '../src/api/client';
import { RUNTIME } from '@vspark/shared/models';
import { putDoc } from './helpers/mesh';
import { asDoc } from '../../shared/test/helpers/docs';

// The R3F canvas can't render in jsdom: stand it in with a plain div, and
// record what the camera view asks the scene tree for (the props of the
// SceneNodes element among the canvas' children) and whether its render loop
// runs (the FrameBudget element's `active`).
const sceneNodesProps: Record<string, unknown>[] = [];
const frameBudgetActive: unknown[] = [];
const findSceneNodes = (children: ReactNode): void => {
  Children.forEach(children, (c) => {
    if (!isValidElement(c)) return;
    const props = c.props as Record<string, unknown>;
    if (typeof props.viewCameraId === 'string') sceneNodesProps.push(props);
    if (c.type === FrameBudget) frameBudgetActive.push(props.active);
    findSceneNodes(props.children as ReactNode);
  });
};
vi.mock('@react-three/fiber', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@react-three/fiber')>()),
  Canvas: ({
    style,
    children,
  }: {
    style?: CSSProperties;
    children?: ReactNode;
  }) => {
    findSceneNodes(children);
    return <div data-testid="r3f-canvas" style={style} />;
  },
}));

const node = (over: Partial<StageObject>): StageObject =>
  asDoc('scene_node', {
    rootSceneNodeId: 's1',
    parentId: null,
    boneAttachment: null,
    name: 'n',
    kind: 'group',
    filePath: null,
    components: {},
    properties: {},
    hidden: false,
    ...over,
  });

const setRuntime = (
  id: string,
  path: string,
  value: number | boolean,
  kind: 'scene_node' | 'compose_layer' = 'scene_node'
) => {
  const docId = `${kind}:${id}:${path}`;
  putDoc(
    testPeer().collection('runtime_override'),
    {
      id: docId,
      targetKind: kind,
      targetId: id,
      paramPath: path,
      value,
    },
    { channel: RUNTIME }
  );
};

afterEach(() => {
  sceneNodesProps.length = 0;
  frameBudgetActive.length = 0;
  useOverridesStore.setState({ nodeTransformOverrides: {} });
});

describe('resolveTransform', () => {
  it('folds clip over runtime over the saved transform, per field', () => {
    const base = getTransform(
      node({ id: 'n', components: { transform: { x: 1, y: 2, z: 3 } } })
    );
    const r = resolveTransform(
      base,
      { position: { x: 10 } },
      { 'position.x': 5, 'position.y': 6 }
    );
    expect([r.x, r.y, r.z]).toEqual([10, 6, 3]);
  });
});

describe('nodeWorldMatrix', () => {
  const group = node({
    id: 'g',
    components: { transform: { x: 0, y: 0, z: 10, ry: Math.PI / 2 } },
  });
  const cam = node({
    id: 'cam',
    kind: 'camera',
    parentId: 'g',
    components: { transform: { x: 1, sx: 3, sy: 3, sz: 3 } },
  });

  it('composes the camera under its parent group, without its own scale', () => {
    const m = nodeWorldMatrix('cam', [group, cam], () => ({}), {
      ownScale: false,
    });
    const p = new THREE.Vector3().setFromMatrixPosition(m);
    // Local +X under a 90° yaw → world −Z, offset by the group's z = 10.
    expect(p.x).toBeCloseTo(0, 6);
    expect(p.z).toBeCloseTo(9, 6);
    const s = new THREE.Vector3();
    m.decompose(new THREE.Vector3(), new THREE.Quaternion(), s);
    expect(s.x).toBeCloseTo(1, 6);
  });

  it('applies clip and runtime overrides at every level', () => {
    const m = nodeWorldMatrix(
      'cam',
      [group, cam],
      (id) =>
        id === 'g'
          ? { clip: { rotation: { y: 0 } } }
          : { runtime: { 'position.y': 2 } },
      { ownScale: false }
    );
    const p = new THREE.Vector3().setFromMatrixPosition(m);
    expect([p.x, p.y, p.z].map((v) => +v.toFixed(6))).toEqual([1, 2, 10]);
  });

  it('reads the replica, clip overrides and graph overrides (Now)', () => {
    seedEditor({ nodes: [group, cam] });
    useOverridesStore.setState({
      nodeTransformOverrides: { g: { position: { z: 20 } } },
    });
    setRuntime('g', 'rotation.y', 0);
    const p = new THREE.Vector3().setFromMatrixPosition(
      nodeWorldMatrixNow('cam', { ownScale: false })
    );
    expect([p.x, p.y, p.z].map((v) => +v.toFixed(6))).toEqual([1, 0, 20]);
  });
});

describe('scene tree mount of the view camera', () => {
  const g = node({ id: 'g' });
  const cam = node({ id: 'cam', kind: 'camera', parentId: 'g' });
  const other = node({ id: 'cam2', kind: 'camera' });
  const elsewhere = node({ id: 'x', rootSceneNodeId: 's2' });

  it('keeps the view camera although cameras are omitted', () => {
    const ids = selectSceneNodes([g, cam, other, elsewhere], {
      sceneId: 's1',
      omitKinds: ['camera'],
      viewCameraId: 'cam',
    }).map((n) => n.id);
    expect(ids).toEqual(['g', 'cam']);
  });

  it('drops every camera without a view camera', () => {
    const ids = selectSceneNodes([g, cam, other], {
      sceneId: 's1',
      omitKinds: ['camera'],
    }).map((n) => n.id);
    expect(ids).toEqual(['g']);
  });

  it('nests a camera under groups and avatars in the tree', () => {
    const a = node({ id: 'a', kind: 'avatar', parentId: 'g' });
    const c = node({ id: 'c', kind: 'camera', parentId: 'a' });
    const b = node({
      id: 'b',
      kind: 'camera',
      parentId: 'a',
      boneAttachment: 'head',
    });
    expect(isMountedInTree('c', [g, a, c], 's1')).toBe(true);
    expect(isMountedInTree('b', [g, a, b], 's1')).toBe(true);
    expect(viewCameraMount('c', [g, a, c], [g, a, c])?.mount).toBe('tree');
  });

  it('nests a bone-attached camera under a model, not under a group', () => {
    const m = node({ id: 'm', kind: 'model' });
    const b = node({
      id: 'b',
      kind: 'camera',
      parentId: 'm',
      boneAttachment: 'raw:Tail_03',
    });
    expect(isMountedInTree('b', [m, b], 's1')).toBe(true);
    const gb = node({ ...b, parentId: 'g' });
    expect(isMountedInTree('b', [g, gb], 's1')).toBe(false);
  });

  it('nests a hidden camera under its hidden group (follows its transform)', () => {
    const hg = node({ id: 'g', hidden: true });
    const hc = node({ id: 'cam', kind: 'camera', parentId: 'g', hidden: true });
    const sceneNodes = selectSceneNodes([hg, hc], {
      sceneId: 's1',
      omitKinds: ['camera'],
      viewCameraId: 'cam',
    });
    expect(sceneNodes.map((n) => n.id)).toEqual(['g', 'cam']);
    expect(viewCameraMount('cam', [hg, hc], sceneNodes)?.mount).toBe('tree');
  });

  it('mounts the camera by its world pose where the tree would not', () => {
    for (const kind of ['light', 'camera', 'billboard', 'video', 'audio']) {
      const p = node({ id: 'p', kind });
      const c = node({ id: 'c', kind: 'camera', parentId: 'p' });
      expect(isMountedInTree('c', [p, c], 's1')).toBe(false);
      expect(viewCameraMount('c', [p, c], [p, c])?.mount).toBe('world');
    }
    // Parent omitted from the canvas (another camera, omitKinds), or the
    // camera itself not in this canvas' scene.
    const parentCam = node({ id: 'pc', kind: 'camera' });
    const c = node({ id: 'c', kind: 'camera', parentId: 'pc' });
    const sceneNodes = selectSceneNodes([parentCam, c], {
      sceneId: 's1',
      omitKinds: ['camera'],
      viewCameraId: 'c',
    });
    expect(viewCameraMount('c', [parentCam, c], sceneNodes)?.mount).toBe(
      'world'
    );
    const away = node({ id: 'c', kind: 'camera', rootSceneNodeId: 's2' });
    expect(viewCameraMount('c', [away], [])?.mount).toBe('world');
    expect(viewCameraMount('missing', [], [])).toBeNull();
  });
});

describe('send to 3D uses the camera world pose', () => {
  it('places the node in front of a parented camera', () => {
    const cam = node({
      id: 'cam',
      kind: 'camera',
      parentId: 'g',
      components: {
        transform: {},
        camera: { projection: 'perspective', fov: 50, near: 0.1, far: 1000 },
      },
    });
    const g = node({ id: 'g', components: { transform: { z: 10 } } });
    const layer = (over: Record<string, unknown>) =>
      asDoc('compose_layer', {
        id: 'l',
        kind: 'image',
        parentId: null,
        rootComposeSceneId: 'scene',
        x: 480,
        y: 270,
        width: 960,
        height: 540,
        anchorH: 'left',
        anchorV: 'top',
        rotation: 0,
        config: {},
        ...over,
      });
    const view = layer({
      id: 'cv',
      kind: 'camera_view',
      cameraNodeId: 'cam',
      x: 0,
      y: 0,
      width: 1920,
      height: 1080,
    });
    const src = layer({});
    const byId = new Map([
      ['cv', view],
      ['l', src],
    ]);
    const world = nodeWorldMatrix('cam', [g, cam], () => ({}), {
      ownScale: false,
    });
    const p = computeSendTo3DPlacement(
      cam,
      view as never,
      src as never,
      byId as never,
      1920,
      1080,
      world
    );
    // The camera sits at z = 10 through its group: the node lands on the
    // origin plane, as for a camera saved at z = 10.
    expect(p.position[2]).toBeCloseTo(0, 3);
  });
});

describe('CameraCanvas', () => {
  const renderCanvas = async (nodes: StageObject[], camId: string) => {
    const { CameraCanvas } =
      await import('../src/components/editor/CameraCanvas');
    seedEditor({ nodes });
    const cam = nodes.find((n) => n.id === camId)!;
    return render(
      <MeshProvider peer={testPeer()}>
        <CameraCanvas cameraNode={cam} sceneId="s1" />
      </MeshProvider>
    );
  };

  it('mounts the camera in the scene tree and shows its background image', async () => {
    const cam = node({
      id: 'cam',
      kind: 'camera',
      components: { camera: { backgroundImage: '/bg.png' } },
    });
    const { container } = await renderCanvas([cam], 'cam');
    expect(sceneNodesProps.at(-1)).toMatchObject({
      viewCameraId: 'cam',
      sceneId: 's1',
    });
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/bg.png');
  });

  // The camera's visibility is the editor gizmo's only (decided 2026-12-22).
  const hiddenCases: [string, () => StageObject[]][] = [
    [
      'hidden itself',
      () => [node({ id: 'cam', kind: 'camera', hidden: true })],
    ],
    [
      'hidden by a graph',
      () => {
        setRuntime('cam', 'visible', false);
        return [node({ id: 'cam', kind: 'camera' })];
      },
    ],
    [
      'inside a hidden group',
      () => [
        node({ id: 'g', hidden: true }),
        node({ id: 'cam', kind: 'camera', parentId: 'g' }),
      ],
    ],
    [
      'inside a group a graph hides',
      () => {
        setRuntime('g', 'visible', false);
        return [
          node({ id: 'g' }),
          node({ id: 'cam', kind: 'camera', parentId: 'g' }),
        ];
      },
    ],
  ];

  it.each(hiddenCases)(
    'keeps rendering a camera %s',
    async (_name, makeNodes) => {
      const { container } = await renderCanvas(makeNodes(), 'cam');
      expect((container.firstChild as HTMLElement).style.visibility).toBe('');
      expect(frameBudgetActive.at(-1)).toBe(true);
      expect(sceneNodesProps.at(-1)).toMatchObject({ viewCameraId: 'cam' });
    }
  );
});

describe('compose camera_view layer', () => {
  const layer = (over: Partial<ComposeLayerRecord> = {}): ComposeLayerRecord =>
    asDoc('compose_layer', {
      id: 'cv',
      projectId: 'proj-test',
      rootComposeSceneId: 'cs1',
      cameraNodeId: 'cam',
      parentId: null,
      name: 'cv',
      kind: 'camera_view',
      assetId: null,
      config: {},
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      rotation: 0,
      anchorH: 'left',
      anchorV: 'top',
      orderKey: 'a',
      visible: true,
      ...over,
    });
  const renderLayer = (l: ComposeLayerRecord, mode: 'editor' | 'viewer') =>
    renderWithProviders(
      <ComposeLayerStack
        layers={[l]}
        assets={[]}
        mode={mode}
        includeChain={['cs1']}
      />
    );

  it.each(['editor', 'viewer'] as const)(
    'renders through a hidden camera in a hidden group (%s)',
    (mode) => {
      seedEditor({
        nodes: [
          node({ id: 'g', hidden: true }),
          node({ id: 'cam', kind: 'camera', parentId: 'g', hidden: true }),
        ],
      });
      setRuntime('cam', 'visible', false);
      const { getByTestId } = renderLayer(layer(), mode);
      const canvas = getByTestId('r3f-canvas');
      for (let el = canvas.parentElement; el; el = el.parentElement)
        expect(el.style.visibility).not.toBe('hidden');
      expect(frameBudgetActive.at(-1)).toBe(true);
      expect(sceneNodesProps.at(-1)).toMatchObject({ viewCameraId: 'cam' });
    }
  );

  // What CSS shows the canvas as: the nearest explicit `visibility` from the
  // canvas up (an explicit 'visible' below a hidden layer would override it).
  const shownAs = (canvas: HTMLElement): string => {
    for (let el = canvas.parentElement; el; el = el.parentElement)
      if (el.style.visibility && el.style.visibility !== 'inherit')
        return el.style.visibility;
    return 'visible';
  };

  it('a hidden layer blanks the view and pauses it', () => {
    seedEditor({ nodes: [node({ id: 'cam', kind: 'camera' })] });
    const { getByTestId } = renderLayer(layer({ visible: false }), 'viewer');
    expect(shownAs(getByTestId('r3f-canvas'))).toBe('hidden');
    expect(frameBudgetActive.at(-1)).toBe(false);
  });

  it('a layer a graph hides blanks the view and pauses it', () => {
    seedEditor({ nodes: [node({ id: 'cam', kind: 'camera' })] });
    setRuntime('cv', 'visible', false, 'compose_layer');
    const { getByTestId } = renderLayer(layer(), 'viewer');
    expect(shownAs(getByTestId('r3f-canvas'))).toBe('hidden');
    expect(frameBudgetActive.at(-1)).toBe(false);
  });

  it.each([true, false])(
    'a camera_view inside a group layer follows the group (group shown: %s)',
    (groupShown) => {
      seedEditor({ nodes: [node({ id: 'cam', kind: 'camera' })] });
      const { getByTestId } = renderWithProviders(
        <ComposeLayerStack
          layers={[
            layer({
              id: 'grp',
              kind: 'group',
              cameraNodeId: null,
              visible: groupShown,
            }),
            layer({ parentId: 'grp' }),
          ]}
          assets={[]}
          mode="viewer"
          includeChain={['cs1']}
        />
      );
      expect(shownAs(getByTestId('r3f-canvas'))).toBe(
        groupShown ? 'visible' : 'hidden'
      );
      expect(frameBudgetActive.at(-1)).toBe(groupShown);
    }
  );

  it('a camera_view in an included compose scene blanks with the include layer', () => {
    seedEditor({
      nodes: [node({ id: 'cam', kind: 'camera' })],
      composeLayers: [layer({ rootComposeSceneId: 'cs2' })],
    });
    const { getByTestId } = renderLayer(
      layer({
        id: 'inc',
        kind: 'scene_include',
        cameraNodeId: null,
        config: { includeSceneId: 'cs2' },
        visible: false,
      }),
      'viewer'
    );
    expect(shownAs(getByTestId('r3f-canvas'))).toBe('hidden');
    expect(frameBudgetActive.at(-1)).toBe(false);
  });
});

describe('ViewerPage single-camera route', () => {
  it('renders through the shared camera view', async () => {
    // The page's live links (WS, shared-object projection) aren't under test.
    vi.doMock('../src/hooks/useWsSync', () => ({ useWsSync: () => {} }));
    vi.doMock('../src/sync/meshProjection', () => ({
      startMeshProjection: () => {},
    }));
    const { ViewerPage } = await import('../src/pages/ViewerPage');
    seedEditor({
      scenes: [{ id: 's1', name: 'S' }],
      nodes: [node({ id: 'cam', kind: 'camera' })],
    });
    render(
      <MeshProvider peer={testPeer()}>
        <MemoryRouter initialEntries={['/viewer/proj-test/cam']}>
          <Routes>
            <Route path="/viewer/:projectId/:nodeId" element={<ViewerPage />} />
          </Routes>
        </MemoryRouter>
      </MeshProvider>
    );
    expect(sceneNodesProps.at(-1)).toMatchObject({
      viewCameraId: 'cam',
      sceneId: 's1',
    });
  });

  it('renders a hidden camera in a hidden group', async () => {
    vi.doMock('../src/hooks/useWsSync', () => ({ useWsSync: () => {} }));
    vi.doMock('../src/sync/meshProjection', () => ({
      startMeshProjection: () => {},
    }));
    const { ViewerPage } = await import('../src/pages/ViewerPage');
    seedEditor({
      scenes: [{ id: 's1', name: 'S' }],
      nodes: [
        node({ id: 'g', hidden: true }),
        node({ id: 'cam', kind: 'camera', parentId: 'g', hidden: true }),
      ],
    });
    setRuntime('cam', 'visible', false);
    const { getByTestId } = render(
      <MeshProvider peer={testPeer()}>
        <MemoryRouter initialEntries={['/viewer/proj-test/cam']}>
          <Routes>
            <Route path="/viewer/:projectId/:nodeId" element={<ViewerPage />} />
          </Routes>
        </MemoryRouter>
      </MeshProvider>
    );
    const canvas = getByTestId('r3f-canvas');
    for (let el = canvas.parentElement; el; el = el.parentElement)
      expect(el.style.visibility).not.toBe('hidden');
    expect(frameBudgetActive.at(-1)).toBe(true);
    expect(sceneNodesProps.at(-1)).toMatchObject({ viewCameraId: 'cam' });
  });
});

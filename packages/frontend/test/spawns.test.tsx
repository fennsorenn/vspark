/**
 * Spawned copies (mesh/spawns.ts): a `spawn` document is expanded into a copy
 * of its source by what draws scenes — the scene renderer and the clip
 * evaluator here — under the spawn's id, with the spawn's overrides.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { renderHook } from '@testing-library/react';
import { MeshProvider } from '@fennsorenn/mesh-react';
import { seedEditor, testPeer } from './helpers/mesh';
import { mountR3F, type R3FTestRoot } from './helpers/r3f';
import { useWithSpawns } from '../src/mesh/spawns';
import { useSceneNodes } from '../src/mesh/nodes';
import { useComposeLayers } from '../src/mesh/compose';
import { SceneNodes, getNodeGroup } from '../src/components/editor/Viewport';
import { SceneDefaultLights } from '../src/components/defaultLights';
import type { StageObject } from '../src/store/editorTypes';
import { useTrackClipEvaluator } from '../src/hooks/useTrackClipEvaluator';
import { useProjectStore } from '../src/store/projectStore';
import { useOverridesStore } from '../src/store/overridesStore';
import { loadDoc } from './helpers/mesh';
import { parentOf } from '../src/mesh/tree';

const NOW = 1_700_000_000_000;
const SEED = { v: { t: 1, c: 0, n: 'seed' } };

const wrapper = ({ children }: { children: ReactNode }) => (
  <MeshProvider peer={testPeer()}>{children}</MeshProvider>
);

const transform = (x: number) => ({
  type: 'transform',
  x,
  y: 0,
  z: 0,
  rx: 0,
  ry: 0,
  rz: 0,
  sx: 1,
  sy: 1,
  sz: 1,
});

/** A scene with a group at x=4 holding a hidden template card at x=1. */
function seedScene(): void {
  seedEditor({
    scenes: [{ id: 'scene-1', name: 'S' }],
    nodes: [
      {
        id: 'g',
        kind: 'group',
        name: 'G',
        parentId: null,
        rootSceneNodeId: 'scene-1',
        components: { transform: transform(4) },
      },
      {
        id: 'card',
        kind: 'group',
        name: 'Card',
        parentId: 'g',
        hidden: true,
        rootSceneNodeId: 'scene-1',
        components: { transform: transform(1) },
      },
    ],
    activeSceneId: 'scene-1',
  });
}

function putSpawn(over: Record<string, unknown> = {}): void {
  loadDoc(
    testPeer().collection('spawn'),
    {
      id: '__spawn:a',
      kind: 'scene_node',
      source: 'card',
      clip: 'c1',
      sceneId: 'scene-1',
      overrides: {
        hidden: false,
        parentId: null,
        components: { transform: { x: 5 } },
      },
      // Date.now() is NOW in the evaluator's tests.
      startedAt: Date.now() - 1000,
      endsAt: Date.now() + 1000,
      ...over,
    },
    SEED
  );
}

describe('useWithSpawns', () => {
  it('adds a copy of each spawn whose source is listed', () => {
    seedScene();
    putSpawn();
    const { result } = renderHook(
      () => useWithSpawns('scene_node', useSceneNodes()),
      { wrapper }
    );
    const copy = result.current.find((n) => n.id === '__spawn:a');
    expect(copy).toMatchObject({
      kind: 'group',
      name: 'Card',
      hidden: false,
    });
    // At the top of the scene, as `parentId: null` in the overrides says.
    expect(parentOf(copy)).toEqual({ rtype: 'scene_node', id: 'scene-1' });
    expect((copy?.components?.transform as Record<string, unknown>).x).toBe(5);
    // The plain list is untouched.
    const plain = renderHook(() => useSceneNodes(), { wrapper }).result.current;
    expect(plain.map((n) => n.id)).not.toContain('__spawn:a');
  });

  it('the copy follows edits to its source', () => {
    seedScene();
    putSpawn();
    const { result, rerender } = renderHook(
      () => useWithSpawns('scene_node', useSceneNodes()),
      { wrapper }
    );
    testPeer().collection('scene_node').set('card', 'name', 'Renamed');
    rerender();
    expect(result.current.find((n) => n.id === '__spawn:a')?.name).toBe(
      'Renamed'
    );
  });

  it('a compose layer spawn adds a visible copy of its layer', () => {
    seedEditor({
      composeLayers: [
        {
          id: 'l1',
          kind: 'text',
          name: 'Caption',
          rootComposeSceneId: 'cs1',
          parentId: null,
          visible: false,
          config: {},
        },
      ],
    });
    putSpawn({
      kind: 'compose_layer',
      source: 'l1',
      sceneId: 'cs1',
      overrides: { visible: true },
    });
    const { result } = renderHook(
      () => useWithSpawns('compose_layer', useComposeLayers()),
      { wrapper }
    );
    const copy = result.current.find((l) => l.id === '__spawn:a');
    expect(copy).toMatchObject({ name: 'Caption', visible: true });
    expect(parentOf(copy)).toEqual({ rtype: 'compose_layer', id: 'cs1' });
  });
});

describe('SceneNodes draws spawned copies', () => {
  let mounted: R3FTestRoot | null = null;
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(async () => {
    await mounted?.unmount();
    mounted = null;
    vi.restoreAllMocks();
  });

  it('a copy of a hidden template renders, at its override pose', async () => {
    seedScene();
    putSpawn();
    mounted = await mountR3F(
      <MeshProvider peer={testPeer()}>
        <SceneNodes sceneId="scene-1" />
      </MeshProvider>
    );
    const copy = getNodeGroup('__spawn:a');
    expect(copy).not.toBeNull();
    expect(copy!.position.x).toBe(5);
    // Not nested under the template's parent, and not hidden like it.
    expect(copy!.parent).not.toBe(getNodeGroup('g'));
    let visible = true;
    for (let o: THREE_Object | null = copy; o; o = o.parent)
      visible &&= o.visible;
    expect(visible).toBe(true);
  });
});

describe('SceneNodes without a scene given (the Stage)', () => {
  let mounted: R3FTestRoot | null = null;
  afterEach(async () => {
    await mounted?.unmount();
    mounted = null;
  });

  it('draws the active scene’s nodes', async () => {
    seedScene();
    mounted = await mountR3F(
      <MeshProvider peer={testPeer()}>
        <SceneNodes />
      </MeshProvider>
    );
    expect(getNodeGroup('g')).not.toBeNull();
    expect(getNodeGroup('card')).not.toBeNull();
  });
});

describe('scene instances and scene checks see spawned copies', () => {
  let mounted: R3FTestRoot | null = null;
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(async () => {
    await mounted?.unmount();
    mounted = null;
    vi.restoreAllMocks();
  });

  /** scene-1 holds only a hidden template `kind`; scene-2 instances scene-1. */
  function seedTemplate(kind: string, extra: Partial<StageObject> = {}): void {
    seedEditor({
      scenes: [
        { id: 'scene-1', name: 'S' },
        { id: 'scene-2', name: 'T' },
      ],
      nodes: [
        {
          id: 'card',
          kind,
          name: 'Template',
          parentId: null,
          hidden: true,
          rootSceneNodeId: 'scene-1',
          components: { transform: transform(1) },
          ...extra,
        },
        {
          id: 'inst',
          kind: 'scene_instance',
          name: 'Instance',
          parentId: null,
          rootSceneNodeId: 'scene-2',
          properties: { sourceSceneId: 'scene-1' },
          components: { transform: transform(0) },
        },
      ],
      activeSceneId: 'scene-1',
    } as Parameters<typeof seedEditor>[0]);
  }

  it('a scene instance draws the copies spawned in its source scene', async () => {
    seedTemplate('group');
    putSpawn();
    mounted = await mountR3F(
      <MeshProvider peer={testPeer()}>
        <SceneNodes sceneId="scene-2" />
      </MeshProvider>
    );
    expect(getNodeGroup('card')).not.toBeNull();
    expect(getNodeGroup('__spawn:a')).not.toBeNull();
  });

  it('a spawned light keeps the default lights off', async () => {
    seedTemplate('light');
    const ambients = () => {
      let n = 0;
      mounted!.state().scene.traverse((o) => {
        if ((o as { isAmbientLight?: boolean }).isAmbientLight) n++;
      });
      return n;
    };
    mounted = await mountR3F(
      <MeshProvider peer={testPeer()}>
        <SceneDefaultLights sceneId="scene-1" />
      </MeshProvider>
    );
    // Only the hidden template: the scene is unlit.
    expect(ambients()).toBe(1);
    putSpawn();
    await mounted.render(
      <MeshProvider peer={testPeer()}>
        <SceneDefaultLights sceneId="scene-1" />
      </MeshProvider>
    );
    expect(ambients()).toBe(0);
  });
});

type THREE_Object = { visible: boolean; parent: THREE_Object | null };

describe('the clip evaluator drives a spawn’s copy', () => {
  let frames: FrameRequestCallback[] = [];
  beforeEach(() => {
    frames = [];
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) =>
      frames.push(f)
    );
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const lane = (id: string, targetId: string, value: number) => ({
    id,
    clipId: 'c1',
    targetKind: 'scene_node',
    targetId,
    paramPath: 'position.x',
    defaultValue: 0,
    keyframes: { k: { id: 'k', t: 0, value } },
  });

  it('lanes aimed at the source drive the copy; the source stays put', () => {
    seedScene();
    loadDoc(
      testPeer().collection('track_clip'),
      {
        id: 'c1',
        name: 'Fly',
        ownerNodeId: 'card',
        duration: 2,
        mode: 'override',
        lanes: { a: lane('a', 'card', 7), b: lane('b', 'g', 9) },
      },
      SEED
    );
    putSpawn();
    const { unmount } = renderHook(() => useTrackClipEvaluator());
    for (const f of frames.splice(0)) f(0);
    unmount();
    const o = useOverridesStore.getState().nodeTransformOverrides;
    expect(o['__spawn:a']?.position?.x).toBe(7);
    expect(o.card).toBeUndefined();
    // A lane aimed at another node still drives that node.
    expect(o.g?.position?.x).toBe(9);
    // The spawn's run is not written back as a stopped clip.
    expect(testPeer().collection('clip_playback').all()).toHaveLength(0);
  });

  it('a spawn past its end drives nothing', () => {
    seedScene();
    loadDoc(
      testPeer().collection('track_clip'),
      {
        id: 'c1',
        name: 'Fly',
        ownerNodeId: 'card',
        duration: 0.5,
        mode: 'override',
        lanes: { a: lane('a', 'card', 7) },
      },
      SEED
    );
    putSpawn();
    const { unmount } = renderHook(() => useTrackClipEvaluator());
    for (const f of frames.splice(0)) f(0);
    unmount();
    expect(
      useOverridesStore.getState().nodeTransformOverrides['__spawn:a']
    ).toBeUndefined();
    expect(testPeer().collection('clip_playback').all()).toHaveLength(0);
  });
});

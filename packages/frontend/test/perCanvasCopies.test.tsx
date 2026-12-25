/**
 * A node drawn in several canvases (the editor viewport plus each compose
 * camera view) has one copy per canvas. Per-node state kept for those copies
 * is dropped only with the copy that owns it: closing one view must not empty
 * the editor's VRM lists, report the avatar as having no expressions, or take
 * the godray sun mesh away from the other canvases.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VRM } from '@pixiv/three-vrm';
import { MeshProvider } from '@fennsorenn/mesh-react';
import { useEditorStore } from '../src/store/editorStore';
import {
  getVrm,
  hasVrm,
  registerVrm,
  releaseVrmCopy,
} from '../src/vrmRegistry';
import {
  SceneNodes,
  getNodeGroupForScene,
  godrayCasterForScene,
} from '../src/components/editor/Viewport';
import { seedEditor, testPeer } from './helpers/mesh';
import { mountR3F, type R3FTestRoot } from './helpers/r3f';

const fakeVrm = (name: string) => ({ name }) as unknown as VRM;

function seedLists(nodeId: string) {
  const s = useEditorStore.getState();
  s.setVrmBonesForNode(nodeId, ['hips']);
  s.setVrmExpressionsForNode(nodeId, ['happy']);
  s.setVrmMorphTargetsForNode(nodeId, ['A']);
  s.setVrmMaterialsForNode(nodeId, ['m0']);
}

function lists(nodeId: string) {
  const s = useEditorStore.getState();
  return [
    s.vrmBonesByNode[nodeId],
    s.vrmExpressionsByNode[nodeId],
    s.vrmMorphTargetsByNode[nodeId],
    s.vrmMaterialsByNode[nodeId],
  ];
}

describe('VRM copies per canvas', () => {
  it('closing one canvas keeps the lists while another copy is loaded', () => {
    const report = vi.fn();
    const editor = fakeVrm('editor');
    const view = fakeVrm('view');
    const unregEditor = registerVrm('av', editor);
    const unregView = registerVrm('av', view);
    seedLists('av');

    releaseVrmCopy('av', unregView, report);
    expect(getVrm('av')).toBe(editor);
    expect(lists('av')).toEqual([['hips'], ['happy'], ['A'], ['m0']]);
    expect(report).not.toHaveBeenCalled();

    releaseVrmCopy('av', unregEditor, report);
    expect(hasVrm('av')).toBe(false);
    expect(lists('av').every((l) => l === undefined)).toBe(true);
    expect(report).toHaveBeenCalledWith('av', []);
  });

  it('a copy that never loaded keeps the other copy and its lists', () => {
    const report = vi.fn();
    const unreg = registerVrm('av2', fakeVrm('editor'));
    seedLists('av2');
    releaseVrmCopy('av2', null, report);
    expect(lists('av2')).toEqual([['hips'], ['happy'], ['A'], ['m0']]);
    expect(report).not.toHaveBeenCalled();
    releaseVrmCopy('av2', unreg, report);
    expect(report).toHaveBeenCalledWith('av2', []);
  });

  it('the first copy stays the one returned while it is loaded', () => {
    const a = fakeVrm('a');
    const unregA = registerVrm('av3', a);
    const unregB = registerVrm('av3', fakeVrm('b'));
    expect(getVrm('av3')).toBe(a);
    unregA();
    expect(getVrm('av3')).not.toBe(a);
    unregB();
    expect(getVrm('av3')).toBeUndefined();
  });
});

describe('godray caster copies per canvas', () => {
  const roots: R3FTestRoot[] = [];
  beforeEach(() => {
    seedEditor({
      scenes: [{ id: 'scene-1', name: 'S' }],
      nodes: [
        {
          id: 'sun',
          kind: 'godray_caster',
          name: 'sun',
          parentId: null,
          rootSceneNodeId: 'scene-1',
          components: { transform: {}, godray: {} },
        },
      ],
      activeSceneId: 'scene-1',
    });
  });
  afterEach(async () => {
    for (const r of roots.splice(0)) await r.unmount();
  });

  const mountCanvas = async () => {
    const root = await mountR3F(
      <MeshProvider peer={testPeer()}>
        <SceneNodes sceneId="scene-1" />
      </MeshProvider>
    );
    roots.push(root);
    return root;
  };

  it('each canvas finds its own sun mesh, and closing one keeps the other', async () => {
    const editor = await mountCanvas();
    const view = await mountCanvas();
    const editorScene = editor.state().scene;
    const viewScene = view.state().scene;
    const editorSun = godrayCasterForScene('sun', editorScene);
    const viewSun = godrayCasterForScene('sun', viewScene);
    expect(editorSun).not.toBeNull();
    expect(viewSun).not.toBeNull();
    expect(editorSun).not.toBe(viewSun);
    // The node groups follow the same model (used by compose interactions).
    expect(getNodeGroupForScene('sun', viewScene)).not.toBe(
      getNodeGroupForScene('sun', editorScene)
    );

    await view.unmount();
    roots.splice(roots.indexOf(view), 1);
    expect(godrayCasterForScene('sun', editorScene)).toBe(editorSun);
    expect(godrayCasterForScene('sun', viewScene)).toBeNull();
  });
});

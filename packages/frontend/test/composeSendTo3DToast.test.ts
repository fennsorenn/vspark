/**
 * Send to 3D says where the layer went (U98): a toast names the new node and
 * its scene, and its "Show in 3D" switches to that scene on the Stage tab and
 * selects the node.
 */
import { describe, expect, it } from 'vitest';
import { seedEditor, docsOf } from './helpers/mesh';
import { sendComposeLayerTo3D } from '../src/components/editor/composeSendTo3D';
import { useToastStore } from '../src/store/toastStore';
import { useProjectStore } from '../src/store/projectStore';
import { useSelectionStore } from '../src/store/selectionStore';
import { useLayoutStore } from '../src/store/layoutStore';
import type { ComposeLayerRecord } from '../src/api/client';
import { asDoc } from '../../shared/test/helpers/docs';

const layer = (over: Record<string, unknown>) =>
  asDoc('compose_layer', {
    parentId: null,
    rootComposeSceneId: 'cs',
    x: 0,
    y: 0,
    width: 1920,
    height: 1080,
    anchorH: 'left',
    anchorV: 'top',
    rotation: 0,
    config: {},
    hidden: false,
    ...over,
  });

describe('Send to 3D', () => {
  it('toasts where the layer went; Show in 3D selects the new node', async () => {
    const image = layer({
      id: 'img',
      kind: 'image',
      name: 'Logo',
      x: 100,
      y: 100,
      width: 200,
      height: 200,
    });
    seedEditor({
      projectId: 'p1',
      leftTab: 'compose',
      scenes: [{ id: 's1', name: 'Stage' }],
      nodes: [
        {
          id: 'cam',
          rootSceneNodeId: 's1',
          parentId: null,
          name: 'Camera',
          kind: 'camera',
          components: {
            transform: { type: 'transform', x: 0, y: 0, z: 5 },
            camera: { type: 'camera', projection: 'perspective', fov: 50 },
          },
        },
      ],
      composeLayers: [
        layer({
          id: 'cs',
          kind: 'compose_scene',
          name: 'Main',
          rootComposeSceneId: 'cs',
        }),
        layer({
          id: 'cv',
          kind: 'camera_view',
          name: 'View',
          cameraNodeId: 'cam',
        }),
        image,
      ],
    });
    useToastStore.getState().clear();

    await sendComposeLayerTo3D(image as unknown as ComposeLayerRecord);

    const created = docsOf<{ id: string; name: string; kind: string }>(
      'scene_node'
    ).find((n) => n.kind === 'billboard');
    expect(created?.name).toBe('Logo');
    const toast = useToastStore.getState().toasts.at(-1)!;
    expect(toast.message).toContain('Logo');
    expect(toast.message).toContain('Stage');
    expect(toast.action?.label).toBe('Show in 3D');

    toast.action!.run();
    const st = useProjectStore.getState();
    const stSel = useSelectionStore.getState();
    const stLayout = useLayoutStore.getState();
    expect(stLayout.leftTab).toBe('scene');
    expect(st.activeSceneId).toBe('s1');
    expect(stSel.selectedNodeId).toBe(created!.id);
  });
});

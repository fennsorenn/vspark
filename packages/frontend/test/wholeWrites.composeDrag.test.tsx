/**
 * Compose 3D drag: the drop commits the node's transform. The transform
 * component carries more than the nine numbers a drag drives (opacity,
 * castShadow, receiveShadow — transformMerge.ts), and a drop must keep them.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as THREE from 'three';
import { render, act } from '@testing-library/react';

const fiber = vi.hoisted(() => ({
  canvas: null as HTMLCanvasElement | null,
  camera: null as unknown,
  scene: null as unknown,
}));
vi.mock('@react-three/fiber', () => ({
  useThree: () => ({
    camera: fiber.camera,
    gl: { domElement: fiber.canvas },
    scene: fiber.scene,
  }),
  useFrame: () => {},
}));
const group = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('../src/components/editor/Viewport', () => ({
  getNodeGroupForScene: () => group.current,
  getVrmForScene: () => null,
  listRegisteredNodeGroups: () => [],
}));

import {
  ComposeSceneInteractions,
  composeSceneStartDrag,
} from '../src/components/editor/ComposeSceneInteractions';
import { docsOf, seedEditor } from './helpers/mesh';
import { useComposeViewStore } from '../src/store/composeViewStore';
import { type StageObject } from '../src/store/editorTypes';

beforeEach(() => {
  const canvas = document.createElement('canvas');
  canvas.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      right: 100,
      bottom: 100,
      width: 100,
      height: 100,
    }) as DOMRect;
  canvas.setPointerCapture = () => {};
  canvas.hasPointerCapture = () => false;
  canvas.releasePointerCapture = () => {};
  document.body.appendChild(canvas);
  fiber.canvas = canvas;
  const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  cam.position.set(0, 0, 5);
  cam.updateMatrixWorld();
  fiber.camera = cam;
  const scene = new THREE.Scene();
  fiber.scene = scene;
  const g = new THREE.Group();
  scene.add(g);
  g.updateMatrixWorld();
  group.current = g;
  useComposeViewStore.setState({ composeAttachEnabled: false });
});

describe('compose 3D drag — the drop', () => {
  it('keeps the transform’s opacity and shadow settings', () => {
    const node: StageObject = {
      id: 'drag-1',
      rootSceneNodeId: 'scene-1',
      projectId: 'proj-1',
      parentId: null,
      name: 'N',
      kind: 'group',
      components: {
        transform: {
          type: 'transform',
          x: 0,
          y: 0,
          z: 0,
          rx: 0,
          ry: 0,
          rz: 0,
          sx: 1,
          sy: 1,
          sz: 1,
          opacity: 0.3,
          castShadow: false,
        },
      },
    };
    seedEditor({ projectId: 'proj-1', nodes: [node] });
    render(
      <ComposeSceneInteractions composeLayerId="cv-1">
        {null}
      </ComposeSceneInteractions>
    );

    act(() => {
      expect(composeSceneStartDrag(node.id, 50, 50, 1, 'cv-1')).toBe(true);
    });
    const up = new Event('pointerup') as Event & Record<string, unknown>;
    Object.assign(up, {
      pointerId: 1,
      clientX: 50,
      clientY: 50,
      shiftKey: false,
    });
    act(() => {
      fiber.canvas!.dispatchEvent(up);
    });

    const t = (
      docsOf<StageObject>('scene_node').find((d) => d.id === node.id)!
        .components as Record<string, Record<string, unknown>>
    ).transform!;
    expect(t).toMatchObject({ opacity: 0.3, castShadow: false });
  });
});

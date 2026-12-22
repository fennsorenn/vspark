/**
 * Mount an R3F scene in jsdom: a react-three-fiber root on a detached canvas
 * with a stub renderer (no WebGL in jsdom) and a manual frame loop. Enough to
 * mount components, run their effects and frame callbacks, and inspect the
 * three.js objects they build; nothing is drawn.
 */
import {
  act,
  advance,
  createRoot,
  extend,
  type RootState,
} from '@react-three/fiber';
import type { ReactNode } from 'react';
import * as THREE from 'three';

// <Canvas> registers the three.js classes as JSX elements; a bare root doesn't.
extend(THREE as unknown as Parameters<typeof extend>[0]);

// The R3F reconciler checks this flag before honouring act().
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function stubRenderer(canvas: HTMLCanvasElement) {
  const noop = () => {};
  return {
    domElement: canvas,
    render: noop,
    setPixelRatio: noop,
    setSize: noop,
    getPixelRatio: () => 1,
    setClearColor: noop,
    dispose: noop,
    forceContextLoss: noop,
    compile: noop,
    shadowMap: {
      enabled: false,
      type: THREE.PCFSoftShadowMap,
      needsUpdate: false,
    },
    outputColorSpace: THREE.SRGBColorSpace,
    toneMapping: THREE.ACESFilmicToneMapping,
    xr: {
      enabled: false,
      isPresenting: false,
      addEventListener: noop,
      removeEventListener: noop,
      setAnimationLoop: noop,
    },
    info: { render: {}, memory: {}, programs: [] },
    capabilities: {},
    properties: { get: () => ({}) },
  } as unknown as THREE.WebGLRenderer;
}

export interface R3FTestRoot {
  render(ui: ReactNode): Promise<void>;
  /** Run one frame: every useFrame callback once. */
  frame(): Promise<void>;
  state(): RootState;
  unmount(): Promise<void>;
}

export async function mountR3F(ui: ReactNode): Promise<R3FTestRoot> {
  const canvas = document.createElement('canvas');
  const root = createRoot(canvas);
  let state: RootState | null = null;
  root.configure({
    gl: stubRenderer(canvas),
    frameloop: 'never',
    size: { width: 640, height: 360, top: 0, left: 0 },
    events: undefined,
    onCreated: (s) => {
      state = s;
    },
  });
  const api: R3FTestRoot = {
    async render(next) {
      await act(async () => {
        root.render(next);
      });
    },
    async frame() {
      await act(async () => {
        advance(performance.now(), true);
      });
    },
    state() {
      if (!state) throw new Error('R3F root not created');
      return state;
    },
    async unmount() {
      await act(async () => {
        root.unmount();
      });
    },
  };
  await api.render(ui);
  return api;
}

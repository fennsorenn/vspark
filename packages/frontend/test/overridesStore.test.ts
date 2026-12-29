/**
 * overridesStore unit tests: track-clip overrides and their suppressions.
 * Actions are called and state read through getState(), outside React; the
 * store is reset before each test. (Split from the former
 * editorStore.test.ts.)
 */

import { beforeEach, describe, expect, test } from 'vitest';
import { useOverridesStore } from '../src/store/overridesStore';

// ── reset between every test ──────────────────────────────────────────────────

beforeEach(() => {
  useOverridesStore.setState({
    nodeTransformOverrides: {},
    composeLayerOverrides: {},
    suppressedOverrides: new Set<string>(),
  });
});

describe('setNodeTransformOverride', () => {
  test('sets and clears a transform override', () => {
    useOverridesStore
      .getState()
      .setNodeTransformOverride('node-1', { position: { x: 1 } });
    expect(
      useOverridesStore.getState().nodeTransformOverrides['node-1']
    ).toEqual({
      position: { x: 1 },
    });
    useOverridesStore.getState().setNodeTransformOverride('node-1', null);
    expect(
      useOverridesStore.getState().nodeTransformOverrides['node-1']
    ).toBeUndefined();
  });
});

describe('setComposeLayerOverride', () => {
  test('sets and clears a compose-layer override', () => {
    useOverridesStore
      .getState()
      .setComposeLayerOverride('layer-1', { opacity: 0.5, x: 10 });
    expect(
      useOverridesStore.getState().composeLayerOverrides['layer-1']
    ).toEqual({
      opacity: 0.5,
      x: 10,
    });
    useOverridesStore.getState().setComposeLayerOverride('layer-1', null);
    expect(
      useOverridesStore.getState().composeLayerOverrides['layer-1']
    ).toBeUndefined();
  });
});

describe('suppressOverride / clearOverrideSuppressions', () => {
  test('suppressOverride adds a key to the set', () => {
    useOverridesStore
      .getState()
      .suppressOverride('scene_node', 'node-1', 'opacity');
    expect(
      useOverridesStore
        .getState()
        .suppressedOverrides.has('scene_node:node-1:opacity')
    ).toBe(true);
  });

  test('suppressOverride is idempotent', () => {
    useOverridesStore
      .getState()
      .suppressOverride('scene_node', 'node-1', 'opacity');
    const before = useOverridesStore.getState().suppressedOverrides;
    useOverridesStore
      .getState()
      .suppressOverride('scene_node', 'node-1', 'opacity');
    // Same Set reference returned (no-op branch)
    expect(useOverridesStore.getState().suppressedOverrides).toBe(before);
  });

  test('clearOverrideSuppressions empties the set', () => {
    useOverridesStore
      .getState()
      .suppressOverride('scene_node', 'node-1', 'opacity');
    useOverridesStore
      .getState()
      .suppressOverride('compose_layer', 'layer-1', 'x');
    useOverridesStore.getState().clearOverrideSuppressions();
    expect(useOverridesStore.getState().suppressedOverrides.size).toBe(0);
  });

  test('clearOverrideSuppressions is a no-op when set is already empty', () => {
    const before = useOverridesStore.getState().suppressedOverrides;
    useOverridesStore.getState().clearOverrideSuppressions();
    expect(useOverridesStore.getState().suppressedOverrides).toBe(before);
  });
});

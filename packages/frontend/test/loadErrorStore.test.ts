/**
 * A model or animation the viewport could not load is recorded per node, so
 * the Properties panel and the scene tree can say so (an empty avatar with no
 * explanation was the failure this replaces).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  reportLoadError,
  toLoadError,
  useLoadErrorStore,
} from '../src/store/loadErrorStore';

const errs = () => useLoadErrorStore.getState().errors;

describe('load errors', () => {
  beforeEach(() => useLoadErrorStore.setState({ errors: {} }));

  it('classifies a 404 as not found and anything else as unreadable', () => {
    expect(
      toLoadError(
        '/uploads/p/a.vrm',
        new Error('fetch for "/uploads/p/a.vrm" responded with 404: Not Found')
      ).code
    ).toBe('notFound');
    expect(
      toLoadError('/uploads/p/a.vrm', new SyntaxError('Unexpected token')).code
    ).toBe('unreadable');
  });

  it('records per node and slot, and clears independently', () => {
    reportLoadError('n1', 'model', '/a.vrm', new Error('404'));
    reportLoadError('n1', 'animation', '/w.fbx', new Error('bad'));
    expect(errs().n1?.model?.url).toBe('/a.vrm');
    expect(errs().n1?.animation?.code).toBe('unreadable');
    reportLoadError('n1', 'model', null, null);
    expect(errs().n1?.model).toBeUndefined();
    expect(errs().n1?.animation).toBeDefined();
    reportLoadError('n1', 'animation', null, null);
    expect(errs()).toEqual({});
  });

  it('clearing a node with no error does not change the state', () => {
    const before = useLoadErrorStore.getState();
    reportLoadError('n2', 'model', null, null);
    expect(useLoadErrorStore.getState()).toBe(before);
  });
});

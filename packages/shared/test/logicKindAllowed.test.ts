import { describe, it, expect } from 'vitest';
import { logicKindAllowed } from '../src/signal';

const display = (owners?: Parameters<typeof logicKindAllowed>[0]) => owners;

describe('logicKindAllowed', () => {
  it('a kind without `owners` fits every owner', () => {
    for (const owner of [
      'project',
      'scene_node',
      'compose_layer',
      'action',
      'behavior',
    ])
      expect(logicKindAllowed({}, owner)).toBe(true);
  });
  it('a kind without metadata (e.g. a plugin not installed) fits every owner', () => {
    expect(logicKindAllowed(undefined, 'project')).toBe(true);
  });
  it('a kind with `owners` fits only those', () => {
    const settings = display({ owners: ['action', 'behavior'] });
    expect(logicKindAllowed(settings, 'action')).toBe(true);
    expect(logicKindAllowed(settings, 'behavior')).toBe(true);
    expect(logicKindAllowed(settings, 'scene_node')).toBe(false);
    expect(logicKindAllowed(settings, 'project')).toBe(false);
  });
  it('holds behavior graphs to the list too', () => {
    expect(logicKindAllowed({ owners: ['project'] }, 'behavior')).toBe(false);
  });
  it('an empty list fits no owner', () => {
    expect(logicKindAllowed({ owners: [] }, 'behavior')).toBe(false);
  });
});

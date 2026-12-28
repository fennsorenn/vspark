import { describe, expect, it } from 'vitest';
import { logicKindRefusal } from '../src/signal';

describe('logicKindRefusal', () => {
  it('behavior_id only in behavior graphs', () => {
    expect(logicKindRefusal('behavior_id', 'project')).toBe('behavior_context');
    expect(logicKindRefusal('behavior_id', 'action')).toBe('behavior_context');
    expect(logicKindRefusal('behavior_id', 'behavior')).toBeNull();
  });
  it('settings only in actions and behaviors', () => {
    expect(logicKindRefusal('settings', 'scene_node')).toBe('settings');
    expect(logicKindRefusal('settings', 'action')).toBeNull();
    expect(logicKindRefusal('settings', 'behavior')).toBeNull();
  });
  it('scene_entity only where there is an owning object', () => {
    expect(logicKindRefusal('scene_entity', 'project')).toBe('scene_entity');
    expect(logicKindRefusal('scene_entity', 'action')).toBe('scene_entity');
    expect(logicKindRefusal('scene_entity', 'scene_node')).toBeNull();
    expect(logicKindRefusal('scene_entity', 'compose_layer')).toBeNull();
  });
  it('other kinds everywhere', () => {
    expect(logicKindRefusal('clock', 'project')).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { moveIntoTargets } from '../src/components/editor/moveIntoTargets';
import { asDoc } from '../../shared/test/helpers/docs';

const n = (
  id: string,
  parentId: string | null,
  rootSceneNodeId = 's1',
  name = id
) => asDoc('scene_node', { id, name, parentId, rootSceneNodeId });

// s1: a ─ b ─ c, d ─ e (a Group), x; s2: Group
const nodes = [
  n('a', null),
  n('b', 'a'),
  n('c', 'b'),
  n('d', null),
  n('e', 'd', 's1', 'Group'),
  n('x', null),
  n('other', null, 's2', 'Group'),
];

const ids = (nodeId: string) =>
  moveIntoTargets(nodes, nodeId).map((t) => t.node.id);

describe('Move Into targets (U26)', () => {
  it('leaves out the node, its parent and its own subtree', () => {
    expect(ids('b')).toEqual(['d', 'e', 'x']);
    expect(ids('a')).toEqual(['d', 'e', 'x']);
  });

  it('offers only nodes of the same scene', () => {
    expect(ids('x')).not.toContain('other');
    expect(ids('other')).toEqual([]);
  });

  it('gives each target the names of its ancestors', () => {
    const byId = Object.fromEntries(
      moveIntoTargets(nodes, 'x').map((t) => [t.node.id, t.path])
    );
    expect(byId).toMatchObject({ a: [], b: ['a'], c: ['a', 'b'], e: ['d'] });
  });
});

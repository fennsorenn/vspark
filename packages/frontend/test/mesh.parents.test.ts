/**
 * What belongs to what, in the tab's writes (mesh/docs.ts): a document says its
 * own fields only, and every handed-out document carries its parent
 * (`parentOf`). A move is its own write, one undo step with the fields that go
 * with it.
 */
import { describe, expect, it } from 'vitest';
import { typedCollection } from '@vspark/shared/models';
import {
  createDoc,
  createUnder,
  moveElement,
  projectIdOf,
  putDoc,
  sceneRootOf,
  setField,
} from '../src/mesh/docs';
import {
  childrenIn,
  groupsIn,
  inScene,
  isUnder,
  parentIdOf,
  parentOf,
  rootsIn,
} from '../src/mesh/tree';
import { asDoc, hold, putDoc as seed, testPeer } from './helpers/mesh';

interface Node {
  id: string;
  name?: string;
}
const nodes = () => typedCollection<Node>(testPeer(), 'scene_node');
const up = (id: string) => parentOf(nodes().get(id));
const node = (id: string, parentId: string | null, kind = 'group') => ({
  id,
  name: id,
  kind,
  parentId,
  rootSceneNodeId: 's',
  projectId: 'p',
});
const S = { rtype: 'scene_node', id: 's' };
const A = { rtype: 'scene_node', id: 'a' };

/** Scene s: a, b at its top. */
function scene() {
  seed(nodes(), node('s', null, 'scene'), { undo: false });
  seed(nodes(), node('a', null), { undo: false });
  seed(nodes(), node('b', null), { undo: false });
}

describe('creating', () => {
  it('under the parent given, which the returned document carries', async () => {
    scene();
    const made = await createDoc('scene_node', { id: 'c', name: 'c' }, A);
    expect(parentOf(made)).toEqual(A);
    expect(up('c')).toEqual(A);
    expect(Object.keys(nodes().get('c')!).sort()).toEqual(['id', 'name']);
    createUnder(nodes(), { id: 'top' }, S);
    expect(up('top')).toEqual(S);
  });
});

describe('moving an element', () => {
  it('into another, with fields, and back by one undo', () => {
    scene();
    moveElement('scene_node', 'b', 'a', { name: 'B' });
    expect(up('b')).toEqual(A);
    expect(nodes().get('b')?.name).toBe('B');
    expect(testPeer().undo()).toBe(true);
    expect(up('b')).toEqual(S);
    expect(nodes().get('b')?.name).toBe('b');
    expect(testPeer().undoStatus().canUndo).toBe(false);
  });

  it('to the top of its scene with no parent', () => {
    scene();
    moveElement('scene_node', 'b', 'a');
    moveElement('scene_node', 'b', null);
    expect(up('b')).toEqual(S);
  });

  it('a field write leaves it where it is', () => {
    scene();
    setField('scene_node', 'b', 'name', 'B');
    expect(up('b')).toEqual(S);
    expect(nodes().get('b')?.name).toBe('B');
  });
});

describe('putDoc', () => {
  it('creates a document that is not there, and replaces one that is', () => {
    hold('project', 'p');
    const settings = () =>
      typedCollection<{ id: string; mode: string }>(
        testPeer(),
        'audio_settings'
      );
    const P = { rtype: 'project', id: 'p' };
    putDoc(settings(), { id: 'as:p', mode: 'auto' }, P);
    putDoc(settings(), { id: 'as:p', mode: 'app' }, P);
    expect(settings().get('as:p')?.mode).toBe('app');
    expect(parentOf(settings().get('as:p'))).toEqual(P);
  });
});

describe('the scene and project of an element', () => {
  it('climbs the held documents', () => {
    scene();
    seed(nodes(), node('a1', 'a'));
    expect(sceneRootOf('scene_node', 'a1')).toBe('s');
    expect(projectIdOf(nodes().get('a1'))).toBe('p');
    expect(projectIdOf(nodes().get('s'))).toBe('p');
  });

  it('content of a scene shared with us names no project', () => {
    // Its root hangs off the other home's share document.
    const shared = asDoc('scene_node', node('x', null));
    expect(projectIdOf(shared)).toBeUndefined();
    expect(projectIdOf(undefined)).toBeUndefined();
  });
});

describe('reading a list of documents', () => {
  const list = [
    node('s', null, 'scene'),
    node('a', null),
    node('a1', 'a'),
    { ...node('other', null), rootSceneNodeId: 's2' },
  ].map((n) => asDoc('scene_node', n));
  const byId = (id: string) => list.find((d) => d.id === id)!;

  it('the scene of each, its root listed or not', () => {
    const rootOf = rootsIn(list);
    expect(['s', 'a', 'a1', 'other'].map((i) => rootOf(byId(i)))).toEqual([
      's',
      's',
      's',
      's2',
    ]);
    expect(inScene(list, 's').map((d) => d.id)).toEqual(['s', 'a', 'a1']);
  });

  it('the group of each: none at the top of a scene', () => {
    const groupOf = groupsIn(list);
    expect(['s', 'a', 'a1', 'other'].map((i) => groupOf(byId(i)))).toEqual([
      null,
      null,
      'a',
      null,
    ]);
  });

  it('children and what a document hangs off', () => {
    expect(childrenIn(list, 's').map((d) => d.id)).toEqual(['a']);
    expect(childrenIn(list, 'a').map((d) => d.id)).toEqual(['a1']);
    expect(isUnder(byId('a1'), 'scene_node', 'a')).toBe(true);
    expect(isUnder(byId('a1'), 'compose_layer', 'a')).toBe(false);
    expect(parentIdOf(byId('a1'))).toBe('a');
    expect(parentIdOf(undefined)).toBe('');
  });
});

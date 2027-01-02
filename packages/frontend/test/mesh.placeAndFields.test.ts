/**
 * The mesh manages where a document sits, and until V1b its fields say it too:
 * every write that changes the fields' parent moves the document with it, as
 * one undo step (mesh/docs.ts).
 */
import { describe, expect, it } from 'vitest';
import { typedCollection } from '@vspark/shared/models';
import { createDoc, patchDoc, putDoc, setField } from '../src/mesh/docs';
import { hold, putDoc as seed, testPeer } from './helpers/mesh';

interface Node {
  id: string;
  parentId: string | null;
  name?: string;
}
const nodes = () => typedCollection<Node>(testPeer(), 'scene_node');
const parentOf = (id: string) => testPeer().tree.parentOf(id)?.id;
const node = (id: string, parentId: string | null) => ({
  id,
  name: id,
  kind: 'group',
  parentId,
  rootSceneNodeId: 's',
  projectId: 'p',
});

function scene() {
  seed(nodes(), { ...node('s', null), kind: 'scene' }, { undo: false });
  seed(nodes(), node('a', null), { undo: false });
  seed(nodes(), node('b', null), { undo: false });
}

describe('a document sits where its fields say', () => {
  it('created there', async () => {
    scene();
    await createDoc('scene_node', node('c', 'a'));
    expect(parentOf('c')).toBe('a');
    await createDoc('scene_node', node('top', null));
    expect(parentOf('top')).toBe('s');
  });

  it('moved by a field write, and back by one undo', () => {
    scene();
    setField('scene_node', 'b', 'parentId', 'a');
    expect(parentOf('b')).toBe('a');
    expect(nodes().get('b')?.parentId).toBe('a');
    expect(testPeer().undo()).toBe(true);
    expect(parentOf('b')).toBe('s');
    expect(nodes().get('b')?.parentId).toBeNull();
    expect(testPeer().undoStatus().canUndo).toBe(false);
  });

  it('moved by a patch that names another parent among other fields', () => {
    scene();
    patchDoc('scene_node', 'b', { name: 'B', parentId: 'a' });
    expect(parentOf('b')).toBe('a');
    expect(nodes().get('b')).toMatchObject({ name: 'B', parentId: 'a' });
    testPeer().undo();
    expect(parentOf('b')).toBe('s');
    expect(nodes().get('b')).toMatchObject({ name: 'b', parentId: null });
  });

  it('left alone by a write that names no other parent', () => {
    scene();
    setField('scene_node', 'b', 'name', 'B');
    expect(parentOf('b')).toBe('s');
    expect(nodes().get('b')?.name).toBe('B');
  });
});

describe('putDoc', () => {
  it('moves a document whose fields name another parent', () => {
    scene();
    putDoc(nodes(), node('b', 'a'));
    expect(parentOf('b')).toBe('a');
    expect(nodes().get('b')?.parentId).toBe('a');
  });

  it('creates a document that is not there, and replaces one that is', () => {
    hold('project', 'p');
    const settings = () =>
      typedCollection<{ id: string; projectId: string; mode: string }>(
        testPeer(),
        'audio_settings'
      );
    putDoc(settings(), { id: 'as:p', projectId: 'p', mode: 'auto' });
    putDoc(settings(), { id: 'as:p', projectId: 'p', mode: 'app' });
    expect(settings().get('as:p')?.mode).toBe('app');
    expect(testPeer().tree.parentOf('as:p')?.id).toBe('p');
  });
});

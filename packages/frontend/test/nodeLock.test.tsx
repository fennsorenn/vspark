/**
 * Locking 3D scene nodes (nodeLock.ts): the flag lives in the node's
 * `properties.locked`; bulk locks are one undo step; the Stage tree row,
 * its menus and the node's Properties set it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from 'i18next';
import { fireEvent, renderWithProviders, screen } from './helpers/render';
import { docsOf, seedEditor, testPeer } from './helpers/mesh';
import {
  nodeLockItems,
  nodeLockedNow,
  sceneLockItems,
  setNodesLocked,
  subtreeIds,
  toggleNodesLocked,
} from '../src/components/editor/nodeLock';
import type { ContextMenuItem } from '../src/components/editor/ContextMenu';

vi.mock('../src/components/DialogProvider', () => ({
  useConfirm: () => vi.fn().mockResolvedValue(false),
  useChoose: () => vi.fn().mockResolvedValue(null),
  usePrompt: () => vi.fn().mockResolvedValue(null),
}));
vi.mock('../src/help/HelpButton', () => ({
  HelpButton: () => <span data-testid="mock-help-button" />,
}));

const node = (id: string, parentId: string | null, extra = {}) => ({
  id,
  projectId: 'p1',
  rootSceneNodeId: 's1',
  parentId,
  boneAttachment: null,
  name: id,
  kind: 'group',
  components: {},
  properties: {},
  ...extra,
});

const locked = (id: string) =>
  (
    docsOf<{ id: string; properties?: { locked?: boolean } }>(
      'scene_node'
    ).find((d) => d.id === id)?.properties ?? {}
  ).locked === true;

const t = i18n.getFixedT('en', 'sceneGraph');
const item = (items: ContextMenuItem[], className: string) =>
  items.find(
    (i): i is Extract<ContextMenuItem, { kind: 'item' }> =>
      i.kind === 'item' && i.className === className
  );

beforeEach(() => {
  seedEditor({
    projectId: 'p1',
    scenes: [{ id: 's1', name: 'Scene' }],
    activeSceneId: 's1',
    nodes: [
      node('parent', null),
      node('child', 'parent'),
      node('grandchild', 'child'),
      node('other', null),
    ],
  });
});

describe('node lock', () => {
  it('stores the flag on the node and toggles it', () => {
    expect(nodeLockedNow('parent')).toBe(false);
    toggleNodesLocked(['parent']);
    expect(locked('parent')).toBe(true);
    expect(nodeLockedNow('parent')).toBe(true);
    // No inheritance.
    expect(locked('child')).toBe(false);
    toggleNodesLocked(['parent']);
    expect(locked('parent')).toBe(false);
  });

  it('a mixed selection locks all; then unlocks all', () => {
    setNodesLocked(['parent'], true);
    toggleNodesLocked(['parent', 'other']);
    expect([locked('parent'), locked('other')]).toEqual([true, true]);
    toggleNodesLocked(['parent', 'other']);
    expect([locked('parent'), locked('other')]).toEqual([false, false]);
  });

  it('locks a node with its children as one undo step', () => {
    expect(subtreeIds('parent').sort()).toEqual(
      ['child', 'grandchild', 'parent'].sort()
    );
    item(nodeLockItems(t, 'parent'), 'vs-node-ctx-lock-tree')!.onClick();
    expect(['parent', 'child', 'grandchild'].map(locked)).toEqual([
      true,
      true,
      true,
    ]);
    expect(locked('other')).toBe(false);
    // All locked: Lock with children has nothing left to do.
    expect(
      item(nodeLockItems(t, 'parent'), 'vs-node-ctx-lock-tree')!.disabled
    ).toBe(true);
    testPeer().undo();
    expect(['parent', 'child', 'grandchild'].map(locked)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it('a leaf has no "with children" entries', () => {
    const items = nodeLockItems(t, 'other');
    expect(item(items, 'vs-node-ctx-lock')?.label).toBe('Lock');
    expect(item(items, 'vs-node-ctx-lock-tree')).toBeUndefined();
  });

  it('locks and unlocks every node of a scene, not the scene', () => {
    const items = sceneLockItems(t, 's1');
    expect(item(items, 'vs-scene-ctx-unlock-all')!.disabled).toBe(true);
    item(items, 'vs-scene-ctx-lock-all')!.onClick();
    expect(['parent', 'child', 'grandchild', 'other'].every(locked)).toBe(true);
    expect(locked('s1')).toBe(false);
    item(sceneLockItems(t, 's1'), 'vs-scene-ctx-unlock-all')!.onClick();
    expect(['parent', 'other'].some(locked)).toBe(false);
  });
});

describe('node lock UI', () => {
  it('the Properties checkbox locks the selected node', async () => {
    const { PropertiesPanel } =
      await import('../src/components/editor/PropertiesPanel');
    seedEditor({ selectedNodeId: 'other', leftTab: 'scene' });
    const { container } = renderWithProviders(<PropertiesPanel />);
    const box = container.querySelector<HTMLInputElement>(
      '.vs-node-lock-checkbox'
    )!;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    expect(locked('other')).toBe(true);
    expect(screen.getByText('Lock node')).toBeTruthy();
  });
});

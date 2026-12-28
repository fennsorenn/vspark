/**
 * Multi-selection: the pure click rules (store/listSelection.ts) and the
 * store slice that keeps the per-kind primary fields in step.
 */
import { beforeEach, describe, expect, test } from 'vitest';
import {
  elementRoots,
  inOrder,
  nextSelection,
  pruneSelection,
  selectModeOf,
} from '../src/store/listSelection';
import { useEditorStore } from '../src/store/editorStore';

const ORDER = ['a', 'b', 'c', 'd', 'e'];

describe('selectModeOf', () => {
  test('maps modifier keys to modes', () => {
    expect(selectModeOf({})).toBe('replace');
    expect(selectModeOf({ ctrlKey: true })).toBe('toggle');
    expect(selectModeOf({ metaKey: true })).toBe('toggle');
    expect(selectModeOf({ shiftKey: true })).toBe('range');
    expect(selectModeOf({ shiftKey: true, ctrlKey: true })).toBe('add-range');
  });
});

describe('nextSelection', () => {
  test('a plain click selects only that item', () => {
    const s = nextSelection(
      { ids: ['a', 'b'], anchor: 'a', primary: 'b' },
      'c',
      'replace'
    );
    expect(s).toEqual({ ids: ['c'], anchor: 'c', primary: 'c' });
  });

  test('toggle adds, and removes with the primary falling back', () => {
    let s = nextSelection(undefined, 'a', 'replace');
    s = nextSelection(s, 'c', 'toggle');
    expect(s.ids).toEqual(['a', 'c']);
    expect(s.primary).toBe('c');
    s = nextSelection(s, 'c', 'toggle');
    expect(s.ids).toEqual(['a']);
    expect(s.primary).toBe('a');
    s = nextSelection(s, 'a', 'toggle');
    expect(s.ids).toEqual([]);
    expect(s.primary).toBeNull();
  });

  test('a range runs from the anchor, in either direction, and keeps it', () => {
    let s = nextSelection(undefined, 'b', 'replace');
    s = nextSelection(s, 'd', 'range', ORDER);
    expect(s.ids).toEqual(['b', 'c', 'd']);
    expect(s.anchor).toBe('b');
    expect(s.primary).toBe('d');
    s = nextSelection(s, 'a', 'range', ORDER);
    expect(s.ids).toEqual(['a', 'b']);
  });

  test('Ctrl+Shift adds the range to the selection', () => {
    let s = nextSelection(undefined, 'a', 'replace');
    s = nextSelection(s, 'd', 'toggle');
    s = nextSelection(s, 'e', 'add-range', ORDER);
    expect(s.ids).toEqual(['a', 'd', 'e']);
  });

  test('a range without a known anchor selects just the item', () => {
    const s = nextSelection(undefined, 'c', 'range', ORDER);
    expect(s).toEqual({ ids: ['c'], anchor: 'c', primary: 'c' });
  });
});

describe('pruneSelection / inOrder', () => {
  test('drops gone ids and keeps the object when nothing went', () => {
    const cur = { ids: ['a', 'b', 'c'], anchor: 'b', primary: 'c' };
    expect(pruneSelection(cur, () => true)).toBe(cur);
    expect(pruneSelection(cur, (id) => id !== 'c' && id !== 'b')).toEqual({
      ids: ['a'],
      anchor: null,
      primary: 'a',
    });
  });

  test('sorts ids into visual order', () => {
    expect(inOrder(['d', 'x', 'a'], ORDER)).toEqual(['a', 'd', 'x']);
  });
});

describe('store selections', () => {
  beforeEach(() => {
    useEditorStore.setState({
      selections: {},
      selectedNodeId: null,
      selectedComposeLayerId: null,
    });
  });

  test('select moves the primary field along', () => {
    const s = useEditorStore.getState();
    s.select('scene_node', 'a', 'replace');
    useEditorStore.getState().select('scene_node', 'c', 'toggle');
    let st = useEditorStore.getState();
    expect(st.selections.scene_node?.ids).toEqual(['a', 'c']);
    expect(st.selectedNodeId).toBe('c');
    st.select('scene_node', 'c', 'toggle');
    st = useEditorStore.getState();
    expect(st.selectedNodeId).toBe('a');
  });

  test('the old single setter replaces the set, or focuses within it', () => {
    const s = useEditorStore.getState();
    s.setSelection('scene_node', ['a', 'b']);
    useEditorStore.getState().selectNode('a');
    expect(useEditorStore.getState().selections.scene_node?.ids).toEqual([
      'a',
      'b',
    ]);
    useEditorStore.getState().selectNode('x');
    expect(useEditorStore.getState().selections.scene_node?.ids).toEqual(['x']);
    useEditorStore.getState().selectNode(null);
    expect(useEditorStore.getState().selections.scene_node?.ids).toEqual([]);
  });

  test('nodes and layers are never multi-selected together; files are apart', () => {
    const s = useEditorStore.getState();
    s.setSelection('scene_node', ['a', 'b']);
    useEditorStore.getState().setSelection('asset', ['f1', 'f2']);
    useEditorStore.getState().select('compose_layer', 'L', 'replace');
    const st = useEditorStore.getState();
    expect(st.selections.scene_node).toBeUndefined();
    expect(st.selections.compose_layer?.ids).toEqual(['L']);
    expect(st.selectedComposeLayerId).toBe('L');
    expect(st.selections.asset?.ids).toEqual(['f1', 'f2']);
  });

  test('pruneSelection drops deleted ids', () => {
    useEditorStore.getState().setSelection('asset', ['f1', 'f2']);
    useEditorStore.getState().pruneSelection('asset', (id) => id === 'f2');
    expect(useEditorStore.getState().selections.asset?.ids).toEqual(['f2']);
  });
});

describe('elementRoots', () => {
  const sel = (ids: string[], primary: string) => ({
    ids,
    anchor: primary,
    primary,
  });
  test('nothing selected', () => {
    expect(
      elementRoots({
        selectedComposeLayerId: null,
        selectedNodeId: null,
        selections: {},
      })
    ).toBeNull();
  });
  test('compose layers take precedence over scene nodes', () => {
    expect(
      elementRoots({
        selectedComposeLayerId: 'l1',
        selectedNodeId: 'n1',
        selections: { compose_layer: sel(['l1', 'l2'], 'l1') },
      })
    ).toEqual({ rootKind: 'compose_layer', ids: ['l1', 'l2'] });
  });
  test('a single primary when the set does not include it', () => {
    expect(
      elementRoots({
        selectedComposeLayerId: null,
        selectedNodeId: 'n3',
        selections: { scene_node: sel(['n1', 'n2'], 'n1') },
      })
    ).toEqual({ rootKind: 'scene_node', ids: ['n3'] });
  });
  test('several scene nodes', () => {
    expect(
      elementRoots({
        selectedComposeLayerId: null,
        selectedNodeId: 'n2',
        selections: { scene_node: sel(['n1', 'n2'], 'n2') },
      })
    ).toEqual({ rootKind: 'scene_node', ids: ['n1', 'n2'] });
  });
});

describe('ui action select_entity with ids', () => {
  test('selects several layers, the last one shown', () => {
    useEditorStore.getState().dispatchUiAction({
      type: 'select_entity',
      entityKind: 'compose_layer',
      ids: ['l1', 'l2', 7],
    });
    const s = useEditorStore.getState();
    expect(s.selections.compose_layer?.ids).toEqual(['l1', 'l2']);
    expect(s.selectedComposeLayerId).toBe('l2');
  });
});

describe('ui action select_entity scene', () => {
  test('clears the node and behavior so scene settings show', () => {
    useEditorStore.setState({
      selectedNodeId: 'n1',
      selectedBehaviorId: 'b1',
      sceneSelected: false,
    } as never);
    useEditorStore.getState().dispatchUiAction({
      type: 'select_entity',
      entityKind: 'scene',
      id: 's1',
    });
    const s = useEditorStore.getState();
    expect(s.selectedNodeId).toBeNull();
    expect(s.selectedBehaviorId).toBeNull();
    expect(s.sceneSelected).toBe(true);
    expect(s.activeSceneId).toBe('s1');
  });
});

/**
 * The editor-wide Delete key deletes the selected element only from the
 * Stage and Compose views (U180): in the Logic canvas and the Actions tab
 * Delete belongs to their own items, not to the element still selected
 * behind them.
 */
import { describe, expect, it } from 'vitest';
import {
  behaviorPanelHidesNode,
  deleteKeyDeletesElement,
} from '../src/hooks/useDeleteElement';
import { OWN_CLIPBOARD_KEYS_CLASS } from '../src/clipboard';

describe('Delete key reach (U180)', () => {
  it('acts in the Stage and Compose views', () => {
    expect(deleteKeyDeletesElement('scene', document.body)).toBe(true);
    expect(deleteKeyDeletesElement('compose', document.body)).toBe(true);
  });

  it('leaves the Logic and Actions tabs alone', () => {
    expect(deleteKeyDeletesElement('graphs', document.body)).toBe(false);
    expect(deleteKeyDeletesElement('actions', document.body)).toBe(false);
  });

  it('leaves keys inside a canvas with its own keys alone', () => {
    const canvas = document.createElement('div');
    canvas.className = OWN_CLIPBOARD_KEYS_CLASS;
    const inner = document.createElement('div');
    canvas.appendChild(inner);
    expect(deleteKeyDeletesElement('scene', inner)).toBe(false);
  });
});

describe('a behavior panel in place of the node (B14)', () => {
  const st = (over: Record<string, unknown> = {}) => ({
    leftTab: 'scene' as const,
    selectedBehaviorId: 'b1',
    selectedNodeId: 'n1',
    selections: {},
    ...over,
  });

  it('keeps the element keys off the node it hides', () => {
    expect(behaviorPanelHidesNode(st())).toBe(true);
  });

  it('acts as before with no behavior open', () => {
    expect(behaviorPanelHidesNode(st({ selectedBehaviorId: null }))).toBe(
      false
    );
  });

  it('leaves other tabs alone', () => {
    expect(behaviorPanelHidesNode(st({ leftTab: 'compose' }))).toBe(false);
  });

  it('several selected nodes keep their panel and keys', () => {
    expect(
      behaviorPanelHidesNode(
        st({ selections: { scene_node: { ids: ['n1', 'n2'] } } })
      )
    ).toBe(false);
  });
});

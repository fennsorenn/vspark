import { describe, it, expect } from 'vitest';
import {
  ACTION_KIND,
  ACTION_KINDS,
  actionGraphId,
  actionGraphStatus,
  actionKind,
  buildActionGraph,
  changesShape,
  formatHotkeyCombo,
  graphFingerprint,
  normalizeActionSettings,
  templateFingerprint,
} from '../src/actions';
import { toDescriptorDoc, type GraphDescriptor } from '../src/signal';

/** A hotkey action: trigger + response steps (the former Hotkey kind). */
const hk = (over: Record<string, unknown> = {}) =>
  normalizeActionSettings({ trigger: { type: 'hotkey', shortcut: { key: 'F8' } }, steps: [{ type: 'play_clip' }], ...over });
const preview = (s: Record<string, unknown>) => actionKind(ACTION_KIND)!.preview(hk(s));

describe('action kind registry', () => {
  it('has the trigger → steps kind (plugin kinds of the former API join it)', () => {
    expect(ACTION_KINDS.map((k) => k.kind)).toEqual([ACTION_KIND]);
  });
  it('derives the graph id from the action id', () => {
    expect(actionGraphId('a1')).toBe('a1-graph');
  });
  it('unknown kinds build an empty graph', () => {
    expect(buildActionGraph('nope', {}, 'g', 'L').nodes).toEqual([]);
  });
});

describe('fingerprint', () => {
  const base = buildActionGraph(ACTION_KIND, hk(), 'g', 'L');

  it('ignores node positions, graph id/label and the document form', () => {
    const moved: GraphDescriptor = {
      ...base,
      id: 'other',
      label: 'Other',
      nodes: base.nodes.map((n) => ({ ...n, position: { x: 999, y: -5 } })).reverse(),
      edges: [...base.edges].reverse(),
    };
    expect(graphFingerprint(moved)).toBe(graphFingerprint(base));
    expect(graphFingerprint(toDescriptorDoc(base))).toBe(graphFingerprint(base));
  });

  it('changes on a config edit, an added node or a removed edge', () => {
    const fp = graphFingerprint(base);
    const cfgEdit = { ...base, nodes: base.nodes.map((n) => (n.id === 'hotkey' ? { ...n, defaultConfig: { key: 'F1' } } : n)) };
    expect(graphFingerprint(cfgEdit)).not.toBe(fp);
    expect(graphFingerprint({ ...base, nodes: [...base.nodes, { id: 'x', kind: 'log', position: { x: 0, y: 0 } }] })).not.toBe(fp);
    expect(graphFingerprint({ ...base, edges: base.edges.slice(1) })).not.toBe(fp);
    expect(graphFingerprint(null)).toBe(graphFingerprint({ id: '', label: '', readonly: false, nodes: [], edges: [] }));
  });

  it('value settings do not change the template output; shape settings do', () => {
    const a = hk({ steps: [{ type: 'play_clip', clipId: 'c1' }] });
    const b = hk({ trigger: { type: 'hotkey', shortcut: { key: 'F9', ctrl: true } }, steps: [{ type: 'play_clip', clipId: 'c2' }] });
    expect(templateFingerprint(ACTION_KIND, a)).toBe(templateFingerprint(ACTION_KIND, b));
    expect(changesShape(ACTION_KIND, a, b)).toBe(false);
    expect(changesShape(ACTION_KIND, a, hk({ steps: [{ type: 'spawn_clip' }] }))).toBe(true);
    // The step mode only matters with more than one step.
    expect(changesShape(ACTION_KIND, a, { ...a, stepMode: 'cycle' })).toBe(false);
    const two = hk({ steps: [{ type: 'play_clip' }, { type: 'play_clip' }] });
    expect(changesShape(ACTION_KIND, two, { ...two, stepMode: 'cycle' })).toBe(true);
  });

  it('status: modified, template update available, missing graph', () => {
    const settings = hk();
    const fp = templateFingerprint(ACTION_KIND, settings);
    const graph = buildActionGraph(ACTION_KIND, settings, 'g', 'L');
    const action = { kind: ACTION_KIND, settings, templateFingerprint: fp };
    expect(actionGraphStatus(action, graph)).toEqual({ missingGraph: false, modified: false, templateUpdateAvailable: false });
    expect(actionGraphStatus(action, { ...graph, edges: graph.edges.slice(1) }).modified).toBe(true);
    expect(actionGraphStatus({ ...action, settings: hk({ steps: [{ type: 'spawn_clip' }] }) }, graph).templateUpdateAvailable).toBe(true);
    expect(actionGraphStatus(action, null)).toEqual({ missingGraph: true, modified: false, templateUpdateAvailable: false });
    expect(actionGraphStatus({ kind: ACTION_KIND, settings }, graph).modified).toBe(true);
  });
});

describe('preview', () => {
  it('shows the trigger and each step with its references', () => {
    const p = preview({
      trigger: { type: 'hotkey', shortcut: { key: 'F8', ctrl: true, shift: true } },
      steps: [{ type: 'play_clip', clipId: 'c1' }],
    });
    expect(p.headline).toEqual([{ t: 'text', text: 'Ctrl + Shift + F8' }]);
    expect(p.lines).toEqual([[{ t: 'msg', key: 'responses.play_clip' }, { t: 'ref', ref: 'clip', id: 'c1' }]]);
  });

  it('marks a missing shortcut, trigger, step and step type', () => {
    expect(preview({ trigger: { type: 'hotkey' } }).headline).toEqual([{ t: 'msg', key: 'preview.noShortcut' }]);
    expect(preview({ trigger: null }).headline[0]).toEqual({ t: 'msg', key: 'preview.noTrigger' });
    expect(preview({ steps: [] }).lines).toEqual([[{ t: 'msg', key: 'preview.noStep' }]]);
    expect(preview({ steps: [{}] }).lines).toEqual([[{ t: 'msg', key: 'preview.noResponse' }]]);
    expect(preview({ steps: [{ type: 'gone_step' }] }).lines[0]).toEqual([{ t: 'msg', key: 'preview.missingStep', params: { type: 'gone_step' } }]);
  });

  it('numbers steps in cycle mode', () => {
    const c = preview({ stepMode: 'cycle', steps: [{ type: 'play_clip' }, { type: 'play_clip' }, { type: 'play_clip' }] });
    expect(c.headline).toContainEqual({ t: 'msg', key: 'preview.cycle', params: { n: 3 } });
    expect(c.lines[1]![0]).toEqual({ t: 'msg', key: 'preview.position', params: { n: 2 } });
  });

  it('summarizes every response step', () => {
    const line = (step: Record<string, unknown>) => preview({ steps: [step] }).lines[0];
    expect(line({ type: 'set_expression', nodeId: 'n1', expression: 'happy' })).toEqual([
      { t: 'msg', key: 'responses.set_expression' },
      { t: 'ref', ref: 'sceneNode', id: 'n1' },
      { t: 'text', text: 'happy' },
    ]);
    expect(line({ type: 'set_property', targetId: 'n1', paramPath: 'visible', value: false })).toContainEqual({ t: 'text', text: 'visible = false' });
    expect(line({ type: 'set_layer_property', targetId: 'l1', paramPath: 'x', value: 4 })).toContainEqual({ t: 'ref', ref: 'composeLayer', id: 'l1' });
    expect(line({ type: 'control_media', target: 'v1', action: 'pause' })).toEqual([
      { t: 'msg', key: 'responses.control_media' },
      { t: 'ref', ref: 'sceneEntity', id: 'v1' },
      { t: 'msg', key: 'mediaAction.pause' },
    ]);
    expect(line({ type: 'set_behavior_enabled', behaviorId: 'b1' })).toEqual([
      { t: 'msg', key: 'responses.set_behavior_enabled' },
      { t: 'ref', ref: 'behavior', id: 'b1' },
      { t: 'msg', key: 'behaviorMode.toggle' },
    ]);
    expect(line({ type: 'set_behavior_enabled', behaviorId: 'b1', mode: 'off' })).toContainEqual({ t: 'msg', key: 'behaviorMode.off' });
    expect(line({ type: 'play_sound', assetId: 'snd', volume: 0.5 })).toEqual([
      { t: 'msg', key: 'responses.play_sound' },
      { t: 'ref', ref: 'asset', id: 'snd' },
    ]);
    expect(line({ type: 'play_video', target: 'v1', assetId: 'vid' })).toEqual([
      { t: 'msg', key: 'responses.play_video' },
      { t: 'ref', ref: 'asset', id: 'vid' },
      { t: 'ref', ref: 'sceneEntity', id: 'v1' },
    ]);
    expect(line({ type: 'spawn_clip' })).toEqual([{ t: 'msg', key: 'responses.spawn_clip' }]);
    expect(line({ type: 'reply', template: 'hi' })).toEqual([{ t: 'text', text: '“hi”' }]);
    expect(line({ type: 'send_trigger', name: 'go' })).toEqual([{ t: 'msg', key: 'preview.trigger', params: { name: 'go' } }]);
  });

  it('shows the options the trigger supports', () => {
    const p = preview({
      trigger: { type: 'chat_command', command: 'hi' },
      steps: [{ type: 'reply' }],
      options: { minRank: 'mod', cooldown: { seconds: 5 }, userCooldown: { seconds: 30 }, counter: { enabled: true } },
    });
    expect(p.headline).toEqual([
      { t: 'text', text: '!hi' },
      { t: 'msg', key: 'preview.rank.mod' },
      { t: 'msg', key: 'preview.cooldown', params: { s: 5 } },
      { t: 'msg', key: 'preview.userCooldown', params: { s: 30 } },
      { t: 'msg', key: 'preview.counterOwn' },
    ]);
    // A hotkey has no rank and no user: those options are not shown.
    expect(preview({ options: { minRank: 'mod', userCooldown: { seconds: 30 } } }).headline).toEqual([{ t: 'text', text: 'F8' }]);
  });

  it('formats combos like the Macros recorder', () => {
    expect(formatHotkeyCombo({ key: 'UP ARROW', alt: true, meta: true })).toBe('Alt + Meta + Up Arrow');
    expect(formatHotkeyCombo({ key: ' ' })).toBe('');
    expect(formatHotkeyCombo({})).toBe('');
  });
});

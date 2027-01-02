/**
 * Names already in use in a project (variables, scopes, cooldown groups,
 * named triggers), and the unique names a new Goal or timer gets on
 * placement — @vspark/shared/placement (moved from the editor 2026-12-22).
 */
import { asDoc } from './helpers/docs.js';
import { withParent } from '@fennsorenn/mesh';
import { describe, expect, it } from 'vitest';
import {
  COOLDOWN_SCOPE,
  graphProject,
  placementDefaults,
  renameTriggerBase,
  renameVariable,
  scopeOptions,
  triggerBases,
  triggerNames,
  uniqueName,
  variableNames,
  type ProjectDocs,
} from '../src/placement';

const node = (
  id: string,
  kind: string,
  defaultConfig: Record<string, unknown> = {}
) => ({
  id,
  kind,
  position: { x: 0, y: 0 },
  defaultConfig,
});

const project = (id: string) => ({ rtype: 'project', id });

const docs: ProjectDocs = {
  variables: [
    asDoc('variable', {
      id: 'v1',
      projectId: 'p1',
      scope: '',
      name: 'score',
      value: 1,
    }),
    asDoc('variable', {
      id: 'v2',
      projectId: 'p2',
      scope: '',
      name: 'elsewhere',
      value: 1,
    }),
    asDoc('variable', {
      id: 'v3',
      projectId: 'p1',
      scope: 'g1',
      name: 'countdown',
      value: {},
    }),
  ],
  logic: [
    asDoc('logic', {
      id: 'g1',
      ownerKind: 'compose_layer',
      ownerId: 'layer1',
      name: 'Countdown',
      descriptor: {
        nodes: {
          lid: node('lid', 'logic_id'),
          dl: node('dl', 'deadline', { name: 'countdown' }),
          get: node('get', 'variable', { name: 'goal' }),
          wired: node('wired', 'set_variable', { name: 'mystery' }),
          src: node('src', 'text_format'),
          cd: node('cd', 'cooldown', { group: 'chat' }),
          on: node('on', 'on_trigger', { name: 'countdown start' }),
          send: node('send', 'send_trigger', { name: 'alert' }),
        },
        edges: {
          a: {
            fromNodeId: 'lid',
            fromPort: 'id',
            toNodeId: 'dl',
            toPort: 'scope',
            kind: 'value',
          },
          b: {
            fromNodeId: 'src',
            fromPort: 'text',
            toNodeId: 'wired',
            toPort: 'scope',
            kind: 'value',
          },
        },
      },
    }),
    asDoc('logic', {
      id: 'g2',
      ownerKind: 'project',
      ownerId: 'p2',
      name: 'Other',
      descriptor: { nodes: {}, edges: {} },
    }),
    asDoc('logic', {
      id: 'g3',
      ownerKind: 'behavior',
      ownerId: 'b1',
      name: 'Behavior graph',
      descriptor: {
        nodes: { t: node('t', 'on_trigger', { name: 'wave' }) },
        edges: {},
      },
    }),
  ],
  actions: [
    asDoc('action', {
      id: 'a1',
      projectId: 'p1',
      settings: {
        counter: { name: 'deaths' },
        cooldown: { group: 'hype' },
        trigger: 'clip',
      },
    }),
  ],
  lookup: (rtype, id) =>
    ({
      'compose_layer:layer1': withParent({}, project('p1')),
      'behavior:b1': withParent({}, { rtype: 'scene_node', id: 'n1' }),
      'scene_node:n1': withParent({}, project('p1')),
    })[`${rtype}:${id}`],
};

describe('names in use', () => {
  it('variables per scope: stored ones, node names and action counters', () => {
    expect(variableNames('p1', '', docs)).toEqual(['deaths', 'goal', 'score']);
    // The deadline's scope is wired from This Logic: the graph's id.
    expect(variableNames('p1', 'g1', docs)).toEqual(['countdown']);
    // A scope wired from something else is unknown: not listed anywhere.
    expect(variableNames('p1', '', docs)).not.toContain('mystery');
    expect(variableNames('p1', COOLDOWN_SCOPE, docs)).toEqual(['chat', 'hype']);
  });

  it('triggers sent or listened for, and their timer bases', () => {
    const names = triggerNames('p1', docs);
    expect(names).toEqual(['alert', 'clip', 'countdown start', 'wave']);
    expect(triggerBases(names)).toEqual(['countdown']);
  });

  it('scopes: shared plus each graph of the project by name', () => {
    expect(scopeOptions('p1', docs, 'Shared')).toEqual([
      { value: '', label: 'Shared' },
      { value: 'g3', label: 'Behavior graph' },
      { value: 'g1', label: 'Countdown' },
    ]);
  });

  it('a new name is the first free one', () => {
    expect(uniqueName('goal', ['score'])).toBe('goal');
    expect(uniqueName('goal', ['goal', 'goal 2'])).toBe('goal 3');
  });
});

describe('placing a goal', () => {
  it('renames its shared variable everywhere in the payload, nothing else', () => {
    const payload = {
      logic: [
        {
          descriptor: {
            nodes: [
              node('get', 'variable', { name: 'goal' }),
              node('inc', 'increment_variable', { name: 'goal' }),
              node('priv', 'variable', { name: 'goal', scope: 'x' }),
              node('sd', 'set_data', { name: 'goal' }),
            ],
          },
        },
      ],
    };
    const out = renameVariable(payload, 'goal', 'goal 2');
    const names = out.logic[0].descriptor.nodes.map(
      (n) => n.defaultConfig.name
    );
    expect(names).toEqual(['goal 2', 'goal 2', 'goal', 'goal']);
    // The fetched payload itself is left alone.
    expect(payload.logic[0].descriptor.nodes[0].defaultConfig.name).toBe(
      'goal'
    );
    expect(renameVariable(payload, 'goal', 'goal')).toBe(payload);
  });
});

describe('placing a timer', () => {
  it('renames its control triggers to the new base, nothing else', () => {
    const payload = {
      logic: [
        {
          descriptor: {
            nodes: [
              node('tStart', 'on_trigger', { name: 'countdown start' }),
              node('tReset', 'on_trigger', { name: 'countdown reset' }),
              node('done', 'send_trigger', { name: '' }),
              node('other', 'on_trigger', { name: 'countdowns start' }),
              node('fmt', 'text_format', { name: 'countdown start' }),
            ],
          },
        },
      ],
    };
    const out = renameTriggerBase(payload, 'countdown', 'countdown 2');
    expect(
      out.logic[0].descriptor.nodes.map((n) => n.defaultConfig.name)
    ).toEqual([
      'countdown 2 start',
      'countdown 2 reset',
      '',
      'countdowns start',
      'countdown start',
    ]);
    expect(renameTriggerBase(payload, 'x', 'x')).toBe(payload);
    // The base to use: the first free one among those in use.
    expect(
      uniqueName('countdown', triggerBases(['countdown start', 'alert']))
    ).toBe('countdown 2');
  });
});

describe('placementDefaults: a new widget from the library', () => {
  const goalPayload = {
    composeLayers: [
      {
        presetId: 'l1',
        config: {
          look: { id: 'builtin:goal.bar', vars: {} },
          composite: { type: 'goal', parts: { panel: '__preset:l1' } },
        },
      },
    ],
    logic: [
      { descriptor: { nodes: [node('get', 'variable', { name: 'goal' })] } },
    ],
  };
  const theme = {
    id: 't',
    name: 'T',
    sourceId: '',
    version: '',
    order: 'a0',
    own: false,
    vars: {},
    defaults: { goal: 'mine' },
  };

  it('a goal gets the first free variable and the theme look', () => {
    const out = placementDefaults(goalPayload, {
      projectId: 'p1',
      themes: [theme],
      docs, // 'goal' is in use in p1
    });
    expect(out.logic[0].descriptor.nodes[0].defaultConfig.name).toBe('goal 2');
    expect(out.composeLayers[0].config.look).toEqual({ id: 'mine', vars: {} });
  });

  it('a timer gets the first free trigger base; elsewhere names are free', () => {
    const timer = {
      composeLayers: [
        {
          presetId: 'l1',
          config: {
            composite: { type: 'countdown', parts: { panel: '__preset:l1' } },
          },
        },
      ],
      logic: [
        {
          descriptor: {
            nodes: [node('s', 'on_trigger', { name: 'countdown start' })],
          },
        },
      ],
    };
    const ctx = { themes: [], docs };
    expect(
      placementDefaults(timer, { ...ctx, projectId: 'p1' }).logic[0].descriptor
        .nodes[0].defaultConfig.name
    ).toBe('countdown 2 start');
    // Another project: nothing taken, nothing renamed.
    expect(
      placementDefaults(goalPayload, { ...ctx, projectId: 'p9' }).logic[0]
        .descriptor.nodes[0].defaultConfig.name
    ).toBe('goal');
  });
});

describe('graphProject: a graph belongs to its owner', () => {
  const on = (rtype: string, id: string) => withParent({}, { rtype, id });
  const lookup: ProjectDocs['lookup'] = (rtype, id) =>
    ({
      'action:a1': on('project', 'pa'),
      'scene_node:s1': on('project', 'pn'),
      'scene_node:n1': on('scene_node', 's1'),
      'behavior:b1': on('scene_node', 'n1'),
      'behavior:b2': {},
    })[`${rtype}:${id}`];
  it('climbs to the project', () => {
    const g = (rtype: string, id: string) =>
      graphProject(on(rtype, id), lookup);
    expect(g('project', 'p1')).toBe('p1');
    expect(g('action', 'a1')).toBe('pa');
    expect(g('scene_node', 'n1')).toBe('pn');
    expect(g('behavior', 'b1')).toBe('pn');
    expect(g('behavior', 'b2')).toBe('');
    expect(g('compose_layer', 'gone')).toBe('');
    expect(graphProject({}, lookup)).toBe('');
  });
});

describe('placementDefaults: text layers and 3D widgets', () => {
  const theme = {
    id: 't',
    name: 'T',
    sourceId: '',
    version: '',
    order: 'a0',
    own: false,
    vars: {},
    defaults: { text: 'caption', chat_overlay_3d: 'chat3d' },
  };
  it('a text layer takes the theme text look; a 3D widget its own', () => {
    const out = placementDefaults(
      {
        composeLayers: [
          { presetId: 't1', kind: 'text', config: { fontFamily: 'Serif' } },
          { presetId: 't2', kind: 'text', config: { look: { id: 'kept' } } },
        ],
        sceneNodes: [
          {
            presetId: 'n1',
            properties: {
              composite: {
                type: 'chat_overlay_3d',
                parts: { panel: '__preset:n1' },
              },
            },
            componentsBag: { feed: {} },
          },
        ],
      },
      { projectId: 'p1', themes: [theme], docs }
    );
    expect(out.composeLayers[0].config).toEqual({
      look: { id: 'caption', vars: {} },
    });
    expect(out.composeLayers[1].config.look).toEqual({ id: 'kept' });
    expect(
      (out.sceneNodes[0].componentsBag.feed as { look?: unknown }).look
    ).toEqual({ id: 'chat3d', vars: {} });
  });
});

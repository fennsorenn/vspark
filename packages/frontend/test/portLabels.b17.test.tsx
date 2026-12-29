/**
 * Plain port and setting names (plan ux-layout-b-bundles B17, decision 41):
 * built-in kinds from the `signalNodes` namespace (kind name → shared name →
 * humanized id), plugin kinds from their descriptor, user-typed names as
 * typed. That every built-in port and setting has a name in en and de is
 * checked on the backend (`signal.portLabels.test.ts`), which can read the
 * node registry.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { ReactFlowProvider } from '@xyflow/react';
import type { NodeKindMeta } from '@vspark/shared/signal';
import { cleanup, i18n, renderWithProviders, screen } from './helpers/render';
import {
  portLabel,
  settingLabel,
  PORT_PATTERN_KEYS,
  type LabelKind,
  type LabelT,
} from '../src/components/editor/signal/portLabel';
import {
  SignalNodeCard,
  type SignalNodeData,
} from '../src/components/editor/signal/SignalNodeCard';
import { GraphWireProperties } from '../src/components/editor/signal/GraphWireProperties';
import { useLogicViewStore } from '../src/store/logicViewStore';

const t = ((keys: string[], opts: { defaultValue: string; n?: number }) =>
  i18n.t(keys, { ns: 'signalNodes', ...opts })) as LabelT;

const port = (name: string, typeTag = 'String', transport = 'value') =>
  ({ name, typeTag, transport }) as NodeKindMeta['inputPorts'][number];

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage('en');
});

describe('portLabel / settingLabel', () => {
  it('uses the shared name, then the kind’s own, then the humanized id', () => {
    const ifElse: LabelKind = { kind: 'if_else' };
    expect(portLabel(t, ifElse, 'condition', 'input')).toBe('Condition');
    expect(portLabel(t, ifElse, 'then', 'output')).toBe('Then');
    // The kind's own name wins over the shared one.
    expect(portLabel(t, { kind: 'cooldown' }, 'out', 'output')).toBe('Passed');
    expect(portLabel(t, { kind: 'viseme_passthrough' }, 'out', 'output')).toBe(
      'Visemes'
    );
    // An output can read differently than the input of the same name.
    const random: LabelKind = { kind: 'random' };
    expect(portLabel(t, random, 'fire', 'input')).toBe('Run');
    expect(portLabel(t, random, 'fire', 'output')).toBe('Picked');
    // Nothing known: the id in words.
    expect(portLabel(t, ifElse, 'someNewPort', 'input')).toBe('Some new port');
    expect(settingLabel(t, { kind: 'on_pose_broadcast' }, 'priority')).toBe(
      'Priority'
    );
    expect(settingLabel(t, { kind: 'x' }, 'fooBar')).toBe('Foo bar');
  });

  it('is German in German', async () => {
    await i18n.changeLanguage('de');
    expect(portLabel(t, { kind: 'if_else' }, 'condition', 'input')).toBe(
      'Bedingung'
    );
    expect(portLabel(t, { kind: 'cooldown' }, 'out', 'output')).toBe(
      'Durchgelassen'
    );
    expect(settingLabel(t, { kind: 'pose_ik_targets' }, 'smoothing')).toBe(
      'Glättung'
    );
  });

  it('plugin kinds take their descriptor’s names, else the humanized id', () => {
    const plugin: LabelKind = {
      kind: 'myplug_greet',
      plugin: 'myplug',
      display: {
        label: 'Greet',
        tags: [],
        color: '#333',
        portLabels: { fire: 'Say hello' },
        settingLabels: { maxLen: 'Longest greeting' },
      },
    };
    expect(portLabel(t, plugin, 'fire', 'input')).toBe('Say hello');
    // No shared vspark names for a plugin's ports.
    expect(portLabel(t, plugin, 'in', 'input')).toBe('In');
    expect(portLabel(t, plugin, 'userName', 'output')).toBe('User name');
    expect(settingLabel(t, plugin, 'maxLen')).toBe('Longest greeting');
  });

  it('keeps names the user typed as typed', () => {
    const fmt: LabelKind = {
      kind: 'text_format',
      inputPorts: [port('template'), port('values', 'Any')],
      outputPorts: [port('text')],
    };
    expect(portLabel(t, fmt, 'userName', 'input')).toBe('userName');
    expect(portLabel(t, fmt, 'template', 'input')).toBe('Template');
    const regex: LabelKind = {
      kind: 'regex',
      inputPorts: [port('text'), port('pattern'), port('flags')],
      outputPorts: [port('matched', 'Bool'), port('groups', 'Any')],
    };
    expect(portLabel(t, regex, 'target_user', 'output')).toBe('target_user');
    expect(portLabel(t, regex, 'groups', 'output')).toBe('Parts');
  });

  it('names ports a kind adds from a fixed pattern', async () => {
    const cycle: LabelKind = { kind: 'cycle' };
    expect(portLabel(t, cycle, 'out0', 'output')).toBe('Output 1');
    expect(portLabel(t, cycle, 'out2', 'output')).toBe('Output 3');
    expect(portLabel(t, cycle, 'in', 'input')).toBe('Input');
    // Unnamed regex groups get the pattern name, with or without the catalog.
    const regex: LabelKind = {
      kind: 'regex',
      inputPorts: [port('text'), port('pattern'), port('flags')],
      outputPorts: [port('matched', 'Bool'), port('groups', 'Any')],
    };
    expect(portLabel(t, regex, 'group1', 'output')).toBe('Group 1');
    expect(portLabel(t, { kind: 'regex' }, 'group2', 'output')).toBe('Group 2');
    await i18n.changeLanguage('de');
    expect(portLabel(t, cycle, 'out1', 'output')).toBe('Ausgang 2');
    expect(portLabel(t, regex, 'group1', 'output')).toBe('Gruppe 1');
    for (const key of PORT_PATTERN_KEYS)
      expect(i18n.exists(key, { ns: 'signalNodes' })).toBe(true);
  });

  it('keeps the record fields Unpack Event splits out as typed', async () => {
    await i18n.changeLanguage('de');
    // Declared ports or not, a field keeps the name typed upstream —
    // `message` would otherwise read "Nachricht" through `names.message`.
    const unpack: LabelKind = {
      kind: 'unpack_event',
      inputPorts: [port('event', 'Any', 'event')],
      outputPorts: [port('trigger', 'Trigger', 'event')],
    };
    expect(portLabel(t, unpack, 'message', 'output')).toBe('message');
    expect(portLabel(t, { kind: 'unpack_event' }, 'count', 'output')).toBe(
      'count'
    );
    expect(portLabel(t, unpack, 'userName', 'output')).toBe('userName');
    // Its own fixed ports keep their translated names.
    expect(portLabel(t, unpack, 'trigger', 'output')).not.toBe('trigger');
    expect(portLabel(t, unpack, 'event', 'input')).not.toBe('event');
  });
});

describe('where the names show', () => {
  it('node card rows, the source of a wired input and settings', async () => {
    await i18n.changeLanguage('de');
    const data = {
      nodeId: 'n',
      graphId: 'g',
      kind: 'if_else',
      labelKind: { kind: 'if_else' },
      display: { label: 'If / Else', tags: ['flow'], color: '#333' },
      inputPorts: [port('in', 'Any', 'event'), port('condition', 'Bool')],
      outputPorts: [port('then', 'Any', 'event'), port('else', 'Any', 'event')],
      connectedInputPorts: ['condition'],
      inputSources: {
        condition: { port: 'matched', node: 'Regex', kind: { kind: 'regex' } },
      },
      readonly: false,
      lastExecutedAt: null,
      portValues: {},
      config: { priority: 3 },
    } as unknown as SignalNodeData;
    const { container } = renderWithProviders(
      <ReactFlowProvider>
        <SignalNodeCard {...({ id: 'n', data, selected: false } as never)} />
      </ReactFlowProvider>
    );
    expect(screen.getByText('Eingang').getAttribute('title')).toBe('in');
    expect(screen.getByText('Bedingung')).toBeTruthy();
    expect(screen.getByText('Dann')).toBeTruthy();
    expect(screen.getByText('Sonst')).toBeTruthy();
    expect(container.querySelector('.vs-signal-port-source')?.textContent).toBe(
      '← Passt'
    );
    expect(screen.getByText('Priorität')).toBeTruthy();
  });

  it('the wire panel', () => {
    useLogicViewStore.setState({
      selectedGraphWire: {
        graphId: 'g',
        edge: {
          fromNodeId: 'a',
          fromPort: 'blocked',
          toNodeId: 'b',
          toPort: 'fire',
        },
        fromLabel: 'Cooldown',
        toLabel: 'Play Sound',
        fromKind: { kind: 'cooldown' },
        toKind: { kind: 'play_sound' },
        writable: false,
      },
    });
    renderWithProviders(<GraphWireProperties />);
    expect(screen.getByText('Blocked').getAttribute('title')).toBe('blocked');
    expect(screen.getByText('Run').getAttribute('title')).toBe('fire');
    useLogicViewStore.setState({ selectedGraphWire: null });
  });
});

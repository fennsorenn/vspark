/**
 * A graph node whose kind the catalog does not know (its plugin is not
 * installed) renders as a "missing" placeholder that keeps its connections.
 */
import { describe, expect, it } from 'vitest';
import { ReactFlowProvider } from '@xyflow/react';
import type { GraphDescriptor } from '@vspark/shared/signal';
import { renderWithProviders } from './helpers/render';
import { testPeer } from './helpers/mesh';
import { SignalNodeCard, type SignalNodeData } from '../src/components/editor/signal/SignalNodeCard';
import { missingKindPorts } from '../src/components/editor/signal/SignalGraphCanvas';
import { typedCollection } from '@vspark/shared/models';
import { loadDoc } from './helpers/mesh';

const descriptor: GraphDescriptor = {
  id: 'g',
  label: 'g',
  readonly: false,
  nodes: [
    { id: 'a', kind: 'manual_trigger', position: { x: 0, y: 0 } },
    { id: 'x', kind: 'demo_gone', position: { x: 0, y: 0 } },
    { id: 'b', kind: 'log', position: { x: 0, y: 0 } },
  ],
  edges: [
    { fromNodeId: 'a', fromPort: 'trigger', toNodeId: 'x', toPort: 'fire' },
    { fromNodeId: 'a', fromPort: 'trigger', toNodeId: 'x', toPort: 'fire' },
    { fromNodeId: 'x', fromPort: 'done', toNodeId: 'b', toPort: 'trigger' },
  ],
};

describe('missing node kind', () => {
  it('derives ports from the stored edges (deduplicated)', () => {
    const ports = missingKindPorts(descriptor, 'x');
    expect(ports.inputPorts.map((p) => p.name)).toEqual(['fire']);
    expect(ports.outputPorts.map((p) => p.name)).toEqual(['done']);
    expect(missingKindPorts(descriptor, 'a').inputPorts).toEqual([]);
  });

  it('renders a "missing" header with an explanation', () => {
    const data: SignalNodeData = {
      nodeId: 'x',
      graphId: 'g',
      kind: 'demo_gone',
      display: undefined,
      missing: true,
      inputPorts: [],
      outputPorts: [],
      connectedInputPorts: [],
      readonly: false,
      lastExecutedAt: null,
      portValues: {},
      config: null,
    };
    const { container } = renderWithProviders(
      <ReactFlowProvider>
        <SignalNodeCard {...({ id: 'x', data, selected: false } as never)} />
      </ReactFlowProvider>
    );
    const header = container.querySelector('.vs-signal-node-missing')!;
    expect(header.textContent).toContain('demo_gone');
    expect(header.getAttribute('title')).toContain('plugin');
  });

  it('names the plugin when a plugin_name document (ours or a peer\'s) knows it', () => {
    loadDoc(typedCollection<Record<string, unknown>>(testPeer(), 'plugin_name'), { id: 'pn:peer-2:demo', server: 'peer-2', pluginId: 'demo', name: { en: 'Demo Plugin' } }, { v: { t: 1, c: 0, n: 'seed' } });
    const data = {
      nodeId: 'x', graphId: 'g', kind: 'demo_gone', display: undefined, missing: true,
      inputPorts: [], outputPorts: [], connectedInputPorts: [], readonly: false,
      lastExecutedAt: null, portValues: {}, config: null,
    } as SignalNodeData;
    const { container } = renderWithProviders(
      <ReactFlowProvider>
        <SignalNodeCard {...({ id: 'x', data, selected: false } as never)} />
      </ReactFlowProvider>
    );
    expect(container.querySelector('.vs-signal-node-missing')!.getAttribute('title')).toContain('Demo Plugin');
  });
});

describe('plugin account inputs on a node card', () => {
  it('per-port providers: a mapped Account input lists that provider, others Overlive', () => {
    const port = (name: string) => ({
      name,
      typeTag: 'Account',
      transport: 'value',
      resolved: { kind: 'value', of: 'Account' },
    });
    const data = {
      nodeId: 'n', graphId: 'g', kind: 'demo_say', missing: false,
      display: { label: 'Say', tags: [], color: '#333', accountProvider: { voiceAccount: 'demo:voice' } },
      inputPorts: [port('voiceAccount'), port('account')], outputPorts: [], connectedInputPorts: [],
      readonly: false, lastExecutedAt: null, portValues: {}, config: {},
    } as unknown as SignalNodeData;
    const { container } = renderWithProviders(
      <ReactFlowProvider>
        <SignalNodeCard {...({ id: 'n', data, selected: false } as never)} />
      </ReactFlowProvider>
    );
    // No account of that provider yet: the setup link instead of a list.
    expect(container.querySelectorAll('.vs-node-account')).toHaveLength(1);
    expect(container.querySelector('.vs-node-account.vs-account-none')).toBeTruthy();
  });
});

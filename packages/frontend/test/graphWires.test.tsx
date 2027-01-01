/**
 * Graph canvas helpers (user request 2026-12-22): a selected wire shows in
 * the side panel with Remove, and a property setter's `paramPath` is a combo
 * box over the property registry — narrowed to the picked target's kind.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { ReactFlowProvider } from '@xyflow/react';
import { renderWithProviders } from './helpers/render';
import { seedEditor, testPeer } from './helpers/mesh';
import { useLogicViewStore } from '../src/store/logicViewStore';
import {
  SignalNodeCard,
  type SignalNodeData,
} from '../src/components/editor/signal/SignalNodeCard';
import { typedCollection } from '@vspark/shared/models';
import { loadDoc } from './helpers/mesh';

const deleteEdge = vi.fn();
// What the cards ask the shared node-setting write to write.
const settingWrites = vi.hoisted(
  () =>
    [] as {
      graphId: string;
      nodeId: string;
      portName: string;
      value: unknown;
    }[]
);
vi.mock('../src/mesh/logicWrites', async (orig) => ({
  ...(await orig<typeof import('../src/mesh/logicWrites')>()),
  commitGraphEdgeDelete: (...a: unknown[]) => deleteEdge(...a),
  commitNodeSetting: (
    graphId: string,
    nodeId: string,
    portName: string,
    value: unknown
  ) => settingWrites.push({ graphId, nodeId, portName, value }),
}));
const { GraphWireProperties } =
  await import('../src/components/editor/signal/GraphWireProperties');

afterEach(() => {
  useLogicViewStore.setState({ selectedGraphWire: null });
  deleteEdge.mockClear();
});

const edge = {
  fromNodeId: 'a',
  fromPort: 'value',
  toNodeId: 'b',
  toPort: 'key',
};

describe('the selected wire in the side panel', () => {
  it('names both ends and removes the wire', () => {
    useLogicViewStore.setState({
      selectedGraphWire: {
        graphId: 'g',
        edge,
        fromLabel: 'Math',
        toLabel: 'Combo',
        writable: true,
      },
    });
    const { container, getByText } = renderWithProviders(
      <GraphWireProperties />
    );
    expect(getByText('Math')).toBeTruthy();
    expect(getByText('Combo')).toBeTruthy();
    fireEvent.click(container.querySelector('.vs-graph-wire-remove')!);
    expect(deleteEdge).toHaveBeenCalledWith('g', edge);
    expect(useLogicViewStore.getState().selectedGraphWire).toBeNull();
  });

  it('a read-only graph offers no Remove', () => {
    useLogicViewStore.setState({
      selectedGraphWire: {
        graphId: 'g',
        edge,
        fromLabel: 'Math',
        toLabel: 'Combo',
        writable: false,
      },
    });
    const { container } = renderWithProviders(<GraphWireProperties />);
    expect(container.querySelector('.vs-graph-wire-remove')).toBeNull();
  });
});

describe('the property box of Set Object Property', () => {
  const port = (name: string, typeTag: string) => ({
    name,
    typeTag,
    transport: 'value',
    resolved: { kind: 'value', of: typeTag },
  });
  const card = (config: Record<string, unknown>, connected: string[] = []) => {
    const data = {
      nodeId: 'n',
      graphId: 'g',
      kind: 'set_scene_node_param',
      missing: false,
      display: { label: 'Set Object Property', tags: [], color: '#333' },
      inputPorts: [port('targetId', 'SceneNode'), port('paramPath', 'String')],
      outputPorts: [],
      connectedInputPorts: connected,
      readonly: false,
      lastExecutedAt: null,
      portValues: {},
      config,
    } as unknown as SignalNodeData;
    const { container } = renderWithProviders(
      <ReactFlowProvider>
        <SignalNodeCard {...({ id: 'n', data, selected: false } as never)} />
      </ReactFlowProvider>
    );
    const input = container.querySelector<HTMLInputElement>(
      '.vs-graph-param-path'
    )!;
    const list = container.ownerDocument.getElementById(
      input.getAttribute('list')!
    )!;
    return [...list.querySelectorAll('option')].map((o) =>
      o.getAttribute('value')
    );
  };

  it('offers every property; a picked light only its own', () => {
    seedEditor({ projectId: 'p' });
    loadDoc(
      typedCollection<Record<string, unknown>>(testPeer(), 'scene_node'),
      {
        id: 'L1',
        projectId: 'p',
        sceneId: 's',
        kind: 'light',
        name: 'Key',
        parentId: null,
      },
      { v: { t: 1, c: 0, n: 'seed' } }
    );
    const all = card({});
    expect(all).toContain('text.content');
    expect(all).toContain('light.color');
    const light = card({ targetId: 'L1' });
    expect(light).toContain('light.intensity');
    expect(light).toContain('position.x');
    expect(light).not.toContain('text.content');
    // A wired target is only known at run time: everything again.
    expect(card({ targetId: 'L1' }, ['targetId'])).toContain('text.content');
  });
});

describe('the minimum rank of Chat Rank', () => {
  const card = (config: Record<string, unknown>) => {
    const data = {
      nodeId: 'n',
      graphId: 'g',
      kind: 'chat_rank',
      missing: false,
      display: { label: 'Chat Rank', tags: [], color: '#333' },
      inputPorts: [
        {
          name: 'minRank',
          typeTag: 'String',
          transport: 'value',
          resolved: { kind: 'value', of: 'String' },
        },
      ],
      outputPorts: [],
      connectedInputPorts: [],
      readonly: false,
      lastExecutedAt: null,
      portValues: {},
      config,
    } as unknown as SignalNodeData;
    const { container } = renderWithProviders(
      <ReactFlowProvider>
        <SignalNodeCard {...({ id: 'n', data, selected: false } as never)} />
      </ReactFlowProvider>
    );
    return container.querySelector<HTMLSelectElement>('.vs-graph-chat-rank')!;
  };

  it('is a dropdown of the ranks; empty means everyone', () => {
    const select = card({});
    expect(select.value).toBe('everyone');
    expect([...select.options].map((o) => o.value)).toEqual([
      'everyone',
      'sub',
      'vip',
      'mod',
      'broadcaster',
    ]);
  });

  it('keeps a typo visible and marks it unknown', () => {
    const select = card({ minRank: 'Mods' });
    expect(select.value).toBe('mods');
    expect(select.options[0]!.textContent).toMatch(/Unknown rank/);
  });

  it('picking a rank writes it', () => {
    settingWrites.length = 0;
    const select = card({ minRank: 'sub' });
    fireEvent.change(select, { target: { value: 'mod' } });
    expect(settingWrites).toEqual([
      { graphId: 'g', nodeId: 'n', portName: 'minRank', value: 'mod' },
    ]);
  });
});

describe('the System Hotkey card', () => {
  const port = (name: string, typeTag: string) => ({
    name,
    typeTag,
    transport: 'value',
    resolved: { kind: 'value', of: typeTag },
  });
  it('records the combo with the shortcut recorder', () => {
    const data = {
      nodeId: 'n',
      graphId: 'g',
      kind: 'system_hotkey',
      missing: false,
      display: { label: 'System Hotkey', tags: [], color: '#333' },
      inputPorts: [
        port('key', 'String'),
        port('ctrl', 'Bool'),
        port('shift', 'Bool'),
        port('alt', 'Bool'),
        port('meta', 'Bool'),
      ],
      outputPorts: [],
      connectedInputPorts: [],
      readonly: false,
      lastExecutedAt: null,
      portValues: {},
      config: { key: 'F8', ctrl: false },
    } as unknown as SignalNodeData;
    const { container } = renderWithProviders(
      <ReactFlowProvider>
        <SignalNodeCard {...({ id: 'n', data, selected: false } as never)} />
      </ReactFlowProvider>
    );
    const button = container.querySelector<HTMLButtonElement>(
      '.vs-graph-hotkey-record'
    )!;
    expect(button.textContent).toBe('F8');
    settingWrites.length = 0;
    fireEvent.click(button);
    fireEvent.keyDown(window, { code: 'KeyA', ctrlKey: true, shiftKey: true });
    const seen = Object.fromEntries(
      settingWrites.map((w) => [w.portName, w.value])
    );
    expect(seen).toEqual({
      key: 'A',
      ctrl: true,
      shift: true,
      alt: false,
      meta: false,
    });
  });
});

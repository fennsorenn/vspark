/**
 * Bundle B18 (plan ux-layout-b-bundles): the node inspector in Properties
 * (LOGIC-9), the one node-setting write the card and the inspector share, and
 * the Detailed / Compact view of the cards (LOGIC-8).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ReactFlowProvider } from '@xyflow/react';
import {
  toDescriptorDoc,
  type GraphDescriptor,
  type NodeKindMeta,
} from '@vspark/shared/signal';
import {
  act,
  cleanup,
  fireEvent,
  renderWithProviders,
  screen,
} from './helpers/render';
import { seedEditor, testPeer } from './helpers/mesh';
import { commitNodeSetting } from '../src/mesh/logicWrites';
import { SignalNodeProperties } from '../src/components/editor/signal/SignalNodeProperties';
import {
  SignalNodeCard,
  type SignalNodeData,
} from '../src/components/editor/signal/SignalNodeCard';
import { LogicGraphHeader } from '../src/components/editor/signal/LogicGraphHeader';
import {
  NODE_HELP_ANCHORS,
  nodeHelpAnchor,
} from '../src/components/editor/signal/nodeHelp';
import { useEditorStore } from '../src/store/editorStore';
import type { LogicRecord } from '../src/api/client';

vi.mock('../src/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/api/client')>()),
  getProjectScopedLogic: async () => [],
}));

const port = (name: string, typeTag: string, transport = 'value') =>
  ({
    name,
    typeTag,
    transport,
    resolved:
      transport === 'event'
        ? { kind: 'event', payload: { kind: 'primitive', name: typeTag } }
        : { kind: 'primitive', name: typeTag },
  }) as never;

const META: NodeKindMeta[] = [
  {
    kind: 'text_contains',
    inputPorts: [
      port('trigger', 'Trigger', 'event'),
      port('text', 'String'),
      port('needle', 'String'),
      port('caseSensitive', 'Bool'),
    ],
    outputPorts: [port('found', 'Trigger', 'event')],
    display: {
      label: 'Text contains',
      description: 'Fires when the text includes what you look for.',
      tags: ['utility'],
      color: '#333',
    },
  },
  {
    kind: 'source_kind',
    inputPorts: [],
    outputPorts: [port('message', 'String')],
    display: { label: 'Chat message', tags: [], color: '#333' },
  },
];

const GRAPH: GraphDescriptor = {
  id: 'g1',
  label: 'Hug',
  readonly: false,
  nodes: [
    {
      id: 'tc',
      kind: 'text_contains',
      position: { x: 0, y: 0 },
      defaultConfig: { needle: '!hug', caseSensitive: false, extra: 7 },
    },
    { id: 'src', kind: 'source_kind', position: { x: -300, y: 0 } },
  ],
  edges: [
    {
      fromNodeId: 'src',
      fromPort: 'message',
      toNodeId: 'tc',
      toPort: 'text',
      kind: 'value',
    },
  ],
};

let clock = 0;
const put = (rtype: string, doc: Record<string, unknown>) =>
  testPeer()
    .collection<{ id: string }>(rtype)
    .put(doc as { id: string }, { v: { t: ++clock, c: 0, n: 'seed' } });

function seedGraph(over: Partial<LogicRecord> = {}) {
  const id = over.id ?? 'g1';
  put('logic', {
    id,
    ownerKind: 'project',
    ownerId: 'p1',
    name: 'Hug',
    enabled: true,
    ...over,
    descriptor: toDescriptorDoc({ ...GRAPH, id }),
  });
}

/** Every `set` on a collection, by path. */
function recordSets(rtype: string): { id: string; path: string }[] {
  const col = testPeer().collection(rtype);
  const calls: { id: string; path: string }[] = [];
  const orig = col.set.bind(col);
  vi.spyOn(col, 'set').mockImplementation(((
    id: string,
    path: string,
    ...rest: unknown[]
  ) => {
    calls.push({ id, path });
    return (orig as (...a: unknown[]) => unknown)(id, path, ...rest);
  }) as never);
  return calls;
}

const defaultConfigOf = (logicId: string, nodeId: string) =>
  (
    testPeer().collection<Record<string, unknown>>('logic').get(logicId) as {
      descriptor: {
        nodes: Record<string, { defaultConfig?: Record<string, unknown> }>;
      };
    }
  ).descriptor.nodes[nodeId]!.defaultConfig;

beforeEach(() => {
  seedEditor({ projectId: 'p1' });
  useEditorStore.setState({
    signalKindMeta: META,
    activeLogicWritable: true,
    logicCompact: false,
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// ── the shared write ────────────────────────────────────────────────────────

describe('commitNodeSetting: one field, nothing else', () => {
  it("a behavior's graph writes only config.nodeConfig.<node>.<port>", () => {
    put('behavior', {
      id: 'b1',
      nodeId: 'n1',
      kind: 'breathing',
      enabled: true,
      config: {
        rate: 1,
        nodeConfig: { tc: { needle: 'old', other: 1 }, keep: { x: 2 } },
      },
    });
    seedGraph({ id: 'breathing:b1', ownerKind: 'behavior', ownerId: 'b1' });
    const behaviorSets = recordSets('behavior');
    const logicSets = recordSets('logic');

    commitNodeSetting('breathing:b1', 'tc', 'needle', '!hug');

    expect(behaviorSets).toEqual([
      { id: 'b1', path: 'config.nodeConfig.tc.needle' },
    ]);
    expect(logicSets).toEqual([]);
    const cfg = testPeer().collection('behavior').get('b1') as {
      config: Record<string, unknown>;
    };
    expect(cfg.config).toEqual({
      rate: 1,
      nodeConfig: { tc: { needle: '!hug', other: 1 }, keep: { x: 2 } },
    });
  });

  it('a node with no entry yet gets one, still as that path alone', () => {
    put('behavior', {
      id: 'b2',
      nodeId: 'n1',
      kind: 'breathing',
      enabled: true,
      config: { rate: 3 },
    });
    seedGraph({ id: 'breathing:b2', ownerKind: 'behavior', ownerId: 'b2' });
    const sets = recordSets('behavior');
    commitNodeSetting('breathing:b2', 'tc', 'caseSensitive', true);
    expect(sets).toEqual([
      { id: 'b2', path: 'config.nodeConfig.tc.caseSensitive' },
    ]);
    expect(
      (testPeer().collection('behavior').get('b2') as { config: unknown })
        .config
    ).toEqual({ rate: 3, nodeConfig: { tc: { caseSensitive: true } } });
  });

  it("any other graph writes only the node's defaultConfig.<port>", () => {
    seedGraph();
    const sets = recordSets('logic');
    commitNodeSetting('g1', 'tc', 'needle', 'hello');
    expect(sets).toEqual([
      { id: 'g1', path: 'descriptor.nodes.tc.defaultConfig.needle' },
    ]);
    expect(defaultConfigOf('g1', 'tc')).toEqual({
      needle: 'hello',
      caseSensitive: false,
      extra: 7,
    });
  });
});

// ── the inspector ───────────────────────────────────────────────────────────

describe('node inspector', () => {
  it('shows name, description, kind id and categories, fields and connections', () => {
    seedGraph();
    const { container } = renderWithProviders(
      <SignalNodeProperties graphId="g1" nodeId="tc" />
    );
    expect(screen.getByText('Text contains')).toBeTruthy();
    expect(
      screen.getByText('Fires when the text includes what you look for.')
    ).toBeTruthy();
    expect(
      container.querySelector('.vs-signal-inspector-kind')!.textContent
    ).toBe('text_contains · Utility');
    // Unwired typed inputs get a field; the wired one is listed instead.
    const fields = container.querySelectorAll('.vs-signal-inspector-field');
    expect(fields.length).toBe(2);
    const text = container.querySelector<HTMLInputElement>(
      '.vs-signal-inspector-field input[type=text]'
    )!;
    expect(text.value).toBe('!hug');
    expect(
      container.querySelector('.vs-signal-inspector-connected')!.textContent
    ).toContain('“Message”');
    // Settings that are not ports are listed too.
    expect(screen.getByText('7')).toBeTruthy();
  });

  it('edits write the document field the card reads; both stay in step', () => {
    seedGraph();
    const { container } = renderWithProviders(
      <SignalNodeProperties graphId="g1" nodeId="tc" />
    );
    const text = container.querySelector<HTMLInputElement>(
      '.vs-signal-inspector-field input[type=text]'
    )!;
    fireEvent.change(text, { target: { value: '!pat' } });
    fireEvent.blur(text);
    expect(defaultConfigOf('g1', 'tc')?.needle).toBe('!pat');
    // The replica hands the value back: the field shows it.
    expect(
      container.querySelector<HTMLInputElement>(
        '.vs-signal-inspector-field input[type=text]'
      )!.value
    ).toBe('!pat');
  });

  it("a behavior's graph shows and writes the behavior's node entry", () => {
    put('behavior', {
      id: 'b1',
      nodeId: 'n1',
      kind: 'breathing',
      enabled: true,
      config: { nodeConfig: { tc: { needle: 'from-behavior' } } },
    });
    seedGraph({ id: 'breathing:b1', ownerKind: 'behavior', ownerId: 'b1' });
    const { container } = renderWithProviders(
      <SignalNodeProperties graphId="breathing:b1" nodeId="tc" />
    );
    const text = container.querySelector<HTMLInputElement>(
      '.vs-signal-inspector-field input[type=text]'
    )!;
    expect(text.value).toBe('from-behavior');
    const sets = recordSets('behavior');
    fireEvent.change(text, { target: { value: 'next' } });
    fireEvent.blur(text);
    expect(sets).toEqual([{ id: 'b1', path: 'config.nodeConfig.tc.needle' }]);
  });

  it('a read-only graph disables the fields', () => {
    seedGraph();
    useEditorStore.setState({ activeLogicWritable: false });
    const { container } = renderWithProviders(
      <SignalNodeProperties graphId="g1" nodeId="tc" />
    );
    expect(container.querySelector('fieldset')!.disabled).toBe(true);
  });

  it('renders nothing for a node that is not in the graph', () => {
    seedGraph();
    const { container } = renderWithProviders(
      <SignalNodeProperties graphId="g1" nodeId="gone" />
    );
    expect(container.querySelector('.vs-signal-inspector')).toBeNull();
  });
});

describe("the node's ?", () => {
  it('points at the section for its kind, else logic#nodes', () => {
    expect(nodeHelpAnchor('system_hotkey')).toBe('hotkeys');
    expect(nodeHelpAnchor('overlive_raid')).toBe('triggers');
    expect(nodeHelpAnchor('spawn_clip')).toBe('spawn-clip');
    expect(nodeHelpAnchor('math')).toBe('nodes');
  });

  it('every anchor exists on the en and de logic page', () => {
    for (const lang of ['en', 'de']) {
      const md = readFileSync(
        resolve(__dirname, `../src/help/content/${lang}/logic.md`),
        'utf8'
      );
      for (const a of [...NODE_HELP_ANCHORS, 'compact', 'node-inspector'])
        expect(md, `${lang} #${a}`).toContain(`{#${a}}`);
    }
  });
});

// ── Detailed / Compact ──────────────────────────────────────────────────────

function cardData(): SignalNodeData {
  return {
    nodeId: 'tc',
    graphId: 'g1',
    kind: 'text_contains',
    display: META[0]!.display,
    labelKind: META[0]!,
    missing: false,
    inputPorts: META[0]!.inputPorts,
    outputPorts: META[0]!.outputPorts,
    connectedInputPorts: ['text'],
    connectedOutputPorts: [],
    inputSources: { text: { port: 'message', node: 'Chat message' } },
    readonly: false,
    lastExecutedAt: null,
    portValues: {},
    config: { needle: '!hug', caseSensitive: true, extra: 7 },
  };
}

function renderCard(selected: boolean) {
  return renderWithProviders(
    <ReactFlowProvider>
      <SignalNodeCard
        {...({ id: 'tc', data: cardData(), selected } as never)}
      />
    </ReactFlowProvider>
  );
}

describe('Detailed / Compact', () => {
  it('the switch sets a view preference kept in this browser', () => {
    seedGraph();
    const record = testPeer().collection('logic').get('g1');
    renderWithProviders(
      <LogicGraphHeader
        graphId="g1"
        record={
          record
            ? ({
                id: 'g1',
                ownerKind: 'project',
                ownerId: 'p1',
                name: 'Hug',
                enabled: true,
                descriptor: GRAPH,
              } as LogicRecord)
            : undefined
        }
        writable
        loaded
      />
    );
    const compact = document.querySelector<HTMLButtonElement>(
      '.vs-logic-view-compact'
    )!;
    fireEvent.click(compact);
    expect(useEditorStore.getState().logicCompact).toBe(true);
    expect(localStorage.getItem('vspark.logicView')).toBe('compact');
    expect(compact.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(
      document.querySelector<HTMLButtonElement>('.vs-logic-view-detailed')!
    );
    expect(useEditorStore.getState().logicCompact).toBe(false);
    expect(localStorage.getItem('vspark.logicView')).toBe('detailed');
  });

  it('Detailed shows every port and the settings', () => {
    const { container } = renderCard(false);
    expect(container.querySelectorAll('.vs-signal-port').length).toBe(5);
    expect(container.querySelector('.vs-signal-compact-summary')).toBeNull();
  });

  it('Compact keeps wired ports and sums up the rest; selected shows all', () => {
    act(() => useEditorStore.getState().setLogicCompact(true));
    const { container, unmount } = renderCard(false);
    // Only the wired input stays.
    expect(container.querySelectorAll('.vs-signal-port').length).toBe(1);
    const summary = container.querySelector('.vs-signal-compact-summary')!;
    expect(summary.textContent).toContain('!hug');
    expect(summary.textContent).toContain('+3 inputs');
    expect(summary.textContent).toContain('+1 output');
    unmount();
    const sel = renderCard(true);
    expect(sel.container.querySelectorAll('.vs-signal-port').length).toBe(5);
    expect(
      sel.container.querySelector('.vs-signal-compact-summary')
    ).toBeNull();
  });
});

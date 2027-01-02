/**
 * The logic canvas bundle B16 (plan ux-layout-b-bundles): the header's
 * graph → owner mapping and controls, plain port rows with "← source",
 * read-only fields, the settings cap, click-to-place from the palette, the
 * start prompt and the legend.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { graphFingerprint } from '@vspark/shared/actions';
import { toDescriptorDoc, type GraphDescriptor } from '@vspark/shared/signal';
import type { NodeKindMeta } from '@vspark/shared/signal';
import { ReactFlowProvider } from '@xyflow/react';
import {
  act,
  cleanup,
  fireEvent,
  renderWithProviders,
  screen,
  waitFor,
} from './helpers/render';
import { seedEditor, testPeer } from './helpers/mesh';
import type { BehaviorTemplate } from '../src/api/client';

const TEMPLATE_GRAPH: GraphDescriptor = {
  id: 'breathing:b1',
  label: 'Breathing',
  readonly: false,
  nodes: [{ id: 'clock', kind: 'clock', position: { x: 0, y: 0 } }],
  edges: [],
};
const TEMPLATE: BehaviorTemplate = {
  graphId: 'breathing:b1',
  label: 'Breathing',
  descriptor: toDescriptorDoc(TEMPLATE_GRAPH),
  fingerprint: graphFingerprint(TEMPLATE_GRAPH),
  shapeFields: [],
};
vi.mock('../src/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/api/client')>()),
  getBehaviorTemplate: async () => TEMPLATE,
  getProjectScopedLogic: async () => [],
}));

import {
  behaviorIdOfGraph,
  headerOwnerOf,
  ownGraph,
} from '../src/components/editor/signal/logicHeaderModel';
import { humanizeId } from '../src/components/editor/signal/portLabel';
import { LogicGraphHeader } from '../src/components/editor/signal/LogicGraphHeader';
import {
  SignalNodeCard,
  type SignalNodeData,
} from '../src/components/editor/signal/SignalNodeCard';
import { NodePalette } from '../src/components/editor/signal/NodePalette';
import { StartPrompt } from '../src/components/editor/signal/StartPrompt';
import { GraphLegend } from '../src/components/editor/signal/GraphLegend';
import { DialogProvider } from '../src/components/DialogProvider';
import { useLogicViewStore } from '../src/store/logicViewStore';
import { renameKey, useRenameStore } from '../src/store/renameStore';
import type { LogicRecord } from '../src/api/client';
import { typedCollection } from '@vspark/shared/models';
import { loadDoc } from './helpers/mesh';
import { asDoc } from '../../shared/test/helpers/docs';

let clock = 0;
const put = (rtype: string, doc: Record<string, unknown>) =>
  loadDoc(
    typedCollection<{ id: string }>(testPeer(), rtype),
    doc as { id: string },
    { v: { t: ++clock, c: 0, n: 'seed' } }
  );

function record(over: Partial<LogicRecord>): LogicRecord {
  return asDoc('logic', {
    id: 'g1',
    ownerKind: 'project',
    ownerId: 'p1',
    name: 'Raid alert',
    enabled: true,
    descriptor: {
      id: 'g1',
      label: 'Raid alert',
      readonly: false,
      nodes: [],
      edges: [],
    },
    ...over,
  });
}

/** A graph that belongs to one element. */
const owned = (ownerKind: string, ownerId: string) =>
  record({ ownerKind, ownerId } as never);

function seedLogic(r: LogicRecord) {
  put('logic', {
    ...r,
    descriptor: {
      id: r.id,
      label: r.name,
      readonly: false,
      nodes: {},
      edges: {},
    },
  });
}

beforeEach(() => {
  useRenameStore.getState().stop();
  seedEditor({
    projectId: 'p1',
    nodes: [
      {
        id: 'n1',
        name: 'Avatar',
        kind: 'avatar',
        parentId: null,
        rootSceneNodeId: 's1',
      },
    ],
  });
});
afterEach(() => cleanup());

describe('header model: which entity owns the open graph', () => {
  it('maps stored graphs by their owner', () => {
    expect(headerOwnerOf('g', owned('project', 'p'))).toEqual({
      kind: 'project',
    });
    expect(headerOwnerOf('g', owned('scene_node', 'n1'))).toEqual({
      kind: 'scene_node',
      id: 'n1',
    });
    expect(headerOwnerOf('g', owned('compose_layer', 'l1'))).toEqual({
      kind: 'compose_layer',
      id: 'l1',
    });
    expect(headerOwnerOf('g', owned('action', 'a1'))).toEqual({
      kind: 'action',
      actionId: 'a1',
    });
  });

  it('a stored behavior graph maps to its owner, not to its id', () => {
    expect(
      behaviorIdOfGraph('breathing:b1', owned('behavior', 'b-owner'))
    ).toBe('b-owner');
  });

  it('the read-only fallback (no record) maps through the kind:behaviorId id', () => {
    expect(behaviorIdOfGraph('vmc_receiver:b:2', undefined)).toBe('b:2');
    expect(headerOwnerOf('plain-uuid', undefined)).toEqual({ kind: 'unknown' });
    expect(behaviorIdOfGraph('plain-uuid', undefined)).toBeNull();
  });

  it('only the user’s own graphs rename and switch in the header', () => {
    expect(ownGraph({ kind: 'project' })).toBe(true);
    expect(ownGraph({ kind: 'scene_node', id: 'n' })).toBe(true);
    expect(ownGraph({ kind: 'behavior', behaviorId: 'b' })).toBe(false);
    expect(ownGraph({ kind: 'action', actionId: 'a' })).toBe(false);
  });
});

describe('humanizeId', () => {
  it('turns ids into plain words', () => {
    expect(humanizeId('minRank')).toBe('Min rank');
    expect(humanizeId('scene_entity')).toBe('Scene entity');
    expect(humanizeId('nodeId')).toBe('Node id');
    expect(humanizeId('in')).toBe('In');
  });
});

describe('LogicGraphHeader', () => {
  it('an own graph: name renames in place with its own key; the switch writes enabled', async () => {
    const r = record({});
    seedLogic(r);
    const { container } = renderWithProviders(
      <LogicGraphHeader graphId="g1" record={r} writable loaded />
    );
    expect(screen.getByText('· Project-wide logic')).toBeTruthy();
    fireEvent.click(container.querySelector('.vs-logic-header-name')!, {
      detail: 1,
    });
    expect(useRenameStore.getState().target).toBe(renameKey.logicHeader('g1'));
    // The list row's key is a different one: never two fields at once.
    expect(renameKey.logicHeader('g1')).not.toBe(renameKey.logic('g1'));
    const field = container.querySelector(
      '.vs-logic-header-name-input'
    ) as HTMLInputElement;
    fireEvent.change(field, { target: { value: 'Hug' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() =>
      expect(
        typedCollection<{ id: string; name: string }>(testPeer(), 'logic').get(
          'g1'
        )?.name
      ).toBe('Hug')
    );
    fireEvent.click(container.querySelector('.vs-logic-header-enable')!);
    await waitFor(() =>
      expect(
        typedCollection<{ id: string; enabled: boolean }>(
          testPeer(),
          'logic'
        ).get('g1')?.enabled
      ).toBe(false)
    );
    expect(
      container.querySelector('.vs-logic-header-badge-readonly')
    ).toBeNull();
  });

  it('names a node owner from the replica', () => {
    const r = record({ ownerKind: 'scene_node', ownerId: 'n1' });
    seedLogic(r);
    renderWithProviders(
      <LogicGraphHeader graphId="g1" record={r} writable loaded />
    );
    expect(screen.getByText('· Logic on Avatar')).toBeTruthy();
  });

  it('an action graph: plain title and a switch mirroring action AND graph', async () => {
    put('action', {
      id: 'a1',
      projectId: 'p1',
      kind: 'chat_command',
      name: 'Hug command',
      enabled: false,
      settings: {},
      templateFingerprint: null,
    });
    const r = record({ ownerKind: 'action', ownerId: 'a1', name: 'graph' });
    seedLogic(r);
    const { container } = renderWithProviders(
      <LogicGraphHeader graphId="g1" record={r} writable loaded />
    );
    expect(screen.getByText('Hug command')).toBeTruthy();
    expect(container.querySelector('.vs-logic-header-name')).toBeNull();
    const sw = container.querySelector(
      '.vs-logic-header-enable'
    ) as HTMLInputElement;
    expect(sw.checked).toBe(false);
    fireEvent.click(sw);
    await waitFor(() =>
      expect(
        typedCollection<{ id: string; enabled: boolean }>(
          testPeer(),
          'action'
        ).get('a1')?.enabled
      ).toBe(true)
    );
  });

  it('a behavior graph: badges and Reset from the behavior; no switch', async () => {
    put('behavior', {
      id: 'b1',
      nodeId: 'n1',
      kind: 'breathing',
      enabled: true,
      config: {},
      templateFingerprint: 'stale',
    });
    const r = record({
      id: 'breathing:b1',
      ownerKind: 'behavior',
      ownerId: 'b1',
      name: 'Breathing',
      descriptor: TEMPLATE_GRAPH,
    });
    put('logic', { ...r, descriptor: toDescriptorDoc(TEMPLATE_GRAPH) });
    const { container } = renderWithProviders(
      <DialogProvider>
        <LogicGraphHeader graphId="breathing:b1" record={r} writable loaded />
      </DialogProvider>
    );
    expect(screen.getByText('· Behavior graph · Avatar')).toBeTruthy();
    expect(container.querySelector('.vs-logic-header-enable')).toBeNull();
    await waitFor(() =>
      expect(
        container.querySelector('.vs-logic-header-badge-template')
      ).toBeTruthy()
    );
    expect(
      (container.querySelector('.vs-logic-header-reset') as HTMLButtonElement)
        .disabled
    ).toBe(false);
  });

  it('a read-only graph shows the Read-only badge', () => {
    const { container } = renderWithProviders(
      <LogicGraphHeader
        graphId="breathing:gone"
        record={undefined}
        descriptorLabel="Breathing"
        writable={false}
        loaded
      />
    );
    expect(
      container.querySelector('.vs-logic-header-badge-readonly')
    ).toBeTruthy();
    expect(screen.getByText('Breathing')).toBeTruthy();
  });
});

// ── node card ────────────────────────────────────────────────────────────────

const port = (name: string, typeTag: string, transport = 'value') => ({
  name,
  typeTag,
  transport,
});

function renderCard(over: Partial<SignalNodeData>) {
  const data = {
    nodeId: 'n',
    graphId: 'g',
    kind: 'text_contains',
    missing: false,
    display: { label: 'Text contains', tags: ['utility'], color: '#333' },
    inputPorts: [
      port('check', 'Trigger', 'event'),
      port('text', 'String'),
      port('needle', 'String'),
    ],
    outputPorts: [port('found', 'Trigger', 'event')],
    connectedInputPorts: ['text'],
    inputSources: { text: { port: 'messageText', node: 'Chat message' } },
    readonly: false,
    lastExecutedAt: null,
    portValues: {},
    config: { needle: '!hug' },
    ...over,
  } as unknown as SignalNodeData;
  return renderWithProviders(
    <ReactFlowProvider>
      <SignalNodeCard {...({ id: 'n', data, selected: false } as never)} />
    </ReactFlowProvider>
  );
}

describe('node card rows', () => {
  it('plain labels, no type tags; a wired input shows its source instead of a field', () => {
    const { container } = renderCard({});
    expect(screen.getByText('Needle')).toBeTruthy();
    expect(screen.queryByText(/◆|▶/)).toBeNull();
    const src = container.querySelector('.vs-signal-port-source');
    expect(src?.textContent).toBe('← Message text');
    // Only the unwired value input has a field.
    expect(container.querySelectorAll('input[type=text]')).toHaveLength(1);
    // No kind footer or category chips on the face: the kind id and
    // categories are in the node inspector (B18).
    expect(screen.queryByText('text_contains')).toBeNull();
    expect(screen.getByText('Text contains').getAttribute('title')).toBeNull();
  });

  it('fields are inert on a read-only graph', () => {
    const { container } = renderCard({ readonly: true });
    const field = container.querySelector(
      'input[type=text]'
    ) as HTMLInputElement;
    expect(field.closest('fieldset')?.disabled).toBe(true);
  });

  it('settings that are not ports show plain, up to three, then +N more…', () => {
    renderCard({
      inputPorts: [port('needle', 'String')],
      connectedInputPorts: [],
      inputSources: {},
      config: { needle: 'x', aOne: 1, bTwo: 2, cThree: 3, dFour: 4, eFive: 5 },
    });
    expect(screen.getByText('A one')).toBeTruthy();
    expect(screen.getByText('C three')).toBeTruthy();
    expect(screen.queryByText('D four')).toBeNull();
    expect(screen.getByText('+2 more…')).toBeTruthy();
  });

  it('timing text is translated', () => {
    renderCard({ lastExecutedAt: Date.now() - 2000 });
    expect(screen.getByText(/s ago$/)).toBeTruthy();
  });
});

// ── palette, start prompt, legend ───────────────────────────────────────────

const META: NodeKindMeta[] = [
  {
    kind: 'overlive_raid',
    inputPorts: [],
    outputPorts: [port('raider', 'String') as never],
    display: {
      label: 'Raid',
      description: 'Fires on a raid',
      tags: ['overlive'],
      color: '#533',
    } as never,
  },
];

describe('palette cards', () => {
  it('click or Enter asks the canvas to place the node; read-only does nothing', () => {
    useLogicViewStore.setState({ placeSignalNodeRequest: null });
    const { container, unmount } = renderWithProviders(
      <NodePalette kindMeta={META} graphReadonly={false} />
    );
    const card = container.querySelector('.vs-palette-card') as HTMLElement;
    expect(card.getAttribute('title')).toContain('Fires on a raid');
    expect(screen.getByText('Raider')).toBeTruthy();
    fireEvent.click(card);
    expect(useLogicViewStore.getState().placeSignalNodeRequest?.kind).toBe(
      'overlive_raid'
    );
    act(() => useLogicViewStore.getState().requestPlaceSignalNode(null));
    fireEvent.keyDown(card, { key: 'Enter' });
    expect(useLogicViewStore.getState().placeSignalNodeRequest?.kind).toBe(
      'overlive_raid'
    );
    unmount();
    act(() => useLogicViewStore.getState().requestPlaceSignalNode(null));
    const ro = renderWithProviders(
      <NodePalette kindMeta={META} graphReadonly />
    );
    fireEvent.click(ro.container.querySelector('.vs-palette-card')!);
    expect(useLogicViewStore.getState().placeSignalNodeRequest).toBeNull();
  });
});

describe('start prompt', () => {
  it('offers only starter kinds that exist, and places on click', () => {
    const onPlace = vi.fn();
    const { container } = renderWithProviders(
      <StartPrompt
        kindMap={new Map(META.map((m) => [m.kind, m]))}
        onPlace={onPlace}
      />
    );
    const buttons = container.querySelectorAll('.vs-logic-start-trigger');
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.textContent).toBe('When someone raids');
    fireEvent.click(buttons[0]!);
    expect(onPlace).toHaveBeenCalledWith('overlive_raid');
  });
});

describe('legend', () => {
  it('explains shapes and colours, and folds', () => {
    const { container } = renderWithProviders(
      <ReactFlowProvider>
        <GraphLegend />
      </ReactFlowProvider>
    );
    expect(screen.getByText('Moment (something happens)')).toBeTruthy();
    expect(screen.getByText('Number')).toBeTruthy();
    fireEvent.click(container.querySelector('.vs-logic-legend-toggle')!);
    expect(screen.queryByText('Moment (something happens)')).toBeNull();
    fireEvent.click(container.querySelector('.vs-logic-legend-toggle')!);
    expect(screen.getByText('Moment (something happens)')).toBeTruthy();
  });
});

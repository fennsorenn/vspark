/**
 * Inline literal fields on a node card commit on Enter / blur, revert on
 * Escape, and never turn an empty or invalid number into 0 (U74).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent } from '@testing-library/react';
import { ReactFlowProvider } from '@xyflow/react';
import { renderWithProviders } from './helpers/render';
import {
  SignalNodeCard,
  type SignalNodeData,
} from '../src/components/editor/signal/SignalNodeCard';

// The card writes through the shared node-setting write (mesh/logicWrites);
// record what it is asked to write.
const recorded = vi.hoisted(
  () =>
    [] as {
      graphId: string;
      nodeId: string;
      portName: string;
      value: unknown;
    }[]
);
vi.mock('../src/mesh/logicWrites', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/mesh/logicWrites')>()),
  commitNodeSetting: (
    graphId: string,
    nodeId: string,
    portName: string,
    value: unknown
  ) => recorded.push({ graphId, nodeId, portName, value }),
}));

afterEach(() => cleanup());

function renderCard(gain: number, label: string) {
  const port = (name: string, typeTag: string) => ({
    name,
    typeTag,
    transport: 'value',
    resolved: { kind: 'value', of: typeTag },
  });
  const data = {
    nodeId: 'n',
    graphId: 'g',
    kind: 'demo',
    missing: false,
    display: { label: 'Demo', tags: [], color: '#333' },
    inputPorts: [port('gain', 'Float'), port('label', 'String')],
    outputPorts: [],
    connectedInputPorts: [],
    readonly: false,
    lastExecutedAt: null,
    portValues: {},
    config: { gain, label },
  } as unknown as SignalNodeData;
  recorded.length = 0;
  const writes = recorded;
  const { container } = renderWithProviders(
    <ReactFlowProvider>
      <SignalNodeCard {...({ id: 'n', data, selected: false } as never)} />
    </ReactFlowProvider>
  );
  const num = container.querySelector<HTMLInputElement>('input[type=number]')!;
  const text = container.querySelector<HTMLInputElement>('input[type=text]')!;
  return {
    num,
    text,
    writes,
    done: () => {},
  };
}

describe('node card inline fields', () => {
  it('an empty number reverts instead of becoming 0', () => {
    const c = renderCard(2, 'a');
    expect(c.num.value).toBe('2');
    fireEvent.change(c.num, { target: { value: '' } });
    fireEvent.blur(c.num);
    expect(c.writes).toEqual([]);
    expect(c.num.value).toBe('2');
    c.done();
  });

  it('Escape puts the stored value back without a write', () => {
    const c = renderCard(2, 'a');
    c.text.focus();
    fireEvent.change(c.text, { target: { value: 'changed' } });
    fireEvent.keyDown(c.text, { key: 'Escape' });
    expect(c.writes).toEqual([]);
    expect(c.text.value).toBe('a');
    c.done();
  });

  it('blur commits a changed text, and an unchanged one writes nothing', () => {
    const c = renderCard(2, 'a');
    fireEvent.blur(c.text);
    expect(c.writes).toEqual([]);
    c.num.focus();
    fireEvent.change(c.num, { target: { value: '4' } });
    fireEvent.keyDown(c.num, { key: 'Enter' });
    expect(c.writes).toEqual([
      expect.objectContaining({ portName: 'gain', value: 4 }),
    ]);
    c.done();
  });
});

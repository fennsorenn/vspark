/**
 * A refused wire is explained in words, not type notation: "this output sends
 * a moment carrying a number, but this input expects a yes/no value" instead of
 * "type mismatch: Event<Float> is not assignable to Bool".
 */
import { describe, it, expect } from 'vitest';
import { RT } from '@vspark/shared/signal_types';
import { InferGraph } from '@vspark/shared/inference';
import type { PortMeta } from '@vspark/shared/node';
import i18n from '../src/i18n';
import {
  refusalText,
  typePhrase,
} from '../src/components/editor/signal/connectRefusal';

const t = (key: string, opts?: Record<string, unknown>) =>
  i18n.t(key, { ns: 'signalGraph', lng: 'en', ...opts }) as string;

describe('refused wire text', () => {
  it('names both sides of a type mismatch in plain words', () => {
    const text = refusalText(
      RT.event(RT.primitive('Float')),
      RT.primitive('Bool'),
      'type mismatch: Event<Float> is not assignable to Bool',
      t
    );
    expect(text).toBe(
      'this output sends a moment carrying a number, but this input expects a yes/no value.'
    );
    expect(text).not.toMatch(/Event<|assignable/);
  });

  it('describes lists, bare triggers and wildcards', () => {
    expect(typePhrase(RT.list(RT.primitive('String')), t)).toBe(
      'a list of text'
    );
    expect(typePhrase(RT.event(RT.primitive('Trigger')), t)).toBe(
      'a trigger (a moment, no value)'
    );
    expect(typePhrase(RT.unknown(), t)).toBe('anything');
  });

  it('has a sentence for a downstream conflict and for anything else', () => {
    expect(
      refusalText(undefined, undefined, 'downstream conflict at n.x: A', t)
    ).toMatch(/further along/);
    expect(refusalText(undefined, undefined, 'unknown source node n', t)).toBe(
      'these two ports can’t be wired together.'
    );
  });

  it('matches what the shared inference actually says', () => {
    // Pin the refusal prefix the text keys off: a reworded inference message
    // must fail here, not silently fall back to the generic sentence.
    const ports: Record<string, PortMeta[]> = {
      src: [
        {
          name: 'out',
          direction: 'out',
          transport: 'event',
          typeTag: 'Float',
          member: 'out',
        },
      ],
      dst: [
        {
          name: 'in',
          direction: 'in',
          transport: 'value',
          typeTag: 'Bool',
          member: 'in',
        },
      ],
    };
    const g = new InferGraph(
      () => undefined,
      (kind) => ports[kind] ?? []
    );
    g.addNode('a', 'src', {});
    g.addNode('b', 'dst', {});
    const res = g.tryAddEdge({
      fromNodeId: 'a',
      fromPort: 'out',
      toNodeId: 'b',
      toPort: 'in',
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(
      refusalText(
        g.outputType('a', 'out'),
        g.inputType('b', 'in'),
        res.reason,
        t
      )
    ).toBe(
      'this output sends a moment carrying a number, but this input expects a yes/no value.'
    );
  });
});

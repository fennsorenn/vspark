/**
 * A selector hook given a new argument recomputes (audit 2026-12-22): the
 * cached value used to be keyed by collection and selector only, so
 * `useBehaviorGraph('b2')` after `'b1'` kept serving b1's graph.
 */
import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MeshProvider } from '@fennsorenn/mesh-react';
import { testPeer } from './helpers/mesh';
import { useBehaviorGraph } from '../src/mesh/behaviorGraphs';
import { useServerStatuses } from '../src/mesh/runtime';
import { typedCollection } from '@vspark/shared/models';
import { loadDoc } from './helpers/mesh';

const wrapper = ({ children }: { children: ReactNode }) => (
  <MeshProvider peer={testPeer()}>{children}</MeshProvider>
);
let t = 100;
const seed = { v: { t: 0, c: 0, n: 'seed' } };

describe('selector hooks follow their argument', () => {
  it('useBehaviorGraph switches graphs with the behavior', () => {
    const logic = typedCollection<Record<string, unknown>>(testPeer(), 'logic');
    for (const b of ['b1', 'b2'])
      loadDoc(
        logic,
        {
          id: `g-${b}`,
          ownerKind: 'behavior',
          ownerId: b,
          name: b,
          enabled: true,
          descriptor: { nodes: {}, edges: {} },
        },
        { v: { ...seed.v, t: ++t } }
      );
    const { result, rerender } = renderHook(
      ({ id }: { id: string }) => useBehaviorGraph(id)?.id,
      { wrapper, initialProps: { id: 'b1' } }
    );
    expect(result.current).toBe('g-b1');
    rerender({ id: 'b2' });
    expect(result.current).toBe('g-b2');
  });

  it('useServerStatuses switches with the kind', () => {
    const st = typedCollection<Record<string, unknown>>(
      testPeer(),
      'server_status'
    );
    loadDoc(
      st,
      { id: 'a:1', kind: 'a', key: '1' },
      { v: { ...seed.v, t: ++t } }
    );
    loadDoc(
      st,
      { id: 'b:2', kind: 'b', key: '2' },
      { v: { ...seed.v, t: ++t } }
    );
    const { result, rerender } = renderHook(
      ({ kind }: { kind: string }) => Object.keys(useServerStatuses(kind)),
      { wrapper, initialProps: { kind: 'a' } }
    );
    expect(result.current).toEqual(['1']);
    rerender({ kind: 'b' });
    expect(result.current).toEqual(['2']);
  });
});

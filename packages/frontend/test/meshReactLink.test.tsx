/**
 * mesh-react and the editor run on one copy of React, and its hooks show a
 * change made between a component's render and React's subscription (mesh
 * 0.5.1; before, tab B could stay on "No scenes yet").
 *
 * With a second React (mesh linked from its own checkout, see
 * `resolve.dedupe`), every mesh-react hook throws on its first render.
 */
import { useLayoutEffect } from 'react';
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { MeshProvider, useMeshAll } from '@fennsorenn/mesh-react';
import { typedCollection } from '@vspark/shared/models';
import { loadDoc, testPeer } from './helpers/mesh';

type Status = { id: string; kind: string; key: string };

describe('mesh-react in the editor', () => {
  it('shows a document that arrives before the subscription', () => {
    const statuses = typedCollection<Status>(testPeer(), 'server_status');
    function Keys() {
      const all = useMeshAll(statuses) as readonly Status[];
      useLayoutEffect(
        () =>
          loadDoc(
            statuses,
            { id: 'a:1', kind: 'a', key: '1' },
            { v: { t: 1, c: 0, n: 'seed' } }
          ),
        []
      );
      return <p>{all.map((s) => s.key).join()}</p>;
    }
    const { container } = render(
      <MeshProvider peer={testPeer()}>
        <Keys />
      </MeshProvider>
    );
    expect(container.textContent).toBe('1');
  });
});

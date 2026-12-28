/**
 * The top bar's server status follows the tab peer's mesh link to its own
 * server: online while linked, offline while the link is down (the transport
 * reconnects by itself), refused when the server turned the link down for a
 * version mismatch.
 */
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { MeshIncompatible, MeshPeer, MeshStatus } from '@fennsorenn/mesh';
import { serverLinkOf, useServerLink } from '../src/mesh/serverLink';

function fakePeer() {
  const links = new Set<string>();
  let incompatible: MeshIncompatible[] = [];
  const observers = new Set<(s: MeshStatus) => void>();
  const status = (): MeshStatus => ({
    peers: [...links].map((id) => ({ id })),
    incompatible,
    pendingAcks: 0,
    subscriptions: [],
    direct: {},
  });
  const peer = {
    status,
    connected: (id: string) => links.has(id),
    onStatus: (cb: (s: MeshStatus) => void) => {
      observers.add(cb);
      return () => observers.delete(cb);
    },
  } as unknown as MeshPeer;
  const notify = () => {
    for (const cb of observers) cb(status());
  };
  return {
    peer,
    observers,
    link: (id: string, up: boolean) => {
      if (up) links.add(id);
      else links.delete(id);
      notify();
    },
    refuse: (list: MeshIncompatible[]) => {
      incompatible = list;
      notify();
    },
  };
}

describe('serverLinkOf', () => {
  it('reads the link to the server only', () => {
    const f = fakePeer();
    expect(serverLinkOf(f.peer, 'srv')).toBe('offline');
    f.link('other#tab', true);
    expect(serverLinkOf(f.peer, 'srv')).toBe('offline');
    f.link('srv', true);
    expect(serverLinkOf(f.peer, 'srv')).toBe('online');
  });

  it('is refused when the server refused the link, not another peer', () => {
    const f = fakePeer();
    f.refuse([{ id: 'other#tab', reason: 'protocol' }]);
    expect(serverLinkOf(f.peer, 'srv')).toBe('offline');
    f.refuse([{ id: 'srv', reason: 'models' }]);
    expect(serverLinkOf(f.peer, 'srv')).toBe('refused');
  });
});

describe('useServerLink', () => {
  it('follows the link as it drops and comes back', () => {
    const f = fakePeer();
    const handles = { peer: f.peer, serverPeerId: 'srv' };
    const { result, unmount } = renderHook(() => useServerLink(handles));
    expect(result.current).toBe('offline');
    act(() => f.link('srv', true));
    expect(result.current).toBe('online');
    act(() => f.link('srv', false));
    expect(result.current).toBe('offline');
    act(() => f.link('srv', true));
    expect(result.current).toBe('online');
    unmount();
    expect(f.observers.size).toBe(0);
  });

  it('is offline without a peer', () => {
    const { result } = renderHook(() => useServerLink(null));
    expect(result.current).toBe('offline');
  });
});

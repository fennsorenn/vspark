/**
 * The Multiplayer window's layout (UX bundle B4): a plain status line with
 * Share…, "Pair with someone" (auto-open, success and translated errors), one
 * Contacts list for online and offline people, and the folded Advanced
 * section with the mesh and rendezvous details.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  renderWithProviders,
  screen,
  waitFor,
} from './helpers/render';
import { seedEditor } from './helpers/mesh';
import { ConnectionsWindow } from '../src/components/ConnectionsWindow';
import { DialogProvider } from '../src/components/DialogProvider';
import type { ConnectionPeer } from '../src/api/client';
import { useConnectionsStore } from '../src/store/connectionsStore';
import { useSelectionStore } from '../src/store/selectionStore';
import { resolveAnchor } from '../src/help/docs';

let peers: ConnectionPeer[] = [];
let status = 'ready';
const pairJoin = vi.fn();
const peerRemove = vi.fn(async () => ({}));
const shareObject = vi.fn(async () => ({}));
const shareCollabScene = vi.fn(async () => ({}));
vi.mock('../src/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/api/client')>()),
  getConnectionStatus: async () => ({ enabled: true, status, peerId: 'me' }),
  getConnectionIdentity: async () => ({ peerId: 'me' }),
  getConnectionPeers: async () => peers,
  getConnectionDisplayName: async () => ({ displayName: 'Me' }),
  getSharedByMe: async () => [],
  getCollabScenes: async () => [],
  getObjectGrantees: async () => [],
  pairJoin: (...a: unknown[]) =>
    (pairJoin as (...x: unknown[]) => Promise<unknown>)(...a),
  peerRemove: (...a: unknown[]) =>
    (peerRemove as (...x: unknown[]) => Promise<unknown>)(...a),
  shareObject: (...a: unknown[]) =>
    (shareObject as (...x: unknown[]) => Promise<unknown>)(...a),
  shareCollabScene: (...a: unknown[]) =>
    (shareCollabScene as (...x: unknown[]) => Promise<unknown>)(...a),
}));

const q = <T extends Element = HTMLElement>(sel: string) =>
  document.querySelector<T>(sel);

function open() {
  renderWithProviders(
    <DialogProvider>
      <ConnectionsWindow visible />
    </DialogProvider>
  );
}

const ALEX: ConnectionPeer = {
  peerId: 'alex',
  connected: true,
  displayName: 'Alex',
} as ConnectionPeer;
const RAE: ConnectionPeer = {
  peerId: 'rae',
  connected: false,
  displayName: 'Rae',
} as ConnectionPeer;

beforeEach(() => {
  peers = [];
  status = 'ready';
  pairJoin.mockReset();
  peerRemove.mockClear();
  shareObject.mockClear();
  shareCollabScene.mockClear();
  useConnectionsStore.setState({
    enabled: false,
    peers: [],
    connectedIds: [],
    nameById: {},
  });
  seedEditor({
    projectId: 'p1',
    activeSceneId: 's1',
    scenes: [{ id: 's1', name: 'Main Stage' }],
    nodes: [
      {
        id: 'n1',
        name: 'Lamp',
        kind: 'light',
        rootSceneNodeId: 's1',
        parentId: 's1',
        components: {},
        properties: {},
      },
      {
        id: 'n2',
        name: 'Crate',
        kind: 'group',
        rootSceneNodeId: 's1',
        parentId: 's1',
        components: {},
        properties: {},
      },
    ],
    selectedNodeId: null,
    selections: {},
  });
});

describe('Multiplayer window — status line and Advanced', () => {
  it('says "Ready to connect" and keeps the rendezvous details folded', async () => {
    open();
    const line = await waitFor(() => {
      const el = q('.vs-connections-status');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(line.textContent).toContain('Ready to connect');
    expect(screen.queryByText(/Direct mesh/)).toBeNull();

    const adv = q('.vs-connections-section-advanced')!;
    expect(adv.getAttribute('aria-expanded')).toBe('false');
    act(() => adv.click());
    expect(adv.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Direct mesh: 0 peers')).toBeTruthy();
    expect(
      screen.getByText('Rendezvous: Connected to rendezvous')
    ).toBeTruthy();
  });

  it('shows "Offline" when the rendezvous is unreachable', async () => {
    status = 'closed';
    open();
    await waitFor(() =>
      expect(q('.vs-connections-status')?.textContent).toContain('Offline')
    );
  });
});

describe('Multiplayer window — Pair with someone', () => {
  it('opens on its own while there are no contacts', async () => {
    open();
    const header = await waitFor(() => {
      const el = q('.vs-connections-section-pairing');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(header.getAttribute('aria-expanded')).toBe('true');
    expect(
      screen.getByText(
        'One of you creates a code and sends it to the other, who enters it here.'
      )
    ).toBeTruthy();
    // Folding it by hand wins over the automatic opening.
    act(() => header.click());
    expect(header.getAttribute('aria-expanded')).toBe('false');
  });

  it('stays folded once there are contacts', async () => {
    peers = [RAE];
    open();
    await screen.findByText('Rae');
    expect(
      q('.vs-connections-section-pairing')!.getAttribute('aria-expanded')
    ).toBe('false');
  });

  it('confirms a join with the name of the person paired with', async () => {
    pairJoin.mockResolvedValue({ peerId: 'mika', displayName: 'Mika' });
    open();
    const input = await waitFor(() => {
      const el = q<HTMLInputElement>('.vs-connections-pair-input');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(input.placeholder).toBe('Enter a code from someone…');
    fireEvent.change(input, { target: { value: 'k7q4m2' } });
    act(() => q('.vs-connections-pair-join')!.click());
    expect(
      await screen.findByText(
        '✓ Paired with Mika. They now appear under Contacts.'
      )
    ).toBeTruthy();
    expect(pairJoin).toHaveBeenCalledWith('K7Q4M2');
  });

  it('keeps the confirmation visible when the new contact arrives', async () => {
    pairJoin.mockImplementation(async () => {
      // The backend adds the contact and broadcasts mp_peer, which bumps the
      // revision and refetches the peer list before the join resolves.
      peers = [{ peerId: 'mika', connected: false, displayName: 'Mika' }];
      act(() =>
        useConnectionsStore.setState((s) => ({ revision: s.revision + 1 }))
      );
      return { peerId: 'mika', displayName: 'Mika' };
    });
    open();
    const input = await waitFor(() => {
      const el = q<HTMLInputElement>('.vs-connections-pair-input');
      expect(el).toBeTruthy();
      return el!;
    });
    fireEvent.change(input, { target: { value: 'k7q4m2' } });
    act(() => q('.vs-connections-pair-join')!.click());
    await screen.findByText('Mika');
    expect(
      await screen.findByText(
        '✓ Paired with Mika. They now appear under Contacts.'
      )
    ).toBeTruthy();
    expect(
      q('.vs-connections-section-pairing')!.getAttribute('aria-expanded')
    ).toBe('true');
  });

  it('translates a known rendezvous error and shows it by the code field', async () => {
    pairJoin.mockRejectedValue(new Error('pair_join failed: pair_invalid'));
    open();
    const input = await waitFor(() => {
      const el = q<HTMLInputElement>('.vs-connections-pair-input');
      expect(el).toBeTruthy();
      return el!;
    });
    fireEvent.change(input, { target: { value: 'nope' } });
    act(() => q('.vs-connections-pair-join')!.click());
    await waitFor(() =>
      expect(q('.vs-connections-pair-error')?.textContent).toBe(
        'Pairing code not found or expired.'
      )
    );
  });
});

describe('Multiplayer window — one Contacts list', () => {
  it('lists online people first, then offline ones, and unpairs after asking', async () => {
    peers = [RAE, ALEX];
    open();
    await screen.findByText('Rae');
    const rows = [...document.querySelectorAll('.vs-contact-row')];
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('Alex');
    expect(rows[0].textContent).toContain('online');
    expect(rows[0].querySelector('.vs-contact-disconnect')).toBeTruthy();
    expect(rows[1].textContent).toContain('offline');
    expect(rows[1].querySelector('.vs-contact-connect')).toBeTruthy();
    expect(q('.vs-connections-section-contacts')!.textContent).toContain('(2)');

    act(() => q('.vs-contact-unpair')!.click());
    expect(peerRemove).not.toHaveBeenCalled();
    act(() => q('.vs-contact-unpair-confirm')!.click());
    await waitFor(() => expect(peerRemove).toHaveBeenCalledWith('rae'));
  });
});

describe('Multiplayer window — Share…', () => {
  it('is disabled while nobody is connected', async () => {
    open();
    const btn = await waitFor(() => {
      const el = q<HTMLButtonElement>('.vs-connections-share');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(btn.disabled).toBe(true);
    expect(btn.title).toBe('No one connected. Connect to a contact first.');
  });

  it('shares the active scene when nothing is selected', async () => {
    peers = [ALEX];
    open();
    const btn = await waitFor(() => {
      const el = q<HTMLButtonElement>('.vs-connections-share');
      expect(el?.disabled).toBe(false);
      return el!;
    });
    expect(btn.title).toBe('Share the scene “Main Stage”');
    act(() => btn.click());
    const peerRow = await waitFor(() => {
      const el = q('.vs-connections-share-menu .vs-share-with-peer');
      expect(el).toBeTruthy();
      return el as HTMLElement;
    });
    act(() => peerRow.click());
    await waitFor(() =>
      expect(shareCollabScene).toHaveBeenCalledWith('s1', 'alex')
    );
    expect(shareObject).not.toHaveBeenCalled();
  });

  it('shares every selected object', async () => {
    peers = [ALEX];
    useSelectionStore.setState({
      selectedNodeId: 'n2',
      selections: {
        scene_node: { ids: ['n1', 'n2'], anchor: 'n1', primary: 'n2' },
      },
    });
    open();
    const btn = await waitFor(() => {
      const el = q<HTMLButtonElement>('.vs-connections-share');
      expect(el?.disabled).toBe(false);
      return el!;
    });
    expect(btn.title).toBe('Share 2 selected objects');
    act(() => btn.click());
    const everyone = await waitFor(() => {
      const el = q('.vs-connections-share-menu .vs-share-with-everyone');
      expect(el).toBeTruthy();
      return el as HTMLElement;
    });
    act(() => everyone.click());
    await waitFor(() => expect(shareObject).toHaveBeenCalledTimes(2));
    expect(shareObject).toHaveBeenCalledWith('n1', '*', 'object', false);
    expect(shareObject).toHaveBeenCalledWith('n2', '*', 'object', false);
  });
});

describe('help anchors', () => {
  it('sends the old #connected anchor to #contacts', () => {
    expect(resolveAnchor('multiplayer', 'connected')).toBe('contacts');
    expect(resolveAnchor('multiplayer', 'pairing')).toBe('pairing');
    expect(resolveAnchor('scene', 'connected')).toBe('connected');
  });
});

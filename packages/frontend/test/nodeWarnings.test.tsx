/**
 * Node-card warnings (signal/nodeWarnings.tsx). Spawn Clip warns when its
 * clip loops and no timeout is set (user, 2026-12-23): such a copy only ends
 * when the clip is stopped or the project switched off.
 */
import { describe, expect, it } from 'vitest';
import { act } from '@testing-library/react';
import { renderWithProviders, screen } from './helpers/render';
import { testPeer } from './helpers/mesh';
import {
  NodeWarnings,
  kindHasWarnings,
  spawnClipWarnings,
} from '../src/components/editor/signal/nodeWarnings';
import { putDoc } from './helpers/mesh';

const data = (
  over: Partial<{
    config: unknown;
    portValues: Record<string, unknown>;
    connectedInputPorts: string[];
  }> = {}
) => ({
  config: { clipId: 'c1' },
  portValues: {},
  connectedInputPorts: [],
  ...over,
});

function seedClip(loop: boolean) {
  putDoc(testPeer().collection('track_clip'), {
    id: 'c1',
    ownerNodeId: 'n1',
    ownerLayerId: null,
    name: 'Fly',
    duration: 2,
    loop,
    mode: 'keyframes',
    lanes: {},
    events: {},
  });
}

describe('spawnClipWarnings', () => {
  it('warns for a looping clip with no timeout', () => {
    expect(spawnClipWarnings(data(), true).map((w) => w.key)).toEqual([
      'spawnLoopNoTimeout',
    ]);
    expect(
      spawnClipWarnings(data({ config: { clipId: 'c1', timeout: 0 } }), true)
    ).toHaveLength(1);
    expect(
      spawnClipWarnings(data({ config: { clipId: 'c1', timeout: '' } }), true)
    ).toHaveLength(1);
  });

  it('is quiet for a clip that does not loop, or one we do not know', () => {
    expect(spawnClipWarnings(data(), false)).toEqual([]);
    expect(spawnClipWarnings(data(), undefined)).toEqual([]);
  });

  it('is quiet with a timeout typed in or wired', () => {
    expect(
      spawnClipWarnings(data({ config: { clipId: 'c1', timeout: 5 } }), true)
    ).toEqual([]);
    expect(
      spawnClipWarnings(data({ connectedInputPorts: ['timeout'] }), true)
    ).toEqual([]);
  });

  it('points at the Spawn Clip help section', () => {
    expect(spawnClipWarnings(data(), true)[0]!.help).toEqual({
      topic: 'logic',
      anchor: 'spawn-clip',
    });
  });
});

describe('NodeWarnings on the card', () => {
  it('only spawn_clip warns so far', () => {
    expect(kindHasWarnings('spawn_clip')).toBe(true);
    expect(kindHasWarnings('track_clip_trigger')).toBe(false);
  });

  it('shows the warning for a looping clip, live as the loop flag changes', () => {
    seedClip(true);
    const { container } = renderWithProviders(
      <NodeWarnings kind="spawn_clip" data={data()} />
    );
    expect(container.querySelector('.vs-signal-node-warning')).not.toBeNull();
    expect(screen.getByRole('note').textContent).toMatch(/loops/);
    act(() => seedClip(false));
    expect(container.querySelector('.vs-signal-node-warning')).toBeNull();
  });

  it('reads a wired clip id from the last value the node received', () => {
    seedClip(true);
    const { container } = renderWithProviders(
      <NodeWarnings
        kind="spawn_clip"
        data={data({
          config: {},
          connectedInputPorts: ['clipId'],
          portValues: { 'in:clipId': 'c1' },
        })}
      />
    );
    expect(container.querySelector('.vs-signal-node-warning')).not.toBeNull();
  });
});

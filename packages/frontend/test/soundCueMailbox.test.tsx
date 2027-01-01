/**
 * The page hears its project's sound cues from the project's mailbox, and only
 * the ones sent while it listens: the mailbox keeps each for a few seconds.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { MeshProvider } from '@fennsorenn/mesh-react';
import { soundCueId } from '@vspark/shared';
import { useSoundCues } from '../src/mesh/soundCues';
import { hold, seedEditor, testPeer } from './helpers/mesh';

const wrapper = ({ children }: { children: ReactNode }) => (
  <MeshProvider peer={testPeer()}>{children}</MeshProvider>
);

afterEach(() => vi.restoreAllMocks());

describe('sound cues from the mailbox', () => {
  it('plays a cue sent while listening, not one from before, none once gone', async () => {
    const played: string[] = [];
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (
      this: HTMLMediaElement
    ) {
      played.push(this.src.split('/').pop()!);
      return Promise.resolve();
    });
    seedEditor({
      projectId: 'p',
      assets: ['old', 'new', 'late'].map((id) => ({
        id,
        name: id,
        kind: 'audio',
        url: `/assets/${id}`,
      })),
    } as never);
    hold('project', 'p');
    const box = testPeer().mailboxes.create('sound_cue', {
      id: soundCueId('p'),
      parent: { rtype: 'project', id: 'p' },
      timeoutMs: 5000,
    });
    await box.ack;
    const cue = (id: string) =>
      box.send({ projectId: 'p', cueId: id, assetId: id, action: 'play' }).ack;
    await cue('old');
    await new Promise((r) => setTimeout(r, 20));
    const { unmount } = renderHook(() => useSoundCues('p', true), { wrapper });
    await new Promise((r) => setTimeout(r, 20));
    await cue('new');
    await waitFor(() => expect(played).toContain('new'));
    expect(played).toEqual(['new']);
    unmount();
    await cue('late');
    await new Promise((r) => setTimeout(r, 50));
    expect(played).toEqual(['new']);
  });
});

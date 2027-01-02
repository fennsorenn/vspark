/**
 * components.emotionDetection.test.tsx
 *
 * The Emotion Detection settings: the calibration profile (create, select),
 * the emotion list, and the capture flow — get ready, ask the server through
 * `config.captureRequest`, follow its `emotion` status.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  renderWithProviders,
  screen,
  fireEvent,
  act,
  i18n,
} from './helpers/render';
import { DialogProvider } from '../src/components/DialogProvider';
import { type Behavior } from '../src/store/editorTypes';
import {
  EmotionDetectionProps,
  EmotionOverrideNote,
} from '../src/components/editor/EmotionDetectionProps';
import { resetTestPeer, seedEditor, testPeer } from './helpers/mesh';
import {
  defaultEmotions,
  EMOTION_CHANNELS,
} from '@vspark/shared/emotionDetection';
import { typedCollection } from '@vspark/shared/models';
import { loadDoc } from './helpers/mesh';
import { parentIdOf } from '../src/mesh/tree';

const tp = (key: string, opts?: Record<string, unknown>) =>
  i18n.t(`emotionDetection.${key}`, { ns: 'properties', ...opts });

let clock = 1000;
const put = (rtype: string, doc: { id: string } & Record<string, unknown>) =>
  loadDoc(typedCollection<{ id: string }>(testPeer(), rtype), doc, {
    v: { t: ++clock, c: 0, n: 'seed' },
  });

const behavior = () =>
  typedCollection<Behavior>(testPeer(), 'behavior').get('b1') as Behavior;
const config = () => behavior().config as Record<string, any>;

function Host() {
  return (
    <DialogProvider>
      <EmotionDetectionProps
        comp={behavior()}
        nameOptions={['happy', 'Fcl_ALL_Joy']}
      />
    </DialogProvider>
  );
}
const render = () => renderWithProviders(<Host />);

const seed = (cfg: Record<string, unknown> = {}) => {
  seedEditor({ projectId: 'proj-1' });
  put('behavior', {
    id: 'b1',
    nodeId: 'avatar-1',
    kind: 'emotion_detection',
    enabled: true,
    config: cfg,
  });
};
const seedProfile = (captures: unknown[] = [], source = '') =>
  put('emotion_profile', {
    id: 'p1',
    projectId: 'proj-1',
    name: 'My face',
    source,
    captures,
  });
const status = (fields: Record<string, unknown>) =>
  act(() => {
    put('server_status', {
      id: 'emotion:b1',
      kind: 'emotion',
      key: 'b1',
      ...fields,
    });
  });

beforeEach(() => {
  resetTestPeer();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('EmotionDetectionProps', () => {
  it('shows the five preset emotions and asks for a calibration first', () => {
    seed();
    const { container } = render();
    expect(container.querySelectorAll('.vs-emotion-label')).toHaveLength(5);
    expect(screen.getByText(tp('profileNoneHint'))).toBeTruthy();
    // Nothing can be recorded without a calibration.
    expect(
      (container.querySelector('.vs-emotion-rec-neutral') as HTMLButtonElement)
        .disabled
    ).toBe(true);
  });

  it('creates a calibration for the project and selects it', async () => {
    seed();
    const { container } = render();
    await act(async () => {
      fireEvent.click(container.querySelector('.vs-emotion-profile-new')!);
    });
    const profiles = typedCollection<Record<string, any>>(
      testPeer(),
      'emotion_profile'
    ).all();
    expect(profiles).toHaveLength(1);
    expect(profiles[0]).toMatchObject({ captures: [] });
    expect(parentIdOf(profiles[0])).toBe('proj-1');
    expect(config().profileId).toBe(profiles[0].id);
  });

  it('lists only the calibrations of this project', () => {
    seed({ profileId: 'p1' });
    seedProfile([], 'mediapipe_tracker');
    put('emotion_profile', {
      id: 'other',
      projectId: 'proj-2',
      name: 'Elsewhere',
      source: '',
      captures: [],
    });
    const { container } = render();
    const options = [
      ...container.querySelectorAll('.vs-emotion-profile option'),
    ].map((o) => o.textContent);
    expect(options).toEqual([tp('profileNone'), 'My face']);
    expect(
      screen.getByText(tp('profileSource', { source: 'mediapipe_tracker' }))
    ).toBeTruthy();
  });

  it('edits the emotion list', () => {
    seed({ profileId: 'p1', emotions: defaultEmotions() });
    seedProfile();
    const { container, rerender } = render();
    fireEvent.click(container.querySelectorAll('.vs-emotion-enabled')[1]);
    expect(config().emotions[1]).toMatchObject({ id: 'angry', enabled: false });
    rerender(<Host />);
    fireEvent.click(container.querySelector('.vs-emotion-add')!);
    expect(config().emotions).toHaveLength(6);
    rerender(<Host />);
    fireEvent.click(container.querySelectorAll('.vs-emotion-remove')[0]);
    expect(config().emotions.map((e: { id: string }) => e.id)).not.toContain(
      'happy'
    );
    rerender(<Host />);
    fireEvent.click(container.querySelectorAll('.vs-emotion-target-add')[0]);
    expect(config().emotions[0].targets).toHaveLength(2);
    rerender(<Host />);
    fireEvent.click(container.querySelector('.vs-emotion-reset')!);
    expect(config().emotions).toEqual(defaultEmotions());
  });

  it('records a capture: get ready, ask the server, follow its status', () => {
    vi.useFakeTimers();
    seed({ profileId: 'p1' });
    seedProfile();
    const { container } = render();
    const button = () =>
      container.querySelector('.vs-emotion-rec') as HTMLButtonElement;

    fireEvent.click(button());
    expect(button().textContent).toBe(tp('getReady', { s: 2 }));
    expect(config().captureRequest).toBeUndefined();
    // Another capture cannot start meanwhile.
    expect(
      (container.querySelector('.vs-emotion-rec-neutral') as HTMLButtonElement)
        .disabled
    ).toBe(true);

    act(() => {
      vi.advanceTimersByTime(2200);
    });
    const request = config().captureRequest;
    expect(request).toMatchObject({
      emotion: 'happy',
      talking: false,
      seconds: 3,
    });

    status({
      capture: {
        handled: request.id,
        recording: { id: request.id, endsAt: Date.now() + 3000 },
        last: null,
      },
    });
    expect(button().textContent).toBe(tp('recording', { s: 3 }));

    status({
      capture: {
        handled: request.id,
        recording: null,
        last: { id: request.id, ok: true, frames: 90 },
      },
    });
    expect(button().textContent).toBe(tp('record'));
  });

  it('cancels during the countdown without asking the server', () => {
    vi.useFakeTimers();
    seed({ profileId: 'p1' });
    seedProfile();
    const { container } = render();
    const button = container.querySelector(
      '.vs-emotion-rec-talking'
    ) as HTMLButtonElement;
    fireEvent.click(button);
    fireEvent.click(button);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(config().captureRequest).toBeUndefined();
    expect(button.textContent).toBe(tp('recordTalking'));
  });

  it('says so when no face data arrives, and why a capture failed', () => {
    vi.useFakeTimers();
    seed({ profileId: 'p1' });
    seedProfile();
    const { container } = render();
    fireEvent.click(container.querySelector('.vs-emotion-rec-neutral')!);
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByText(tp('errorWaiting'))).toBeTruthy();
    const id = config().captureRequest.id;
    status({
      capture: {
        handled: id,
        recording: null,
        last: { id, ok: false, frames: 1, error: 'no-frames' },
      },
    });
    expect(screen.getByText(tp('error.no-frames'))).toBeTruthy();
  });

  it('marks what is recorded, deletes a recording, and shows fit warnings and strengths', () => {
    const frame = new Array(EMOTION_CHANNELS.length).fill(0.1);
    seed({ profileId: 'p1' });
    seedProfile([
      { emotion: null, talking: false, frames: [frame] },
      { emotion: 'happy', talking: false, frames: [frame] },
    ]);
    const { container } = render();
    status({
      report: [{ emotion: 'happy', margin: 0.01, crosstalk: 0 }],
      emotions: ['happy'],
      strengths: [0.5],
      holding: true,
    });
    expect(screen.getByText(tp('warnWeak'))).toBeTruthy();
    expect(screen.getByText(tp('holding'))).toBeTruthy();
    expect(container.querySelector('.vs-emotion-rec-clear')).toBeTruthy();
    fireEvent.click(container.querySelector('.vs-emotion-rec-neutral-clear')!);
    const profile = typedCollection<Record<string, any>>(
      testPeer(),
      'emotion_profile'
    ).get('p1')!;
    expect(
      profile.captures.map((c: { emotion: string | null }) => c.emotion)
    ).toEqual(['happy']);
  });

  it('tells the mapper panel which expressions it takes over, only while it is on', () => {
    seed({
      emotions: [
        { id: 'happy', targets: [{ key: 'happy' }, { key: 'Fcl_ALL_Joy' }] },
        { id: 'sad', enabled: false, targets: [{ key: 'sad' }] },
      ],
    });
    const view = renderWithProviders(<EmotionOverrideNote nodeId="avatar-1" />);
    expect(view.container.textContent).toBe(
      tp('overrideNote', { keys: 'happy, Fcl_ALL_Joy' })
    );
    view.unmount();
    expect(
      renderWithProviders(<EmotionOverrideNote nodeId="avatar-2" />).container
        .textContent
    ).toBe('');
  });
});

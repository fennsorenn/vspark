/**
 * Emotion Detection: the profile name field must not write back a name it
 * showed before the profile was renamed elsewhere.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { renderWithProviders, fireEvent, act } from './helpers/render';
import { DialogProvider } from '../src/components/DialogProvider';
import { type Behavior } from '../src/store/editorTypes';
import { EmotionDetectionProps } from '../src/components/editor/EmotionDetectionProps';
import { resetTestPeer, seedEditor, testPeer } from './helpers/mesh';
import { typedCollection } from '@vspark/shared/models';
import { loadDoc } from './helpers/mesh';

let clock = 1000;
const put = (rtype: string, doc: { id: string } & Record<string, unknown>) =>
  loadDoc(typedCollection<{ id: string }>(testPeer(), rtype), doc, {
    v: { t: ++clock, c: 0, n: 'seed' },
  });
const behavior = () =>
  typedCollection<Behavior>(testPeer(), 'behavior').get('emo-1') as Behavior;

beforeEach(() => resetTestPeer());

describe('Emotion Detection — profile name', () => {
  it('leaving the name field untouched keeps a name changed elsewhere', () => {
    seedEditor({ projectId: 'proj-1' });
    put('emotion_profile', {
      id: 'prof-1',
      projectId: 'proj-1',
      name: 'My face',
      source: '',
      captures: [],
    });
    put('behavior', {
      id: 'emo-1',
      nodeId: 'avatar-1',
      kind: 'emotion_detection',
      enabled: true,
      config: { profileId: 'prof-1' },
    });
    const { container } = renderWithProviders(
      <DialogProvider>
        <EmotionDetectionProps comp={behavior()} nameOptions={[]} />
      </DialogProvider>
    );

    act(() => {
      testPeer()
        .collection('emotion_profile')
        .set('prof-1', 'name', 'Renamed elsewhere');
    });
    const input = container.querySelector(
      '.vs-emotion-profile-name'
    ) as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.blur(input);

    expect(
      typedCollection<{ name: string }>(testPeer(), 'emotion_profile').get(
        'prof-1'
      )!.name
    ).toBe('Renamed elsewhere');
  });
});

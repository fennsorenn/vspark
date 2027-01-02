import { describe, it, expect } from 'vitest';
import {
  audioPageScenes,
  defaultAudioSettings,
  routeAudio,
  type AudioSettingsDoc,
  type ViewerPresenceDoc,
} from '../src/audioOutput';

/**
 * Project audio output: which open page plays the project's sound
 * (dev-notes/plans/setup-session-fixes.md, workstream I).
 */

const P = 'proj';
const page = (
  id: string,
  source: ViewerPresenceDoc['source'],
  sceneId: string | null = 'S1',
  extra: Partial<ViewerPresenceDoc> = {}
): ViewerPresenceDoc => ({
  id,
  projectId: P,
  page: sceneId === null ? 'audio' : 'compose',
  sceneId,
  source,
  obsActive: null,
  ...extra,
});
const settings = (s: Partial<AudioSettingsDoc> = {}): AudioSettingsDoc => ({
  ...defaultAudioSettings(P),
  ...s,
});

describe('routeAudio — auto', () => {
  it('prefers one output window over browser sources and tabs', () => {
    const r = routeAudio(
      P,
      settings(),
      [page('b', 'browser'), page('o', 'obs'), page('w', 'window')],
      null
    );
    expect(r).toMatchObject({ media: ['w'], cues: 'w', note: null });
  });

  it('plays on one OBS source only, and says it guessed', () => {
    const r = routeAudio(
      P,
      settings(),
      [page('o2', 'obs', 'S2'), page('o1', 'obs', 'S1')],
      null
    );
    expect(r.media).toEqual(['o1']);
    expect(r.note).toBe('auto-guess');
  });

  it('picks the source OBS shows on air (websocket, else its own event)', () => {
    const pages = [page('o1', 'obs', 'S1'), page('o2', 'obs', 'S2')];
    expect(routeAudio(P, settings(), pages, new Set(['S2'])).media).toEqual([
      'o2',
    ]);
    const evented = [
      page('o1', 'obs', 'S1', { obsActive: false }),
      page('o2', 'obs', 'S2', { obsActive: true }),
    ];
    expect(routeAudio(P, settings(), evented, null)).toMatchObject({
      media: ['o2'],
      note: null,
    });
  });

  it('keeps the page that already plays when nothing better appeared', () => {
    const prev = routeAudio(P, settings(), [page('o2', 'obs')], null);
    const r = routeAudio(
      P,
      settings(),
      [page('o1', 'obs'), page('o2', 'obs')],
      null,
      prev
    );
    expect(r.media).toEqual(['o2']);
  });

  it('says so when nothing is open', () => {
    expect(routeAudio(P, settings(), [], null)).toMatchObject({
      media: [],
      cues: null,
      note: 'no-output',
    });
  });

  it('never routes to an audio page', () => {
    expect(
      routeAudio(P, settings(), [page('a', 'obs', null)], null).media
    ).toEqual([]);
  });
});

describe('routeAudio — manual', () => {
  it('plays each picked scene once, in its output window if it has one; sounds on the first', () => {
    const r = routeAudio(
      P,
      settings({ mode: 'manual', scenes: ['S2', 'S1'] }),
      [
        page('t1', 'browser', 'S1'),
        page('w1', 'window', 'S1'),
        page('o2', 'obs', 'S2'),
        page('o3', 'obs', 'S3'),
      ],
      null
    );
    expect(r.media).toEqual(['o2', 'w1']);
    expect(r.cues).toBe('o2');
  });

  it('says so when no picked scene is open', () => {
    const r = routeAudio(
      P,
      settings({ mode: 'manual', scenes: ['S9'] }),
      [page('o1', 'obs')],
      null
    );
    expect(r).toMatchObject({ media: [], note: 'no-scene' });
  });
});

describe('routeAudio — dedicated audio page', () => {
  const pages = [
    page('v', 'obs', 'S1'),
    page('aw', 'window', null),
    page('ab', 'obs', null),
  ];
  it('web plays on the audio page in OBS, never on a viewer', () => {
    expect(routeAudio(P, settings({ mode: 'web' }), pages, null)).toMatchObject(
      {
        media: ['ab'],
        cues: 'ab',
        scenes: ['S1'],
      }
    );
  });
  it('app plays on the audio window, with the chosen device', () => {
    expect(
      routeAudio(P, settings({ mode: 'app', device: 'Cable' }), pages, null)
    ).toMatchObject({ media: ['aw'], device: 'Cable' });
  });
  it('waits for its page', () => {
    expect(
      routeAudio(P, settings({ mode: 'app' }), [page('v', 'obs')], null)
    ).toMatchObject({ media: [], note: 'no-output' });
  });
});

describe('audioPageScenes', () => {
  const viewers = [
    page('a', 'obs', 'S1', { obsActive: false }),
    page('b', 'obs', 'S2', { obsActive: true }),
    page('c', 'browser', 'S3'),
  ];
  it('on air by websocket first, then by OBS events, then picked, then open', () => {
    expect(audioPageScenes(settings(), viewers, new Set(['S3']))).toEqual([
      'S3',
    ]);
    expect(audioPageScenes(settings(), viewers, null)).toEqual(['S2']);
    const quiet = viewers.map((v) => ({ ...v, obsActive: null }));
    expect(audioPageScenes(settings({ scenes: ['S1'] }), quiet, null)).toEqual([
      'S1',
    ]);
    expect(audioPageScenes(settings(), quiet, null)).toEqual([
      'S1',
      'S2',
      'S3',
    ]);
  });
});

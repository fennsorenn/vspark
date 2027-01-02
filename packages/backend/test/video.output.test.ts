import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { makeTestApp } from './helpers/testApp.js';
import { getMeshCollection } from '../src/mesh/index.js';
import { getDb } from '../src/db/index.js';
import { viewerPresenceCollection } from '../src/audio_output/manager.js';
import {
  routeAllVideo,
  setVideoOnAirSource,
  videoRouteCollection,
} from '../src/video_output/manager.js';
import type { ViewerPresenceDoc } from '@vspark/shared/audioOutput';
import {
  routeVideo,
  videoRouteId,
  videoSettingsId,
  defaultVideoSettings,
} from '@vspark/shared/videoOutput';
import { RUNTIME } from '@vspark/shared/models';
import { putDoc } from './helpers/mesh.js';

/**
 * Project video output: compose scenes that are not on air render slowly
 * when the project's video settings say so. On-air comes from obs-websocket
 * first, else from an OBS browser source's own event; unknown means normal.
 */
const page = (
  id: string,
  over: Partial<ViewerPresenceDoc> = {}
): ViewerPresenceDoc => ({
  id: `vp:${id}`,
  projectId: 'p',
  page: 'compose',
  sceneId: 'S1',
  source: 'window',
  obsActive: null,
  ...over,
});

describe('routeVideo', () => {
  const on = { ...defaultVideoSettings('p'), offAirThrottle: true };

  it('slows nothing while the setting is off', () => {
    expect(
      routeVideo('p', defaultVideoSettings('p'), [page('a')], new Set()).offAir
    ).toEqual([]);
  });

  it('obs-websocket decides first: scenes not in the program are off air', () => {
    const r = routeVideo(
      'p',
      on,
      [page('a'), page('b', { sceneId: 'S2' })],
      new Set(['S1'])
    );
    expect(r.offAir).toEqual(['vp:b']);
    expect(r.fps).toBe(2);
  });

  it('without a connection, a browser source follows its own OBS event', () => {
    const r = routeVideo(
      'p',
      on,
      [
        page('hidden', { source: 'obs', obsActive: false }),
        page('shown', { source: 'obs', obsActive: true }),
        page('unknown', { source: 'obs', obsActive: null }),
        page('window'),
      ],
      null
    );
    expect(r.offAir).toEqual(['vp:hidden']);
  });

  it('only compose-scene pages are slowed', () => {
    const r = routeVideo(
      'p',
      on,
      [
        page('cam', { page: 'camera' }),
        page('audio', { page: 'audio', sceneId: null }),
      ],
      new Set(['S9'])
    );
    expect(r.offAir).toEqual([]);
  });

  it('clamps the rate; 0 stops', () => {
    expect(routeVideo('p', { ...on, offAirFps: 0 }, [], null).fps).toBe(0);
    expect(routeVideo('p', { ...on, offAirFps: 500 }, [], null).fps).toBe(30);
    expect(routeVideo('p', { ...on, offAirFps: -1 }, [], null).fps).toBe(0);
  });
});

describe('video output', () => {
  let app: Express;
  let projectId: string;
  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    projectId = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data.id as string;
  });

  const present = (id: string, sceneId: string) =>
    putDoc(
      viewerPresenceCollection()!,
      {
        id: `vp:${id}`,
        projectId,
        page: 'compose',
        sceneId,
        source: 'window',
        obsActive: null,
      },
      { channel: RUNTIME }
    );
  const route = () => {
    routeAllVideo();
    return videoRouteCollection()!.get(videoRouteId(projectId));
  };

  it('settings persist, are checked, and drive the route', async () => {
    setVideoOnAirSource(() => new Set(['S1']));
    present('a', 'S1');
    present('b', 'S2');
    expect(route()?.offAir).toEqual([]);

    const settings = getMeshCollection('video_settings')!;
    const id = videoSettingsId(projectId);
    const out = await putDoc(settings, {
      id,
      projectId,
      offAirThrottle: true,
      offAirFps: 99,
    }).ack;
    expect(out.status).toBe('corrected'); // 99 fps clamped
    expect(settings.get(id)).toMatchObject({ offAirFps: 30 });
    expect(
      getDb().prepare('SELECT * FROM video_settings WHERE id = ?').get(id)
    ).toMatchObject({ off_air_throttle: 1, off_air_fps: 30 });
    expect(route()).toMatchObject({ offAir: ['vp:b'], fps: 30 });

    // OBS switches: the other scene goes on air.
    setVideoOnAirSource(() => new Set(['S2']));
    expect(route()?.offAir).toEqual(['vp:a']);
    // The connection drops: nothing is known, everything renders.
    setVideoOnAirSource(() => null);
    expect(route()?.offAir).toEqual([]);
  });

  it('refuses settings of another id', async () => {
    const out = await putDoc(getMeshCollection('video_settings')!, {
      id: 'vs:other',
      projectId,
      offAirThrottle: true,
      offAirFps: 2,
    }).ack;
    expect(out.status).toBe('rejected');
  });
});

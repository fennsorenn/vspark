import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { makeTestApp } from './helpers/testApp.js';
import {
  composeSceneOfUrl,
  onAirScenes,
  onOnAirChange,
  programComposeScenes,
  resetOnAir,
  setOnAir,
  windowTitleOf,
  type ObsRequest,
} from '../src/obs/onAir.js';
import { windowCaptureSettings } from '../src/obs/add_compose_scene.js';
import {
  evaluateAutoplay,
  stopAutoplayAnchor,
} from '../src/media_control/autoplay.js';
import { mediaPlaybackOf } from '../src/media_control/manager.js';
import {
  audioRouteCollection,
  routeAll,
  viewerPresenceCollection,
} from '../src/audio_output/manager.js';
import { RUNTIME } from '@vspark/shared/models';
import { putDoc } from './helpers/mesh.js';

/**
 * What OBS has on air (obs/onAir.ts): read from the program scene over
 * obs-websocket; drives the audio output and autoplay (workstream I / D3).
 */

describe('reading the program scene', () => {
  it('recognises vspark viewer URLs and output window titles', () => {
    expect(
      composeSceneOfUrl('http://localhost:3001/viewer/P/compose/S1?x=1', 'P')
    ).toBe('S1');
    expect(composeSceneOfUrl('http://h/viewer/Q/compose/S1', 'P')).toBeNull();
    expect(composeSceneOfUrl('http://h/viewer/P/cam1', 'P')).toBeNull();
    const title = 'vspark – Main: Live';
    for (const kind of ['window_capture', 'xcomposite_input'] as const)
      expect(windowTitleOf(kind, windowCaptureSettings(kind, title))).toBe(
        title
      );
  });

  it('walks nested scenes and groups, skipping hidden items', async () => {
    const scenes: Record<string, unknown[]> = {
      Program: [
        {
          sourceName: 'Cam',
          inputKind: 'browser_source',
          sceneItemEnabled: true,
        },
        {
          sourceName: 'Off',
          inputKind: 'browser_source',
          sceneItemEnabled: false,
        },
        {
          sourceName: 'Nested',
          sourceType: 'OBS_SOURCE_TYPE_SCENE',
          inputKind: null,
          sceneItemEnabled: true,
        },
        { sourceName: 'Grp', isGroup: true, sceneItemEnabled: true },
      ],
      Nested: [
        {
          sourceName: 'Win',
          inputKind: 'window_capture',
          sceneItemEnabled: true,
        },
        {
          sourceName: 'Mic',
          inputKind: 'wasapi_input_capture',
          sceneItemEnabled: true,
        },
      ],
      Grp: [
        {
          sourceName: 'Other',
          inputKind: 'browser_source',
          sceneItemEnabled: true,
        },
      ],
    };
    const inputs: Record<string, Record<string, unknown>> = {
      Cam: { url: 'http://h/viewer/P/compose/S1' },
      Off: { url: 'http://h/viewer/P/compose/S9' },
      Win: windowCaptureSettings('window_capture', 'vspark – Break'),
      Other: { url: 'http://h/viewer/P/compose/S3' },
    };
    const asked: string[] = [];
    const req: ObsRequest = async (type, data) => {
      asked.push(type);
      if (type === 'GetCurrentProgramScene')
        return { currentProgramSceneName: 'Program' };
      if (type === 'GetSceneItemList' || type === 'GetGroupSceneItemList')
        return { sceneItems: scenes[String(data?.sceneName)] ?? [] };
      if (type === 'GetInputSettings')
        return { inputSettings: inputs[String(data?.inputName)] ?? {} };
      throw new Error(type);
    };
    const out = await programComposeScenes(
      req,
      'P',
      new Map([['vspark – Break', 'S2']])
    );
    expect([...out].sort()).toEqual(['S1', 'S2', 'S3']);
    expect(asked).toContain('GetGroupSceneItemList');
    // The microphone input is never asked about.
    expect(asked.filter((t) => t === 'GetInputSettings')).toHaveLength(3);
  });
});

describe('on-air state', () => {
  let app: Express;
  let projectId: string;
  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    projectId = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data.id as string;
  });
  afterEach(() => {
    resetOnAir();
    stopAutoplayAnchor();
  });

  async function composeScene(name: string) {
    return (
      await request(app)
        .post(`/api/projects/${projectId}/compose-scenes`)
        .send({ name })
    ).body.data.id as string;
  }
  async function layer(sceneId: string, data: Record<string, unknown>) {
    return (
      await request(app)
        .post(`/api/compose-scenes/${sceneId}/layers`)
        .send({ name: 'L', x: 0, y: 0, width: 10, height: 10, ...data })
    ).body.data.id as string;
  }

  it('is unknown without OBS, tells on change, and counts included scenes', async () => {
    const main = await composeScene('Main');
    const inner = await composeScene('Inner');
    await layer(main, {
      kind: 'scene_include',
      config: { includeSceneId: inner },
    });
    expect(onAirScenes(projectId)).toBeNull();
    const told: string[] = [];
    onOnAirChange((p) => told.push(p));
    setOnAir(projectId, new Set([main]));
    setOnAir(projectId, new Set([main])); // same: no news
    expect(told).toEqual([projectId]);
    expect([...onAirScenes(projectId)!].sort()).toEqual([inner, main].sort());
  });

  it('an autoplay video starts when OBS switches to its scene', async () => {
    const main = await composeScene('Main');
    const brk = await composeScene('Break');
    const video = await layer(brk, {
      kind: 'video',
      config: { url: 'http://x/v.webm', autoplay: true },
    });
    setOnAir(projectId, new Set([main]));
    evaluateAutoplay(1000);
    expect(mediaPlaybackOf(video)).toBeUndefined();
    setOnAir(projectId, new Set([brk]));
    evaluateAutoplay(5000);
    expect(mediaPlaybackOf(video)).toMatchObject({
      state: 'playing',
      startEpoch: 5000,
    });
  });

  it('the audio output follows what OBS has on air', async () => {
    const page = (id: string, sceneId: string) =>
      putDoc(
        viewerPresenceCollection()!,
        {
          id: `vp:${id}`,
          projectId,
          page: 'compose',
          sceneId,
          source: 'obs',
          obsActive: null,
        },
        { channel: RUNTIME }
      );
    page('a', 'S1');
    page('b', 'S2');
    setOnAir(projectId, new Set(['S2']));
    routeAll();
    expect(audioRouteCollection()!.get(`ar:${projectId}`)?.media).toEqual([
      'vp:b',
    ]);
  });
});

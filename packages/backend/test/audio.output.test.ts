import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { createLoopbackPair, createMeshPeer } from '@fennsorenn/mesh';
import { MODELS, MODELS_VERSION } from '@vspark/shared/models';
import { makeClientParticipantId } from '@vspark/shared/sync';
import { makeTestApp } from './helpers/testApp.js';
import {
  getMeshCollection,
  getMeshPeer,
  resetBackendMesh,
} from '../src/mesh/index.js';
import { getDb } from '../src/db/index.js';
import {
  audioRouteCollection,
  guardPresence,
  routeAll,
  setAudioWindowSink,
  setOnAirSource,
  viewerPresenceCollection,
} from '../src/audio_output/manager.js';
import {
  audioRouteId,
  audioSettingsId,
  viewerPresenceId,
  type ViewerPresenceDoc,
} from '@vspark/shared/audioOutput';

/**
 * Project audio output (workstream I, dev-notes/plans/setup-session-fixes.md):
 * pages publish presence, the project's settings pick a mode, the server
 * publishes the route.
 */
describe('audio output', () => {
  let app: Express;
  let projectId: string;
  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    projectId = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data.id as string;
  });
  afterEach(() => resetBackendMesh());

  const present = (
    id: string,
    source: ViewerPresenceDoc['source'],
    sceneId: string | null = 'S1'
  ) =>
    viewerPresenceCollection()!.set(
      `vp:${id}`,
      '',
      {
        id: `vp:${id}`,
        projectId,
        page: sceneId === null ? 'audio' : 'compose',
        sceneId,
        source,
        obsActive: null,
      },
      { channel: 'runtime' }
    );
  const route = () => {
    routeAll();
    return audioRouteCollection()!.get(audioRouteId(projectId));
  };

  it('routes to one page, and follows pages coming and going', () => {
    present('tab', 'browser');
    expect(route()).toMatchObject({ media: ['vp:tab'], cues: 'vp:tab' });
    present('win', 'window');
    expect(route()?.media).toEqual(['vp:win']);
    viewerPresenceCollection()!.remove('vp:win', { channel: 'runtime' });
    expect(route()?.media).toEqual(['vp:tab']);
  });

  it('settings are persisted and checked; app mode asks for the audio window', async () => {
    const windows: string[][] = [];
    setAudioWindowSink((ids) => windows.push(ids));
    present('aw', 'window', null);
    const settings = getMeshCollection('audio_settings')!;
    const id = audioSettingsId(projectId);
    await settings.create({
      id,
      projectId,
      mode: 'app',
      scenes: ['S1'],
      device: 'Cable',
    }).ack;
    expect(route()).toMatchObject({ media: ['vp:aw'], device: 'Cable' });
    expect(windows.at(-1)).toEqual([projectId]);
    await new Promise((r) => setTimeout(r, 20));
    expect(
      getDb().prepare('SELECT * FROM audio_settings WHERE id = ?').get(id)
    ).toMatchObject({ mode: 'app', scenes: '["S1"]', device: 'Cable' });
    expect(
      (await settings.create({ id, projectId, mode: 'loud', scenes: [] }).ack)
        .status
    ).toBe('rejected');
  });

  it('an inactive project has no audio window; switching it on opens it', async () => {
    const windows: string[][] = [];
    setAudioWindowSink((ids) => windows.push(ids));
    await getMeshCollection('audio_settings')!.create({
      id: audioSettingsId(projectId),
      projectId,
      mode: 'app',
      scenes: [],
    }).ack;
    routeAll();
    expect(windows.at(-1)).toEqual([projectId]);
    await request(app)
      .put(`/api/projects/${projectId}`)
      .send({ active: false });
    await new Promise((r) => setTimeout(r, 20));
    expect(windows.at(-1)).toEqual([]);
    await request(app).put(`/api/projects/${projectId}`).send({ active: true });
    await new Promise((r) => setTimeout(r, 20));
    expect(windows.at(-1)).toEqual([projectId]);
  });

  it('prefers the page OBS has on air', () => {
    present('a', 'obs', 'S1');
    present('b', 'obs', 'S2');
    setOnAirSource(() => new Set(['S2']));
    expect(route()).toMatchObject({ media: ['vp:b'], note: null });
  });

  it('a tab’s presence reaches the server through its home cache and goes with its link', async () => {
    const server = getMeshPeer()!;
    const tabId = makeClientParticipantId(server.id, 'page');
    const lb = createLoopbackPair(server.id, tabId);
    server.addTransport(lb.a);
    const tab = createMeshPeer({
      modelsVersion: MODELS_VERSION,
      identity: { peerId: tabId },
      models: MODELS,
      transports: [lb.b],
      ackTimeoutMs: 500,
    });
    const flush = async () => {
      for (let i = 0; i < 12; i++) {
        await lb.flush();
        await new Promise((r) => setTimeout(r, 0));
      }
    };
    try {
      await flush();
      const vp = viewerPresenceId(tabId);
      tab
        .collection<
          ViewerPresenceDoc & Record<string, unknown>
        >('viewer_presence')
        .set(
          vp,
          '',
          {
            id: vp,
            projectId,
            page: 'compose',
            sceneId: 'S1',
            source: 'browser',
            obsActive: null,
          },
          { channel: 'runtime' }
        );
      await flush();
      // The tab decides its presence; the server holds a cache of it.
      expect(tab.deciderFor(tab.collection('viewer_presence'), vp)).toBe(
        'self'
      );
      expect(viewerPresenceCollection()!.get(vp)).toMatchObject({ projectId });
      expect(
        audioRouteCollection()!.get(audioRouteId(projectId))
      ).toMatchObject({ media: [vp], cues: vp });
      // The link drops: the cache goes, and the observer routes again.
      lb.disconnect();
      await new Promise((r) => setTimeout(r, 0));
      expect(viewerPresenceCollection()!.get(vp)).toBeUndefined();
      expect(
        audioRouteCollection()!.get(audioRouteId(projectId))?.media
      ).toEqual([]);
    } finally {
      tab.close();
    }
  });

  it('a page may only publish its own presence', () => {
    const doc = { id: 'vp:tab-1', projectId: 'p' };
    expect(guardPresence(doc, { origin: 'tab-1' })).toBe(doc);
    expect(() => guardPresence(doc, { origin: 'tab-2' })).toThrow();
  });
});

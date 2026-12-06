/**
 * Transient audio (generated audio played through `sound_cue` URLs):
 * the in-memory store, its HTTP route, MediaControlManager.playAudio / stopCue
 * and the plugin `ctx.media` / `ctx.dataDir` surface.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { MODELS } from '@vspark/shared/models';
import { createMeshPeer } from '@vspark/mesh';
import {
  TransientAudioStore,
  TRANSIENT_MAX_BYTES,
  transientAudio,
} from '../src/media_control/transient.js';
import { MediaControlManager } from '../src/media_control/manager.js';
import {
  initMeshRuntime,
  resetMeshRuntime,
  soundCueCollection,
} from '../src/mesh/runtime.js';
import { createContext, type Contributions } from '../src/plugins/context.js';
import { makeTestApp } from './helpers/testApp.js';

const wav = Buffer.from('RIFF....WAVEfmt fake audio');

describe('TransientAudioStore', () => {
  it('stores, serves and expires entries', () => {
    let t = 1000;
    const store = new TransientAudioStore(() => t);
    const id = store.put(wav, 'audio/wav', 5000);
    expect(store.get(id)).toMatchObject({ mime: 'audio/wav' });
    t += 4999;
    expect(store.get(id)?.data.equals(wav)).toBe(true);
    t += 2;
    expect(store.get(id)).toBeUndefined();
  });

  it('sweeps expired entries on put', () => {
    let t = 0;
    const store = new TransientAudioStore(() => t);
    store.put(wav, 'audio/wav', 10);
    t = 100;
    store.put(wav, 'audio/wav', 10);
    expect(store.size).toBe(1);
  });

  it('refuses empty, oversized and non-audio data', () => {
    const store = new TransientAudioStore();
    expect(() => store.put(Buffer.alloc(0), 'audio/wav')).toThrow(/empty/);
    expect(() =>
      store.put(Buffer.alloc(TRANSIENT_MAX_BYTES + 1), 'audio/wav')
    ).toThrow(/larger/);
    expect(() => store.put(wav, 'text/html')).toThrow(/not an audio type/);
  });
});

describe('GET /api/media/transient/:id', () => {
  it('serves the bytes with their type, uncached; 404 when unknown', async () => {
    const { app } = await makeTestApp();
    const id = transientAudio.put(wav, 'audio/wav');
    const res = await request(app)
      .get(`/api/media/transient/${id}`)
      .buffer(true);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('audio/wav');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(Buffer.from(res.body).equals(wav)).toBe(true);
    transientAudio.delete(id);
    expect((await request(app).get(`/api/media/transient/${id}`)).status).toBe(
      404
    );
  });
});

describe('MediaControlManager.playAudio / stopCue', () => {
  let cues: Record<string, unknown>[];
  beforeEach(() => {
    resetMeshRuntime();
    initMeshRuntime(
      createMeshPeer({
        identity: { peerId: 'test-peer' },
        models: MODELS,
        transports: [],
      })
    );
    cues = [];
    soundCueCollection()!.observe('**', (c) => {
      if (c.doc) cues.push(c.doc as Record<string, unknown>);
    });
  });

  it('publishes a cue carrying a transient URL that serves the audio', () => {
    const m = new MediaControlManager();
    const cueId = m.playAudio('p1', wav, 'audio/wav', 3);
    expect(cueId).toBeTruthy();
    expect(cues).toHaveLength(1);
    expect(cues[0]).toMatchObject({
      id: 'p1',
      projectId: 'p1',
      cueId,
      volume: 1,
    });
    expect(cues[0]).not.toHaveProperty('assetId');
    const url = String(cues[0].url);
    expect(url).toMatch(/^\/api\/media\/transient\//);
    expect(transientAudio.get(url.split('/').pop()!)?.data.equals(wav)).toBe(
      true
    );
  });

  it('stops a cue by id', () => {
    const m = new MediaControlManager();
    m.stopCue('p1', 'c9');
    expect(cues).toEqual([
      { id: 'p1', projectId: 'p1', action: 'stop', cueId: 'c9' },
    ]);
  });

  it('is a no-op without a project, and throws on invalid audio', () => {
    const m = new MediaControlManager();
    expect(m.playAudio('', wav, 'audio/wav')).toBeNull();
    m.stopCue('', 'c');
    m.stopCue('p1', '');
    expect(cues).toHaveLength(0);
    expect(() => m.playAudio('p1', wav, 'text/plain')).toThrow();
  });

  it('returns null before the mesh is up', () => {
    resetMeshRuntime();
    expect(
      new MediaControlManager().playAudio('p1', wav, 'audio/wav')
    ).toBeNull();
  });
});

describe('plugin ctx.media / ctx.dataDir', () => {
  let dir: string;
  let cues: Record<string, unknown>[];
  const prev = process.env.VSPARK_PLUGINS_DIR;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'vspark-media-'));
    process.env.VSPARK_PLUGINS_DIR = dir;
    resetMeshRuntime();
    initMeshRuntime(
      createMeshPeer({
        identity: { peerId: 'test-peer' },
        models: MODELS,
        transports: [],
      })
    );
    cues = [];
    soundCueCollection()!.observe('**', (c) => {
      if (c.doc) cues.push(c.doc as Record<string, unknown>);
    });
  });
  afterEach(() => {
    if (prev === undefined) delete process.env.VSPARK_PLUGINS_DIR;
    else process.env.VSPARK_PLUGINS_DIR = prev;
    rmSync(dir, { recursive: true, force: true });
  });

  const ctxOf = () => {
    const contributions: Contributions = {
      disposers: [],
    } as unknown as Contributions;
    const ctx = createContext({
      pluginId: 'demo',
      version: '1.0.0',
      config: {},
      shared: {},
      accounts: {} as never,
      contributions,
    });
    return { ctx, contributions };
  };

  it('plays Uint8Array audio and stops it; dispose stops what still plays', async () => {
    const { ctx, contributions } = ctxOf();
    const a = ctx.media.play('p1', {
      data: new Uint8Array(wav),
      mime: 'audio/wav',
    });
    const b = ctx.media.play('p1', {
      data: wav,
      mime: 'audio/wav',
      volume: 0.5,
    });
    expect(a && b).toBeTruthy();
    ctx.media.stop('p1', a!);
    for (const d of contributions.disposers) await d();
    const stops = cues.filter((c) => c.action === 'stop').map((c) => c.cueId);
    // a stopped explicitly, b stopped by dispose — a not stopped twice.
    expect(stops).toEqual([a, b]);
  });

  it('dataDir is the plugin data folder, created on access', () => {
    const { ctx } = ctxOf();
    const d = ctx.dataDir;
    expect(d).toBe(join(dir, 'demo', 'data'));
    expect(existsSync(d)).toBe(true);
  });
});

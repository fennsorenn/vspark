/**
 * Generated audio (played through `sound_cue`s as mesh blobs):
 * MediaControlManager.playAudio / stopCue and the plugin `ctx.media` /
 * `ctx.dataDir` surface.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { MODELS } from '@vspark/shared/models';
import { createMeshPeer } from '@fennsorenn/mesh';
import { createHash } from 'node:crypto';
import {
  GENERATED_AUDIO_MAX_BYTES,
  MediaControlManager,
} from '../src/media_control/manager.js';
import {
  initMeshRuntime,
  meshBlobs,
  resetMeshRuntime,
  soundCueCollection,
} from '../src/mesh/runtime.js';
import { createContext, type Contributions } from '../src/plugins/context.js';
import { makeTestApp } from './helpers/testApp.js';

const wav = Buffer.from('RIFF....WAVEfmt fake audio');

describe('generated audio and the HTTP side route', () => {
  it('is not served over HTTP (it travels the mesh)', async () => {
    const { app } = await makeTestApp();
    const res = await request(app).get('/api/media/transient/anything');
    expect(res.headers['content-type'] ?? '').not.toContain('audio');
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

  it('publishes a cue carrying a mesh blob reference to the audio', async () => {
    const m = new MediaControlManager();
    const cueId = m.playAudio('p1', wav, 'audio/wav', 3);
    expect(cueId).toBeTruthy();
    expect(cues).toHaveLength(1);
    const hash = createHash('sha256').update(wav).digest('hex');
    expect(cues[0]).toEqual({
      id: 'sc:p1',
      projectId: 'p1',
      cueId,
      volume: 1,
      audio: { $blob: hash, mime: 'audio/wav', size: wav.length },
    });
    expect(
      Buffer.from((await meshBlobs()!.fetch(hash)).bytes).equals(wav)
    ).toBe(true);
  });

  it('stops a cue by id', () => {
    const m = new MediaControlManager();
    m.stopCue('p1', 'c9');
    expect(cues).toEqual([
      { id: 'sc:p1', projectId: 'p1', action: 'stop', cueId: 'c9' },
    ]);
  });

  it('is a no-op without a project, and throws on invalid audio', () => {
    const m = new MediaControlManager();
    expect(m.playAudio('', wav, 'audio/wav')).toBeNull();
    m.stopCue('', 'c');
    m.stopCue('p1', '');
    expect(cues).toHaveLength(0);
    expect(() => m.playAudio('p1', wav, 'text/plain')).toThrow(/audio type/);
    expect(() => m.playAudio('p1', Buffer.alloc(0), 'audio/wav')).toThrow(
      /empty/
    );
    expect(() =>
      m.playAudio(
        'p1',
        Buffer.alloc(GENERATED_AUDIO_MAX_BYTES + 1),
        'audio/wav'
      )
    ).toThrow(/larger/);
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

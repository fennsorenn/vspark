/**
 * "Add to OBS" (obs/add_compose_scene.ts) against a fake obs-websocket
 * requester that keeps a tiny OBS model: inputs, scenes with items, canvas.
 */
import { describe, it, expect } from 'vitest';
import { createLoopbackPair, createMeshPeer } from '@fennsorenn/mesh';
import { MODELS } from '@vspark/shared/models';
import type { ObsCommandReply } from '@vspark/shared/types';
import {
  addComposeSceneToObs,
  handleObsCommand,
  windowCaptureSettings,
  type ComposeSceneForObs,
  type ObsRequester,
} from '../src/obs/add_compose_scene.js';
import {
  initMeshObsCommands,
  resetMeshObsCommands,
  setObsCommandHandler,
} from '../src/mesh/obsCommands.js';

interface FakeInput {
  inputName: string;
  inputKind: string;
  settings: Record<string, unknown>;
}

class FakeObs implements ObsRequester {
  calls: Array<{ type: string; data?: Record<string, unknown> }> = [];
  inputs: FakeInput[] = [];
  scenes = new Map<string, Array<{ id: number; source: string }>>([
    ['Main', []],
  ]);
  current = 'Main';
  canvas = { baseWidth: 1920, baseHeight: 1080 };
  kinds = ['browser_source', 'window_capture'];
  failOn: string | null = null;
  private nextId = 1;

  async request(type: string, data?: Record<string, unknown>) {
    this.calls.push({ type, data });
    if (type === this.failOn) throw new Error(`${type} broke`);
    const d = data ?? {};
    switch (type) {
      case 'GetInputKindList':
        return { inputKinds: this.kinds };
      case 'GetInputList':
        return {
          inputs: this.inputs.map((i) => ({
            inputName: i.inputName,
            inputKind: i.inputKind,
            unversionedInputKind: i.inputKind,
          })),
        };
      case 'GetSceneList':
        return {
          scenes: [...this.scenes.keys()].map((sceneName) => ({ sceneName })),
        };
      case 'CreateScene':
        this.scenes.set(String(d.sceneName), []);
        return {};
      case 'GetCurrentProgramScene':
        return {
          sceneName: this.current,
          currentProgramSceneName: this.current,
        };
      case 'CreateInput': {
        this.inputs.push({
          inputName: String(d.inputName),
          inputKind: String(d.inputKind),
          settings: d.inputSettings as Record<string, unknown>,
        });
        const id = this.nextId++;
        this.scenes
          .get(String(d.sceneName))!
          .push({ id, source: String(d.inputName) });
        return { sceneItemId: id };
      }
      case 'SetInputSettings': {
        const i = this.inputs.find((x) => x.inputName === d.inputName)!;
        i.settings = { ...i.settings, ...(d.inputSettings as object) };
        return {};
      }
      case 'GetSceneItemId': {
        const item = this.scenes
          .get(String(d.sceneName))
          ?.find((x) => x.source === d.sourceName);
        if (!item) throw new Error('No scene items were found');
        return { sceneItemId: item.id };
      }
      case 'CreateSceneItem': {
        const id = this.nextId++;
        this.scenes
          .get(String(d.sceneName))!
          .push({ id, source: String(d.sourceName) });
        return { sceneItemId: id };
      }
      case 'GetVideoSettings':
        return this.canvas;
      case 'SetSceneItemTransform':
        return {};
      default:
        throw new Error(`unexpected ${type}`);
    }
  }

  types() {
    return this.calls.map((c) => c.type);
  }
}

const scene = (over: Partial<ComposeSceneForObs> = {}): ComposeSceneForObs => ({
  id: 'cs1',
  projectId: 'p1',
  name: 'Main',
  width: 1920,
  height: 1080,
  config: {},
  ...over,
});

const ORIGIN = 'http://localhost:5173';
const cmd = {
  action: 'add_compose_scene' as const,
  projectId: 'p1',
  composeSceneId: 'cs1',
  target: 'current' as const,
};

describe('addComposeSceneToObs', () => {
  it('adds a Browser Source to the current OBS scene', async () => {
    const obs = new FakeObs();
    const r = await addComposeSceneToObs(obs, {
      scene: scene(),
      viewerOrigin: ORIGIN,
      target: 'current',
    });
    expect(r).toEqual({
      ok: true,
      sceneName: 'Main',
      sourceName: 'vspark – Main',
      mode: 'browser',
      reused: false,
    });
    expect(obs.inputs).toEqual([
      {
        inputName: 'vspark – Main',
        inputKind: 'browser_source',
        settings: {
          url: `${ORIGIN}/viewer/p1/compose/cs1`,
          width: 1920,
          height: 1080,
        },
      },
    ]);
    // Same size as the canvas: no transform.
    expect(obs.types()).not.toContain('SetSceneItemTransform');
  });

  it('fits the source to the canvas when the sizes differ', async () => {
    const obs = new FakeObs();
    await addComposeSceneToObs(obs, {
      scene: scene({ width: 1280, height: 720 }),
      viewerOrigin: ORIGIN,
      target: 'current',
    });
    const t = obs.calls.find((c) => c.type === 'SetSceneItemTransform');
    expect(t?.data).toMatchObject({
      sceneName: 'Main',
      sceneItemId: 1,
      sceneItemTransform: {
        boundsType: 'OBS_BOUNDS_SCALE_INNER',
        boundsWidth: 1920,
        boundsHeight: 1080,
        positionX: 0,
        positionY: 0,
      },
    });
  });

  it('creates a new OBS scene, and refuses a name that exists or is blank', async () => {
    const obs = new FakeObs();
    const r = await addComposeSceneToObs(obs, {
      scene: scene(),
      viewerOrigin: ORIGIN,
      target: 'new',
      sceneName: '  Stream  ',
    });
    expect(r).toMatchObject({ ok: true, sceneName: 'Stream' });
    expect(obs.scenes.get('Stream')).toEqual([
      { id: 1, source: 'vspark – Main' },
    ]);

    expect(
      await addComposeSceneToObs(obs, {
        scene: scene(),
        viewerOrigin: ORIGIN,
        target: 'new',
        sceneName: 'Main',
      })
    ).toMatchObject({ ok: false, error: 'scene_exists', sceneName: 'Main' });
    expect(
      await addComposeSceneToObs(obs, {
        scene: scene(),
        viewerOrigin: ORIGIN,
        target: 'new',
        sceneName: ' ',
      })
    ).toMatchObject({ ok: false, error: 'no_scene_name' });
  });

  it('reuses an existing source: adds it to another scene, refreshes it, never duplicates it', async () => {
    const obs = new FakeObs();
    const args = {
      scene: scene(),
      viewerOrigin: ORIGIN,
      target: 'current' as const,
    };
    await addComposeSceneToObs(obs, args);
    obs.inputs[0].settings.url = 'http://stale';

    // Same scene again: already there.
    expect(await addComposeSceneToObs(obs, args)).toEqual({
      ok: true,
      sceneName: 'Main',
      sourceName: 'vspark – Main',
      mode: 'browser',
      reused: true,
      alreadyInScene: true,
    });
    expect(obs.inputs[0].settings.url).toBe(`${ORIGIN}/viewer/p1/compose/cs1`);
    expect(obs.scenes.get('Main')).toHaveLength(1);

    // Another scene: a second scene item of the same source.
    const r = await addComposeSceneToObs(obs, {
      ...args,
      target: 'new',
      sceneName: 'B',
    });
    expect(r).toMatchObject({ ok: true, sceneName: 'B', reused: true });
    expect(obs.inputs).toHaveLength(1);
    expect(obs.scenes.get('B')).toEqual([{ id: 2, source: 'vspark – Main' }]);
  });

  it('refuses a same-named source of another kind', async () => {
    const obs = new FakeObs();
    obs.inputs.push({
      inputName: 'vspark – Main',
      inputKind: 'image_source',
      settings: {},
    });
    expect(
      await addComposeSceneToObs(obs, {
        scene: scene(),
        viewerOrigin: ORIGIN,
        target: 'current',
      })
    ).toMatchObject({
      ok: false,
      error: 'source_name_taken',
      sourceName: 'vspark – Main',
    });
    expect(obs.types()).not.toContain('CreateInput');
  });

  it('adds a Window Capture source on Windows OBS with window capture on', async () => {
    const obs = new FakeObs();
    const r = await addComposeSceneToObs(obs, {
      scene: scene({ config: { obsWindowCapture: true } }),
      viewerOrigin: ORIGIN,
      target: 'current',
    });
    expect(r).toMatchObject({
      ok: true,
      mode: 'window',
      sourceName: 'vspark – Main (window)',
    });
    expect(obs.inputs[0]).toEqual({
      inputName: 'vspark – Main (window)',
      inputKind: 'window_capture',
      settings: {
        window: 'vspark – Main:Chrome_WidgetWin_1:electron.exe',
        priority: 1,
        cursor: false,
      },
    });
  });

  it('uses the X11 capture on Linux OBS, and refuses OBS without either', async () => {
    const obs = new FakeObs();
    obs.kinds = ['browser_source', 'xcomposite_input'];
    const ws = scene({ config: { obsWindowCapture: true } });
    await addComposeSceneToObs(obs, {
      scene: ws,
      viewerOrigin: ORIGIN,
      target: 'current',
    });
    expect(obs.inputs[0]).toMatchObject({
      inputKind: 'xcomposite_input',
      settings: {
        capture_window: '0\r\nvspark – Main\r\nvspark-output',
        show_cursor: false,
      },
    });

    const mac = new FakeObs();
    mac.kinds = ['browser_source', 'screen_capture'];
    expect(
      await addComposeSceneToObs(mac, {
        scene: ws,
        viewerOrigin: ORIGIN,
        target: 'current',
      })
    ).toEqual({
      ok: false,
      error: 'window_capture_unsupported',
      mode: 'window',
    });
    expect(mac.inputs).toEqual([]);
  });

  it("reports OBS's own error", async () => {
    const obs = new FakeObs();
    obs.failOn = 'CreateInput';
    expect(
      await addComposeSceneToObs(obs, {
        scene: scene(),
        viewerOrigin: ORIGIN,
        target: 'current',
      })
    ).toEqual({
      ok: false,
      error: 'obs_error',
      message: 'CreateInput broke',
      mode: 'browser',
    });
  });
});

describe('windowCaptureSettings', () => {
  it("encodes ':' and '#' in a Windows window string", () => {
    expect(
      windowCaptureSettings('window_capture', 'vspark – A:B #1').window
    ).toBe('vspark – A#3AB #221:Chrome_WidgetWin_1:electron.exe');
  });
});

describe('handleObsCommand', () => {
  const doc = {
    id: 'cs1',
    projectId: 'p1',
    kind: 'compose_scene',
    name: 'Main',
    width: 1920,
    height: 1080,
  };
  const deps = (client: ObsRequester | null) => ({
    clientFor: () => client,
    composeLayer: (id: string) => (id === 'cs1' ? doc : undefined),
    viewerOrigin: ORIGIN,
  });

  it('needs the compose scene in that project, and a connection', async () => {
    const obs = new FakeObs();
    expect(
      await handleObsCommand({ ...cmd, composeSceneId: 'x' }, deps(obs))
    ).toEqual({
      ok: false,
      error: 'not_found',
    });
    expect(
      await handleObsCommand({ ...cmd, projectId: 'p2' }, deps(obs))
    ).toEqual({
      ok: false,
      error: 'not_found',
    });
    expect(await handleObsCommand(cmd, deps(null))).toEqual({
      ok: false,
      error: 'not_connected',
    });
    expect(await handleObsCommand(cmd, deps(obs))).toMatchObject({ ok: true });
  });
});

describe('obs_command over the mesh', () => {
  it("a tab's request is answered by the server's handler", async () => {
    resetMeshObsCommands();
    const server = createMeshPeer({
      identity: { peerId: 'S' },
      models: MODELS,
      transports: [],
    });
    initMeshObsCommands(server);
    // The command hangs off its project, and the project off the server's
    // home, where the server's grant to its tabs is rooted.
    // (The backend grants its tabs read on projects with the bindings.)
    server
      .collection('project')
      .create({ id: cmd.projectId, home: 'S', name: 'P' });
    server.grants.grant({
      grantee: 'S',
      root: { rtype: 'home', id: 'S' },
      types: ['project'],
      rights: { read: true },
    });
    const seen: unknown[] = [];
    setObsCommandHandler(async (c) => {
      seen.push(c);
      return { ok: true, sceneName: 'Main' } as ObsCommandReply;
    });
    const lb = createLoopbackPair('S', 'S#t1');
    server.addTransport(lb.a);
    const tab = createMeshPeer({
      identity: { peerId: 'S#t1' },
      models: MODELS,
      transports: [lb.b],
    });
    const col = tab.collection<{ id: string }>('obs_command');
    // The tab holds the project too, as a real one does, so it places the
    // command under the server's home before sending it.
    tab.collection('project');
    void tab.subscribe({ types: ['project'] });
    const sub = tab.subscribe({ types: ['obs_command'] });
    const settle = async () => {
      for (let i = 0; i < 6; i++) {
        await lb.flush();
        await new Promise((r) => setTimeout(r, 0));
      }
    };
    await settle();
    await sub;
    const pending = col.request(
      'c1',
      { id: 'c1', ...cmd },
      { to: 'S', timeoutMs: 1000 }
    );
    await settle();
    expect(await pending).toEqual({
      status: 'replied',
      data: { id: 'c1', ok: true, sceneName: 'Main' },
    });
    expect(seen).toEqual([{ id: 'c1', ...cmd }]);
    resetMeshObsCommands();
    tab.close();
    server.close();
  });
});

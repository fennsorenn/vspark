/**
 * Composites on the server: the built-ins are listed and placed through the
 * preset path (their part ids remapped like any other id), and a part can't
 * be moved to another container or deleted on its own — whoever writes —
 * until the composite is dissolved. See @vspark/shared/composites.
 */
import { parentOf } from '@fennsorenn/mesh';
import { describe, it, expect, beforeEach } from 'vitest';
import { widgetLookSettings } from '@vspark/shared/looks';
import request from 'supertest';
import type { Express } from 'express';
import { makeTestApp } from './helpers/testApp.js';
import { getMeshPeer, getMeshCollection } from '../src/mesh/index.js';
import { logicManager } from '../src/logic/manager.js';
import {
  ALERT_COMPOSITE,
  COMPOSITE_TYPES,
  compositeMarkerOf,
  readSetting,
  PART_MOVE_REFUSED,
  writeSetting,
  GOAL_LOOKS,
  writeCssVar,
  type CompositeView,
} from '@vspark/shared/composites';
import { putDoc, removeTree } from './helpers/mesh.js';

type Doc = Record<string, unknown>;

async function seed(app: Express) {
  const projectId = (
    await request(app).post('/api/projects').send({ name: 'P' })
  ).body.data.id as string;
  const composeSceneId = (
    await request(app)
      .post(`/api/projects/${projectId}/compose-scenes`)
      .send({ name: 'C', config: {}, width: 1920, height: 1080, visible: true })
  ).body.data.id as string;
  await request(app)
    .post(`/api/projects/${projectId}/scenes`)
    .send({ name: 'S', populate: false });
  const sceneId = (await request(app).get(`/api/projects/${projectId}/scenes`))
    .body.data.scenes[0].id as string;
  return { projectId, composeSceneId, sceneId };
}

async function place(
  app: Express,
  id: string,
  target: { projectId: string; sceneId: string; composeSceneId?: string }
): Promise<string> {
  const payload = (await request(app).get(`/api/presets/builtin/${id}`)).body
    .data.payload;
  const res = await request(app)
    .post('/api/presets/instantiate')
    .send({
      payload,
      projectId: target.projectId,
      rootSceneNodeId: target.sceneId,
      rootComposeSceneId: target.composeSceneId ?? null,
    });
  expect(res.status).toBe(200);
  return res.body.data.rootId as string;
}

const layers = () => getMeshCollection('compose_layer')!;
const nodes = () => getMeshCollection('scene_node')!;

describe('placing a widget from before looks', () => {
  let app: Express;
  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
  });
  it('a saved preset with copied code gets its look as it is placed', async () => {
    const target = await seed(app);
    const payload = (
      await request(app).get('/api/presets/builtin/builtin:composite-goal')
    ).body.data.payload;
    const look = GOAL_LOOKS[2];
    payload.composeLayers[0].config = {
      ...payload.composeLayers[0].config,
      template: look.template,
      css: writeCssVar(look.css, '--w-color', '#010203'),
    };
    delete payload.composeLayers[0].config.look;
    const res = await request(app).post('/api/presets/instantiate').send({
      payload,
      projectId: target.projectId,
      rootSceneNodeId: target.sceneId,
      rootComposeSceneId: target.composeSceneId,
    });
    expect(res.status).toBe(200);
    expect(layers().get(res.body.data.rootId)?.config).toMatchObject({
      look: { id: `builtin:goal.${look.id}`, vars: { 'w-color': '#010203' } },
      template: '',
      css: '',
    });
  });
});

describe('composites — listing and placing', () => {
  let app: Express;
  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
  });

  it('lists the built-in composites with their types, apart from the presets', async () => {
    const res = await request(app).get('/api/presets/composites');
    expect(res.status).toBe(200);
    expect(
      (res.body.data as Doc[]).map((c) => [c.composite, c.rootKind])
    ).toEqual([
      ['alert', 'compose_layer'],
      ['chat_overlay', 'compose_layer'],
      ['chat_overlay_3d', 'scene_node'],
      ['scrolling_chat', 'scene_node'],
      ['goal', 'compose_layer'],
      ['countdown', 'compose_layer'],
      ['subathon', 'compose_layer'],
      ['recent_events', 'compose_layer'],
      ['top_supporters', 'compose_layer'],
      ['latest_event', 'compose_layer'],
      ['top_supporter', 'compose_layer'],
      ['ad_break', 'compose_layer'],
    ]);
    const presets = (await request(app).get('/api/presets/builtin')).body
      .data as Doc[];
    expect(presets.some((p) => String(p.id).includes('composite'))).toBe(false);
    // The old alert presets are still there (decided: kept until replaced).
    expect(presets.some((p) => p.id === 'builtin:alert-donation')).toBe(true);
  });

  it('places an alert with every part id pointing at the placed entities', async () => {
    const target = await seed(app);
    const rootId = await place(app, 'builtin:composite-alert', target);
    const marker = compositeMarkerOf('compose_layer', layers().get(rootId))!;
    expect(marker.type).toBe('alert');
    const { parts } = marker;
    for (const role of ['badgeImage', 'badgeVideo', 'caption', 'sound'])
      expect(parentOf(layers().get(parts[role]))?.id, role).toBe(rootId);
    expect(getMeshCollection('track_clip')!.get(parts.fade)).toBeDefined();
    const graph = getMeshCollection('logic')!.get(parts.queue) as Doc;
    expect(parentOf(graph)?.id).toBe(rootId);
    // Stored in document form (keyed by node id), so per-node paths address
    // the node — the preset itself carries lists.
    const nodes = (graph.descriptor as Doc).nodes as Record<string, Doc>;
    expect(Array.isArray(nodes)).toBe(false);
    expect(nodes.ev.kind).toBe('overlive_redemption');
    // The graph is valid and running: the engine accepted the trigger wiring.
    expect(logicManager.getRunningDescriptors().map((g) => g.id)).toContain(
      parts.queue
    );
  });

  it('builds the alert in % of its box, with the font in % too', async () => {
    const target = await seed(app);
    const rootId = await place(app, 'builtin:composite-alert', target);
    const marker = compositeMarkerOf('compose_layer', layers().get(rootId))!;
    const root = layers().get(rootId) as Doc;
    // The alert's own box stays in px — it is what the user resizes.
    expect((root.config as Doc).widthUnit).toBeUndefined();
    for (const role of ['badgeImage', 'badgeVideo', 'caption']) {
      const cfg = (layers().get(marker.parts[role]) as Doc).config as Doc;
      for (const k of ['xUnit', 'yUnit', 'widthUnit', 'heightUnit'])
        expect(cfg[k], `${role}.${k}`).toBe('%');
    }
    const caption = layers().get(marker.parts.caption) as Doc;
    expect((caption.config as Doc).fontSizeUnit).toBe('%');
    expect(caption.width).toBe(100);
    const fontSize = ALERT_COMPOSITE.settings.find(
      (s) => s.key === 'fontSize'
    )!;
    const view: CompositeView = {
      rtype: 'compose_layer',
      rootId,
      marker,
      get: (rtype, id) => getMeshCollection(rtype)!.get(id),
    };
    expect(fontSize.unit?.(view)).toBe('%');
  });

  it('every trigger leaves a graph the engine accepts', async () => {
    const target = await seed(app);
    const rootId = await place(app, 'builtin:composite-alert', target);
    const view = (): CompositeView => ({
      rtype: 'compose_layer',
      rootId,
      marker: compositeMarkerOf('compose_layer', layers().get(rootId))!,
      get: (rtype, id) => getMeshCollection(rtype)!.get(id),
    });
    const trigger = ALERT_COMPOSITE.settings.find((s) => s.key === 'trigger')!;
    const queueId = view().marker.parts.queue;
    for (const next of [
      'named',
      'sub',
      'gift',
      'follow',
      'raid',
      'bits',
      'tip',
      'donation',
    ]) {
      const writes = writeSetting(view(), ALERT_COMPOSITE, trigger, next);
      expect(writes.length, next).toBeGreaterThan(0);
      const acks = writes.map(
        (w) => getMeshCollection(w.rtype)!.set(w.id, w.path, w.value).ack
      );
      for (const o of await Promise.all(acks))
        expect(o.status, next).toBe('acked');
      const running = logicManager
        .getRunningDescriptors()
        .find((g) => g.id === queueId);
      expect(running, next).toBeDefined();
      expect(
        running!.descriptor.nodes.find((n) => n.id === 'ev')?.kind,
        next
      ).toBe(
        next === 'named'
          ? 'on_trigger'
          : next === 'sub'
            ? 'overlive_subscription'
            : next === 'gift'
              ? 'overlive_gift_bomb'
              : next === 'follow'
                ? 'overlive_follow'
                : next === 'raid'
                  ? 'overlive_raid'
                  : 'overlive_redemption'
      );
      expect(readSetting(view(), ALERT_COMPOSITE, trigger), next).toBe(next);
    }
  });

  it.each([
    ['goal', 'flow'],
    ['countdown', 'timer'],
    ['subathon', 'flow'],
    ['recent_events', 'flow'],
    ['top_supporters', 'flow'],
    ['latest_event', 'flow'],
    ['top_supporter', 'flow'],
    ['ad_break', 'flow'],
  ])(
    'places a %s widget whose every select / toggle keeps a running graph',
    async (type, graphRole) => {
      const target = await seed(app);
      const id = `builtin:composite-${type.replace(/_/g, '-')}`;
      const rootId = await place(app, id, target);
      const def = COMPOSITE_TYPES[type];
      const view = (): CompositeView => ({
        rtype: 'compose_layer',
        rootId,
        marker: compositeMarkerOf('compose_layer', layers().get(rootId))!,
        get: (rtype, docId) => getMeshCollection(rtype)!.get(docId),
      });
      const graphId = view().marker.parts[graphRole];
      const running = () =>
        logicManager.getRunningDescriptors().some((g) => g.id === graphId);
      expect(running()).toBe(true);
      // The widget starts on its first built-in look; the Template setting
      // and the look settings are that look's (shown in its look section).
      expect(layers().get(rootId)?.config).toMatchObject({
        look: { id: expect.stringMatching(new RegExp(`^builtin:${type}\\.`)) },
      });
      const lookOnes = new Set(widgetLookSettings(def));
      const settings = def.settings.filter(
        (s) => s.control !== 'template' && !lookOnes.has(s)
      );
      // Every setting reads a value on a fresh widget (none "unavailable"
      // that should be shown).
      for (const s of settings)
        expect(readSetting(view(), def, s), `${type}.${s.key}`).not.toBe(
          undefined
        );
      for (const s of settings) {
        const values =
          s.control === 'toggle'
            ? [false, true]
            : s.control === 'select'
              ? [...(s.options ?? [])].reverse()
              : [];
        for (const value of values) {
          const writes = writeSetting(view(), def, s, value);
          const acks = writes.map(
            (w) => getMeshCollection(w.rtype)!.set(w.id, w.path, w.value).ack
          );
          for (const o of await Promise.all(acks))
            expect(o.status, `${type}.${s.key}=${String(value)}`).toBe('acked');
          expect(running(), `${type}.${s.key}=${String(value)}`).toBe(true);
          expect(readSetting(view(), def, s), `${type}.${s.key}`).toBe(value);
        }
      }
    }
  );

  it('places the 3D composites with the marker on the node properties', async () => {
    const target = await seed(app);
    for (const [id, type] of [
      ['builtin:composite-chat-overlay-3d', 'chat_overlay_3d'],
      ['builtin:composite-scrolling-chat', 'scrolling_chat'],
    ]) {
      const rootId = await place(app, id, target);
      const marker = compositeMarkerOf('scene_node', nodes().get(rootId));
      expect(marker?.type).toBe(type);
      for (const partId of Object.values(marker!.parts))
        expect(partId.startsWith('__preset:')).toBe(false);
    }
  });
});

describe('composites — part protection', () => {
  let app: Express;
  let target: Awaited<ReturnType<typeof seed>>;
  let rootId: string;
  let parts: Record<string, string>;

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    target = await seed(app);
    rootId = await place(app, 'builtin:composite-alert', target);
    parts = compositeMarkerOf('compose_layer', layers().get(rootId))!.parts;
  });

  it('refuses moving a part out of the composite, over REST and the store', async () => {
    const res = await request(app)
      .put(`/api/compose-layers/${parts.caption}`)
      .send({ parentId: null });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe(PART_MOVE_REFUSED);
    expect(parentOf(layers().get(parts.caption))?.id).toBe(rootId);

    const outcome = await layers().move(parts.caption, {
      parent: { rtype: 'compose_layer', id: target.composeSceneId },
    }).ack;
    expect(outcome.status).toBe('rejected');
  });

  it('refuses moving a part one level deeper inside the composite', async () => {
    const group = (
      await request(app)
        .post(`/api/compose-scenes/${target.composeSceneId}/layers`)
        .send({ name: 'G', kind: 'group', parentId: rootId })
    ).body.data.id as string;
    const res = await request(app)
      .put(`/api/compose-layers/${parts.caption}`)
      .send({ parentId: group });
    expect(res.status).toBe(409);
    // Other objects may come and go freely.
    const out = await request(app)
      .put(`/api/compose-layers/${group}`)
      .send({ parentId: null });
    expect(out.status).toBe(200);
  });

  it('allows reordering parts and editing them in place', async () => {
    const res = await request(app)
      .put(`/api/compose-layers/${parts.caption}`)
      .send({ orderKey: 'a0', x: 12, config: { fontSize: 22 } });
    expect(res.status).toBe(200);
    expect(layers().get(parts.caption)?.x).toBe(12);
  });

  it('refuses deleting a part, but deletes the whole composite with its parts', async () => {
    const res = await request(app).delete(`/api/compose-layers/${parts.sound}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('COMPOSITE_PART');
    expect(layers().get(parts.sound)).toBeDefined();

    // Deleting the whole thing removes its parts with it.
    const peer = (await import('../src/mesh/index.js')).getMeshPeer()!;
    await removeTree(peer, rootId).ack;
    expect(layers().get(rootId)).toBeUndefined();
    expect(layers().get(parts.sound)).toBeUndefined();
  });

  it('dissolving lifts the protection', async () => {
    const dissolve = await request(app)
      .put(`/api/compose-layers/${rootId}`)
      .send({ config: { composite: null } });
    expect(dissolve.status).toBe(200);
    expect(compositeMarkerOf('compose_layer', layers().get(rootId))).toBeNull();
    expect(
      (
        await request(app)
          .put(`/api/compose-layers/${parts.caption}`)
          .send({ parentId: null })
      ).status
    ).toBe(200);
    expect(
      (await request(app).delete(`/api/compose-layers/${parts.sound}`)).status
    ).toBe(200);
  });

  it('protects scene-node parts the same way', async () => {
    const root = await place(app, 'builtin:composite-scrolling-chat', target);
    const { message } = compositeMarkerOf(
      'scene_node',
      nodes().get(root)
    )!.parts;
    const move = await request(app)
      .put(`/api/scene-nodes/${message}`)
      .send({ parentId: null });
    expect(move.status).toBe(409);
    const del = await request(app).delete(`/api/scene-nodes/${message}`);
    expect(del.status).toBe(409);
    expect(parentOf(nodes().get(message))?.id).toBe(root);

    await request(app)
      .put(`/api/scene-nodes/${root}`)
      .send({ properties: { composite: null } });
    expect(
      (await request(app).delete(`/api/scene-nodes/${message}`)).status
    ).toBe(200);
  });
});

describe('placing a new widget on the server (audit 2026-12-22)', () => {
  let app: Express;
  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
  });

  // The assistant places widgets through the same route as the editor; the
  // unique names and theme looks used to be applied by the editor only.
  const placeGoal = async (
    target: Awaited<ReturnType<typeof seed>>,
    place: boolean
  ) => {
    const payload = (
      await request(app).get('/api/presets/builtin/builtin:composite-goal')
    ).body.data.payload;
    const res = await request(app)
      .post('/api/presets/instantiate')
      .send({
        payload,
        projectId: target.projectId,
        rootSceneNodeId: target.sceneId,
        rootComposeSceneId: target.composeSceneId,
        ...(place ? { place: true } : {}),
      });
    expect(res.status).toBe(200);
    return res.body.data.rootId as string;
  };
  const goalVariables = (rootId: string) => {
    const ids = new Set([rootId]);
    for (const r of getMeshPeer()!.tree.subtree(rootId)) ids.add(r.id);
    return getMeshCollection('logic')!
      .all()
      .filter((g) => ids.has(String(parentOf(g)?.id)))
      .flatMap(
        (g) =>
          Object.values(
            (g.descriptor as { nodes: Record<string, unknown> }).nodes
          ) as { kind: string; defaultConfig?: { name?: string } }[]
      )
      .filter((n) => n.kind === 'variable')
      .map((n) => n.defaultConfig?.name);
  };

  it('a second goal gets its own variable, and the theme look', async () => {
    const target = await seed(app);
    putDoc(getMeshCollection('theme')!, {
      id: 't1',
      projectId: target.projectId,
      name: 'Cozy',
      sourceId: 'cozy',
      version: '1.0.0',
      order: 'a0',
      own: false,
      vars: {},
      defaults: { goal: 'builtin:goal.bar' },
    });
    const first = await placeGoal(target, true);
    const second = await placeGoal(target, true);
    expect(goalVariables(first)).toContain('goal');
    expect(goalVariables(second)).toContain('goal 2');
    expect(goalVariables(second)).not.toContain('goal');
    expect(
      (layers().get(second)?.config as { look?: { id?: string } }).look?.id
    ).toBe('builtin:goal.bar');
  });

  it('without place (a paste) the preset keeps its own names', async () => {
    const target = await seed(app);
    await placeGoal(target, true);
    const pasted = await placeGoal(target, false);
    expect(goalVariables(pasted)).toContain('goal');
  });
});

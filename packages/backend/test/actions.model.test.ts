import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { makeTestApp } from './helpers/testApp.js';
import { getMeshCollection } from '../src/mesh/index.js';
import { getDb } from '../src/db/index.js';
import { logicManager } from '../src/logic/manager.js';
import { actionLifecycle } from '../src/actions/lifecycle.js';
import { initOverliveManager } from '../src/overlive/manager.js';
import {
  ACTION_KIND,
  TRIGGER_TYPES,
  actionGraphId,
  graphFingerprint,
  normalizeActionSettings,
  registerActionKind,
  registerLegacyConverter,
  registerTriggerType,
  unregisterActionContributions,
  unregisterModelContributions,
} from '@vspark/shared/actions';
import { toDescriptorDoc, toGraphDescriptor, type GraphDescriptorDoc } from '@vspark/shared/signal';

/**
 * The trigger → steps model on the server: actions stored with a former kind
 * are converted at boot (graphs regenerated when unmodified, kept and flagged
 * when edited), plugin converters may drop actions, and an action whose
 * trigger or step type is missing does not run. Plus the per-user cooldown,
 * which only the new model has.
 */
type Json = Record<string, any>;

const actionsCol = () => getMeshCollection('action')!;
const logicCol = () => getMeshCollection('logic')!;
const graphOf = (id: string) => toGraphDescriptor(logicCol().get(actionGraphId(id))?.descriptor as GraphDescriptorDoc);
const running = () => logicManager.getRunningDescriptors().map((r) => r.id);

let app: Express;
let projectId: string;
const create = async (body: Json) => {
  const res = await request(app).post(`/api/projects/${projectId}/actions`).send(body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data as Json;
};
/** Put a stored action of a former kind and a graph "generated" for it into
 *  the replica, as hydration from the database would (the former kinds are
 *  no longer registered, so nothing else can write one). `edited`: the graph
 *  differs from what it was generated from. */
function seedLegacy(id: string, kind: string, settings: Json, edited = false) {
  const graph = {
    id: actionGraphId(id),
    label: id,
    readonly: false,
    nodes: [{ id: 'trigger', kind: 'on_trigger', position: { x: 0, y: 0 } }],
    edges: [],
  };
  const fp = graphFingerprint(graph);
  if (edited) graph.nodes.push({ id: 'extra', kind: 'log', position: { x: 0, y: 0 } });
  actionsCol().put(
    { id, projectId, kind, name: id, enabled: true, settings, templateFingerprint: fp, createdAt: '2026-01-01' },
    { v: { t: 1, c: 0, n: 'seed' } }
  );
  logicCol().put(
    { id: actionGraphId(id), ownerKind: 'action', ownerId: id, name: id, enabled: true, descriptor: toDescriptorDoc(graph) },
    { v: { t: 1, c: 0, n: 'seed' } }
  );
}

const statusOf = async (id: string) => (await request(app).get(`/api/actions/${id}`)).body.data as Json;

beforeEach(async () => {
  ({ app } = await makeTestApp({ mesh: true }));
  projectId = (await request(app).post('/api/projects').send({ name: 'P' })).body.data.id as string;
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  logicManager.close();
  unregisterActionContributions('demo');
  unregisterModelContributions('demo');
  vi.restoreAllMocks();
});

describe('boot conversion', () => {
  it('converts a former kind; its unmodified graph is regenerated', async () => {
    seedLegacy('toggle', 'hotkey', {
      shortcut: { key: 'F8' },
      mode: 'toggle',
      responses: { '0': { type: 'play_clip', clipId: 'a' }, '1': { type: 'play_clip', clipId: 'b' } },
    });
    actionLifecycle.bootSync();
    const a = actionsCol().get('toggle') as Json;
    expect(a.kind).toBe(ACTION_KIND);
    expect(a.settings).toMatchObject({
      trigger: { type: 'hotkey', shortcut: { key: 'F8' } },
      stepMode: 'cycle',
      steps: { '0': { type: 'play_clip', clipId: 'a' }, '1': { type: 'play_clip', clipId: 'b' } },
    });
    expect(await statusOf('toggle')).toMatchObject({ modified: false, templateUpdateAvailable: false });
    expect(graphOf('toggle').nodes.map((n) => n.id)).toEqual(expect.arrayContaining(['hotkey', 'cycle', 's0_sink', 's1_sink']));
    expect(running()).toContain(actionGraphId('toggle'));
  });

  it('rewrites steps stored as an array into the keyed form', async () => {
    await create({ id: 'arr', kind: ACTION_KIND, settings: normalizeActionSettings({ trigger: { type: 'hotkey' }, steps: [{ type: 'play_clip' }] }) });
    await actionsCol().set('arr', 'settings.steps', [{ type: 'play_clip', clipId: 'x' }]).ack;
    actionLifecycle.bootSync();
    expect((actionsCol().get('arr') as Json).settings.steps).toEqual({ '0': expect.objectContaining({ type: 'play_clip', clipId: 'x' }) });
  });

  it('keeps a graph the user edited and flags it', async () => {
    seedLegacy('edited', 'chat_command', { command: 'hi', reply: 'hello' }, true);
    const before = JSON.stringify(logicCol().get(actionGraphId('edited'))?.descriptor);
    actionLifecycle.bootSync();
    expect((actionsCol().get('edited') as Json).kind).toBe(ACTION_KIND);
    expect(JSON.stringify(logicCol().get(actionGraphId('edited'))?.descriptor)).toBe(before);
    expect(await statusOf('edited')).toMatchObject({ modified: true, templateUpdateAvailable: true });
  });

  it('a plugin converter may drop an action; the graph goes with it', async () => {
    registerActionKind('demo', {
      kind: 'demo_old',
      label: 'Old',
      icon: 'x',
      fields: [],
      defaults: () => ({}),
      normalize: (r) => ({ ...(r as object) }),
      build: () => ({ nodes: [{ id: 'trigger', kind: 'on_trigger', position: { x: 0, y: 0 } }], edges: [] }),
      preview: () => ({ headline: [], lines: [] }),
    });
    await create({ id: 'old', kind: 'demo_old', settings: {} });
    unregisterActionContributions('demo');
    registerLegacyConverter('demo', 'demo_old', () => null);
    actionLifecycle.bootSync();
    expect(actionsCol().get('old')).toBeUndefined();
    expect(logicCol().get(actionGraphId('old'))).toBeUndefined();
  });

  it('leaves a kind nobody converts alone (its plugin may come back)', async () => {
    registerActionKind('demo', {
      kind: 'demo_later',
      label: 'Later',
      icon: 'x',
      fields: [],
      defaults: () => ({}),
      normalize: (r) => ({ ...(r as object) }),
      build: () => ({ nodes: [], edges: [] }),
      preview: () => ({ headline: [], lines: [] }),
    });
    await create({ id: 'later', kind: 'demo_later', settings: {} });
    unregisterActionContributions('demo');
    actionLifecycle.bootSync();
    expect((actionsCol().get('later') as Json).kind).toBe('demo_later');
  });
});

describe('missing types', () => {
  it('an action whose trigger type is missing does not run', async () => {
    registerTriggerType('demo', { ...TRIGGER_TYPES.named_trigger!, type: 'demo_signal', plugin: undefined });
    await create({
      id: 'sig',
      kind: ACTION_KIND,
      settings: normalizeActionSettings({ trigger: { type: 'demo_signal', name: 'x' }, steps: [{ type: 'play_clip' }] }),
    });
    expect(running()).toContain(actionGraphId('sig'));
    unregisterModelContributions('demo');
    logicManager.reconcileOwnedBy('action', 'sig');
    // The graph is stored, but nothing starts it while the type is missing.
    expect(running()).not.toContain(actionGraphId('sig'));
    logicManager.close();
    logicManager.startAllEnabled();
    expect(running()).not.toContain(actionGraphId('sig'));
  });

  it('an action whose step type is missing does not run', async () => {
    await create({
      id: 'gone',
      kind: ACTION_KIND,
      settings: normalizeActionSettings({ trigger: { type: 'named_trigger', name: 'x' }, steps: [{ type: 'demo_gone' }] }),
    });
    expect(running()).not.toContain(actionGraphId('gone'));
  });
});

describe('per-user cooldown', () => {
  it('blocks a chatter for the cooldown, not the others', async () => {
    const ol = initOverliveManager();
    getDb()
      .prepare(`INSERT INTO overlive_accounts (id, project_id, platform, label, is_default) VALUES ('acc', ?, 'twitch', 'Main', 1)`)
      .run(projectId);
    const sent = vi.spyOn(ol, 'sendChat').mockResolvedValue(undefined);
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    await create({
      id: 'hi',
      kind: ACTION_KIND,
      settings: normalizeActionSettings({
        trigger: { type: 'chat_command', command: 'hi' },
        steps: [{ type: 'reply', template: 'hi ${user}' }],
        options: { cooldown: { seconds: 0 }, userCooldown: { seconds: 30 } },
      }),
    });
    const route = (username: string) =>
      (ol as unknown as { routeEvent: (p: string, e: Json) => void }).routeEvent(projectId, {
        type: 'chat.command',
        id: 'e',
        platform: 'twitch',
        sourceInstanceId: 'acc',
        channel: 'chan',
        timestamp: new Date(),
        raw: null,
        data: { username, displayName: username, command: 'hi', prefix: '!', args: [], text: '!hi', badges: [], isMod: false, isSub: false, isBroadcaster: false },
      });
    route('alice');
    route('alice'); // blocked: same chatter
    route('bob');
    expect(sent.mock.calls.map((c) => c[2])).toEqual(['hi alice', 'hi bob']);
    now += 31_000;
    route('alice');
    expect(sent.mock.calls.map((c) => c[2])).toEqual(['hi alice', 'hi bob', 'hi alice']);
  });
});


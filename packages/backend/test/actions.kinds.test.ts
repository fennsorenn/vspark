import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { makeTestApp } from './helpers/testApp.js';
import { getDb } from '../src/db/index.js';
import { logicManager } from '../src/logic/manager.js';
import { initOverliveManager } from '../src/overlive/manager.js';
import { triggerRouter } from '../src/triggers/router.js';
import { readVariable } from '../src/variables/store.js';
import {
  ACTION_KIND,
  STEP_TYPES,
  TRIGGER_TYPES,
  actionGraphId,
  convertLegacyAction,
  normalizeActionSettings,
} from '@vspark/shared/actions';

/**
 * The Phase-3 Action kinds (chat command / pattern / keyword, keyword combo,
 * redemption) run end to end: created over REST, their generated graphs
 * started by LogicManager, and overlive events delivered the way production
 * delivers them — through OverliveManager's routing (account resolved from the
 * action's `account` setting, wired into the trigger node). Replies, redemption
 * status calls and triggers are observed on the manager / router.
 */
type Json = Record<string, any>;

const ACC = 'acc-1';
const ACC2 = 'acc-2';

const ol = initOverliveManager();
// routeEvent is the manager's private entry point for adapter events.
const route = (projectId: string, ev: Json) =>
  (ol as unknown as { routeEvent: (p: string, e: Json) => void }).routeEvent(
    projectId,
    ev
  );

const base = (type: string, source = ACC) => ({
  type,
  id: 'evt',
  platform: 'twitch',
  sourceInstanceId: source,
  channel: 'chan',
  timestamp: new Date(),
  raw: null,
});

const commandEvent = (
  command: string,
  args: string[] = [],
  over: Json = {},
  source = ACC
) => ({
  ...base('chat.command', source),
  data: {
    messageId: 'm1',
    username: 'alice',
    displayName: 'Alice',
    command,
    prefix: '!',
    args,
    text: `!${command} ${args.join(' ')}`.trim(),
    badges: [],
    isMod: false,
    isSub: false,
    isBroadcaster: false,
    ...over,
  },
});

const chatEvent = (text: string, username = 'alice', over: Json = {}) => ({
  ...base('chat.message'),
  data: {
    messageId: 'm1',
    username,
    displayName: username[0].toUpperCase() + username.slice(1),
    text,
    tokens: [],
    badges: [],
    isMod: false,
    isSub: false,
    isBroadcaster: false,
    isAction: false,
    isHighlighted: false,
    ...over,
  },
});

const redemptionEvent = (rewardTitle: string, message = 'hello there') => ({
  ...base('redemption'),
  id: 'red-1',
  data: {
    username: 'bob',
    displayName: 'Bob',
    currency: {
      kind: 'channel_points',
      amount: 100,
      rewardTitle,
      rewardId: 'rw-1',
      requiresApproval: true,
    },
    message,
  },
});

let app: Express;
let projectId: string;
let sent: ReturnType<typeof vi.spyOn>;
let status: ReturnType<typeof vi.spyOn>;
let warn: ReturnType<typeof vi.spyOn>;

/** Create an action described in a former kind's settings: converted to the
 *  trigger → steps model first, so every scenario below runs the new model
 *  (and the conversion keeps the behaviour). */
const create = async (kind: string, settings: Json, id = kind) => {
  const converted = kind === ACTION_KIND ? settings : convertLegacyAction(kind, settings);
  const res = await request(app)
    .post(`/api/projects/${projectId}/actions`)
    .send({ id, kind: ACTION_KIND, settings: converted });
  expect(res.status).toBe(201);
  return res.body.data as Json;
};
/** Read-modify-write an action's (trigger → steps) settings over REST. */
const edit = async (id: string, change: (s: any) => void) => {
  const cur = (await request(app).get(`/api/actions/${id}`)).body.data;
  const settings = structuredClone(cur.settings);
  change(settings);
  const res = await request(app).put(`/api/actions/${id}`).send({ settings });
  expect(res.status).toBe(200);
};
const replies = () => sent.mock.calls.map((c: unknown[]) => c[2]);
const nodeIn = (actionId: string, nodeId: string, port: string) =>
  logicManager.getStates(actionGraphId(actionId))?.nodes[nodeId]?.portValues[
    `in:${port}`
  ];

beforeEach(async () => {
  ({ app } = await makeTestApp({ mesh: true }));
  projectId = (await request(app).post('/api/projects').send({ name: 'P' }))
    .body.data.id as string;
  const ins = (id: string, label: string, isDefault: number) =>
    getDb()
      .prepare(
        `INSERT INTO overlive_accounts (id, project_id, platform, label, is_default)
         VALUES (?, ?, 'twitch', ?, ?)`
      )
      .run(id, projectId, label, isDefault);
  ins(ACC, 'Main', 1);
  ins(ACC2, 'Bot', 0);
  sent = vi.spyOn(ol, 'sendChat').mockResolvedValue(undefined);
  status = vi.spyOn(ol, 'updateRedemptionStatus').mockResolvedValue(undefined);
  warn = vi.spyOn(console, 'warn');
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  logicManager.close();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('every trigger × step', () => {
  it('every assembled graph starts with no dropped edge', async () => {
    let n = 0;
    for (const trigger of Object.keys(TRIGGER_TYPES))
      for (const step of Object.keys(STEP_TYPES)) {
        const a = await create(
          ACTION_KIND,
          normalizeActionSettings({ trigger: { type: trigger }, steps: [{ type: step }] }),
          `a-${n++}`
        );
        expect(a.modified).toBe(false);
        expect(logicManager.getRunningDescriptors().map((r) => r.id)).toContain(a.graphId);
      }
    const dropped = warn.mock.calls.filter((c: unknown[]) => String(c[0]).includes('dropped edge'));
    expect(dropped).toEqual([]);
  });
});

describe('Chat command', () => {
  it('chat command: aliases, reply fields, counter, rank and args pattern', async () => {
    await create('chat_command', {
      command: '!hug',
      aliases: 'cuddle, Snuggle',
      cooldown: { seconds: 0 },
      reply: '${user} hugs ${args} (${count})',
      counter: { enabled: true, name: 'hugs' },
    });
    route(projectId, commandEvent('hug', ['Bob']));
    route(projectId, commandEvent('SNUGGLE', ['Carol']));
    route(projectId, commandEvent('other', ['x']));
    expect(sent).toHaveBeenCalledTimes(2);
    expect(sent.mock.calls[0]).toEqual([ACC, undefined, 'Alice hugs Bob (1)']);
    expect(replies()[1]).toBe('Alice hugs Carol (2)');
    // A named counter is shared (scope '') and persistent by default.
    expect(readVariable({ projectId, scope: '', name: 'hugs' })).toBe(2);
    expect(
      getDb()
        .prepare(
          'SELECT value FROM variables WHERE project_id = ? AND name = ?'
        )
        .get(projectId, 'hugs')
    ).toBeTruthy();

    // Rank and args pattern are value settings: no rebuild, applied live.
    const before = (await request(app).get('/api/actions/chat_command')).body
      .data;
    await edit('chat_command', (s) => {
      s.options.minRank = 'mod';
      s.trigger.argsPattern = '^@?(?<target>\\w+)$';
      s.steps[0].inputs.text = 'hug → ${groups.target}';
    });
    const after = (await request(app).get('/api/actions/chat_command')).body
      .data;
    expect(after.templateFingerprint).toBe(before.templateFingerprint);
    expect(after.modified).toBe(false);
    sent.mockClear();
    route(projectId, commandEvent('hug', ['@Dave']));
    expect(sent).not.toHaveBeenCalled(); // not a mod
    route(projectId, commandEvent('hug', ['@Dave'], { isMod: true }));
    route(
      projectId,
      commandEvent('hug', ['two', 'words'], { isBroadcaster: true })
    );
    expect(replies()).toEqual(['hug → Dave']); // args pattern rejected the 2nd
  });

  it('chat command: an unnamed counter is graph-local; a disabled one does not count', async () => {
    await create('chat_command', {
      command: 'lurk',
      cooldown: { seconds: 0 },
      reply: 'lurk #${count}',
      counter: { enabled: true },
    });
    route(projectId, commandEvent('lurk'));
    route(projectId, commandEvent('lurk'));
    expect(replies()).toEqual(['lurk #1', 'lurk #2']);
    const scope = actionGraphId('chat_command');
    expect(readVariable({ projectId, scope, name: 'count' })).toBe(2);
    expect(
      readVariable({ projectId, scope: '', name: 'count' })
    ).toBeUndefined();

    await edit('chat_command', (s) => (s.options.counter.enabled = false));
    route(projectId, commandEvent('lurk'));
    expect(replies()[2]).toBe('lurk #2');
  });

  it('chat command: a cooldown group is shared across two commands', async () => {
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    await create(
      'chat_command',
      { command: 'a', reply: 'A', cooldown: { seconds: 30, group: 'fun' } },
      'ca'
    );
    await create(
      'chat_command',
      { command: 'b', reply: 'B', cooldown: { seconds: 30, group: 'fun' } },
      'cb'
    );
    await create(
      'chat_command',
      { command: 'c', reply: 'C', cooldown: { seconds: 30 } },
      'cc'
    );
    route(projectId, commandEvent('a'));
    route(projectId, commandEvent('b')); // same group: blocked
    route(projectId, commandEvent('c')); // private cooldown: passes
    route(projectId, commandEvent('c')); // its own cooldown: blocked
    expect(replies()).toEqual(['A', 'C']);
    now += 31_000;
    route(projectId, commandEvent('b'));
    route(projectId, commandEvent('a')); // b just started the shared cooldown
    expect(replies()).toEqual(['A', 'C', 'B']);
  });

  it('routes by the account setting; empty = the project default account', async () => {
    await create(
      'chat_command',
      { command: 'hi', reply: 'hi', cooldown: { seconds: 0 }, account: ACC2 },
      'bot'
    );
    route(projectId, commandEvent('hi')); // from ACC: not this action's account
    expect(sent).not.toHaveBeenCalled();
    route(projectId, commandEvent('hi', [], {}, ACC2));
    expect(sent.mock.calls[0][0]).toBe(ACC2);
    // Value edit → live: switching to the default account.
    await edit('bot', (s) => {
      s.trigger.account = '';
      s.steps[0].account = '';
    });
    route(projectId, commandEvent('hi'));
    expect(sent.mock.calls[1][0]).toBe(ACC);
  });
});

describe('Chat pattern', () => {
  it('chat pattern: the whole message must match; named groups fill the reply', async () => {
    await create('chat_pattern', {
      pattern: '"(?<quote>.+)" - (?<character>[^.]+)\\. (?<year>\\d{4})',
      cooldown: { seconds: 0 },
      reply: '${user} quoted ${character} (${year}): ${quote}',
      counter: { enabled: true, name: 'quotes', persistent: false },
    });
    route(projectId, chatEvent('"I am inevitable" - Thanos. 2019'));
    route(projectId, chatEvent('so "I am inevitable" - Thanos. 2019 lol'));
    expect(replies()).toEqual(['Alice quoted Thanos (2019): I am inevitable']);
    expect(readVariable({ projectId, scope: '', name: 'quotes' })).toBe(1);
    // Not persistent: no SQLite row.
    expect(
      getDb().prepare('SELECT 1 FROM variables WHERE name = ?').get('quotes')
    ).toBeUndefined();
  });
});

describe('Chat keyword', () => {
  it('chat keyword: whole word, case-insensitive; response + trigger with payload; cooldown', async () => {
    let now = 5_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const send = vi.spyOn(triggerRouter, 'send');
    await create('chat_keyword', {
      keywords: 'LUL, :), good night',
      cooldown: { seconds: 10 },
      response: { type: 'play_clip', clipId: 'clip-1' },
      trigger: 'laugh',
    });
    route(projectId, chatEvent('that was LULZ'));
    expect(nodeIn('chat_keyword', 's0_sink', 'fire')).toBeUndefined();
    route(projectId, chatEvent('haha lul!'));
    expect(nodeIn('chat_keyword', 's0_sink', 'fire')).toBeDefined();
    expect(send).toHaveBeenCalledWith(
      projectId,
      'laugh',
      expect.objectContaining({ username: 'alice', text: 'haha lul!' })
    );
    route(projectId, chatEvent('good   night all')); // cooldown
    expect(send).toHaveBeenCalledTimes(1);
    now += 11_000;
    route(projectId, chatEvent('bye :)'));
    expect(send).toHaveBeenCalledTimes(2);
  });
});

describe('Named trigger', () => {
  it('named trigger: runs the response for its trigger name only, with cooldown', async () => {
    let now = 5_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    await create('named_trigger', {
      name: 'raid alert',
      cooldown: { seconds: 10 },
      response: { type: 'play_clip', clipId: 'clip-1' },
    });
    const fired = () =>
      logicManager.getStates(actionGraphId('named_trigger'))?.nodes['opt_cooldown']?.portValues['in:in'];
    triggerRouter.send(projectId, 'other', null);
    expect(nodeIn('named_trigger', 's0_sink', 'fire')).toBeUndefined();
    triggerRouter.send(projectId, 'raid alert', { user: 'bob' });
    expect(nodeIn('named_trigger', 's0_sink', 'fire')).toBeDefined();
    expect(nodeIn('named_trigger', 's0_sink', 'clipId')).toBe('clip-1');
    expect(fired()).toBeDefined();
  });
});

describe('Turn behavior on/off step', () => {
  it('a named trigger toggles a behavior, saved on its document', async () => {
    await request(app)
      .post(`/api/projects/${projectId}/scenes`)
      .send({ name: 'S', populate: false });
    const sceneId = (await request(app).get(`/api/projects/${projectId}/scenes`))
      .body.data.scenes[0].id as string;
    const nodeId = (
      await request(app)
        .post(`/api/scenes/${sceneId}/nodes`)
        .send({ name: 'Avatar', kind: 'group' })
    ).body.data.id as string;
    const behaviorId = (
      await request(app)
        .post(`/api/scene-nodes/${nodeId}/behaviors`)
        .send({ kind: 'breathing' })
    ).body.data.id as string;
    const enabled = async () =>
      Boolean(
        (
          (await request(app).get(`/api/scene-nodes/${nodeId}/behaviors`)).body
            .data as Json[]
        ).find((b) => b.id === behaviorId)?.enabled
      );
    await create(
      ACTION_KIND,
      {
        trigger: { type: 'named_trigger', name: 'flip' },
        steps: { '0': { type: 'set_behavior_enabled', behaviorId } },
      },
      'flip'
    );
    expect(await enabled()).toBe(true);
    triggerRouter.send(projectId, 'flip', null);
    expect(await enabled()).toBe(false);
    triggerRouter.send(projectId, 'flip', null);
    expect(await enabled()).toBe(true);
  });
});

describe('Keyword combo', () => {
  it('keyword combo: unique chatters reach the threshold; the end message has the final count', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await create('keyword_combo', {
      keywords: 'PogChamp',
      threshold: 3,
      window: 5,
      response: { type: 'control_media', target: 'v1', action: 'play' },
      endMessage: 'Combo over: ${count}×',
    });
    const hit = (user: string) => route(projectId, chatEvent('PogChamp', user));
    hit('a');
    hit('a'); // same chatter: not counted
    hit('b');
    expect(nodeIn('keyword_combo', 's0_sink', 'fire')).toBeUndefined();
    hit('c');
    expect(nodeIn('keyword_combo', 's0_sink', 'fire')).toBeDefined();
    hit('d');
    vi.advanceTimersByTime(5_100);
    expect(replies()).toEqual(['Combo over: 4×']);

    // A combo below the threshold ends without a message.
    hit('e');
    vi.advanceTimersByTime(5_100);
    expect(replies()).toHaveLength(1);
  });

  it('keyword combo: without unique chatters every message counts', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await create('keyword_combo', {
      keywords: 'hype',
      threshold: 2,
      window: 5,
      uniqueChatters: false,
      endMessage: '${count} hype',
    });
    route(projectId, chatEvent('hype', 'a'));
    route(projectId, chatEvent('HYPE', 'a'));
    vi.advanceTimersByTime(5_100);
    expect(replies()).toEqual(['2 hype']);
  });
  it('keyword combo, timeout mode: the response runs when a combo that reached the threshold ends', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await create('keyword_combo', {
      mode: 'timeout',
      keywords: 'PogChamp',
      threshold: 2,
      window: 5,
      response: { type: 'control_media', target: 'v1', action: 'play' },
      endMessage: '${count}×',
    });
    const hit = (user: string) => route(projectId, chatEvent('PogChamp', user));
    // Below the threshold: the combo ends without a response.
    hit('a');
    vi.advanceTimersByTime(5_100);
    expect(nodeIn('keyword_combo', 's0_sink', 'fire')).toBeUndefined();
    expect(replies()).toEqual([]);

    // Reaching the threshold does not respond yet; the end does.
    hit('a');
    hit('b');
    hit('c');
    vi.advanceTimersByTime(4_000);
    expect(nodeIn('keyword_combo', 's0_sink', 'fire')).toBeUndefined();
    hit('d'); // keeps the combo alive
    vi.advanceTimersByTime(4_000);
    expect(nodeIn('keyword_combo', 's0_sink', 'fire')).toBeUndefined();
    vi.advanceTimersByTime(1_100);
    expect(nodeIn('keyword_combo', 's0_sink', 'fire')).toBeDefined();
    expect(replies()).toEqual(['4×']);
  });

  it('keyword combo: switching the mode rebuilds the graph', async () => {
    await create('keyword_combo', { keywords: 'hype' });
    const before = (await request(app).get('/api/actions/keyword_combo')).body
      .data;
    await edit('keyword_combo', (s) => (s.trigger.mode = 'timeout'));
    const after = (await request(app).get('/api/actions/keyword_combo')).body
      .data;
    expect(after.settings.trigger.mode).toBe('timeout');
    expect(after.templateFingerprint).not.toBe(before.templateFingerprint);
    expect(after.modified).toBe(false);
  });
});

describe('Redemption', () => {
  it('redemption: reward match, response, reply, counter, trigger payload, mark complete', async () => {
    const send = vi.spyOn(triggerRouter, 'send');
    await create('redemption', {
      reward: 'Hydrate',
      response: { type: 'play_clip', clipId: 'c1' },
      reply: '${user} redeemed ${reward}: ${message} (#${count})',
      counter: { enabled: true, name: 'hydrate' },
      trigger: 'alert',
      markComplete: true,
    });
    route(projectId, redemptionEvent('Something else'));
    expect(sent).not.toHaveBeenCalled();
    route(projectId, redemptionEvent(' hydrate ', 'drink up'));
    expect(nodeIn('redemption', 's0_sink', 'fire')).toBeDefined();
    expect(replies()).toEqual(['Bob redeemed  hydrate : drink up (#1)']);
    expect(readVariable({ projectId, scope: '', name: 'hydrate' })).toBe(1);
    expect(send).toHaveBeenCalledWith(
      projectId,
      'alert',
      expect.objectContaining({
        username: 'bob',
        rewardId: 'rw-1',
        redemptionId: 'red-1',
        message: 'drink up',
      })
    );
    expect(status).toHaveBeenCalledWith(ACC, 'rw-1', 'red-1', 'FULFILLED');

    await edit('redemption', (s) => {
      s.trigger.markComplete = false;
      for (const st of Object.values<any>(s.steps)) {
        if (st.type === 'send_trigger') st.name = '';
        if (st.type === 'reply') st.inputs.text = '';
      }
    });
    route(projectId, redemptionEvent('Hydrate'));
    expect(status).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(sent).toHaveBeenCalledTimes(1); // empty reply: nothing sent
    expect(readVariable({ projectId, scope: '', name: 'hydrate' })).toBe(2);
  });
});

describe('Step inputs as templates', () => {
  it('send named trigger: payload rows rendered from the trigger fields; edits are value changes', async () => {
    const send = vi.spyOn(triggerRouter, 'send');
    await create(ACTION_KIND, {
      trigger: { type: 'chat_command', command: 'sr', account: ACC },
      steps: [{ type: 'send_trigger', name: 'song', forward: false, payload: [{ key: 'song', value: '${message}' }, { key: 'who', value: '${user} (${username})' }] }],
    }, 'sr');
    route(projectId, commandEvent('sr', ['never', 'gonna']));
    expect(send).toHaveBeenLastCalledWith(projectId, 'song', { song: 'never gonna', who: 'Alice (alice)' });

    const before = (await request(app).get('/api/actions/sr')).body.data;
    await edit('sr', (s) => {
      s.steps[0].payload = [{ key: 'n', value: '#${count}' }];
    });
    const after = (await request(app).get('/api/actions/sr')).body.data;
    expect(after.templateFingerprint).toBe(before.templateFingerprint);
    route(projectId, commandEvent('sr', ['x']));
    expect(send).toHaveBeenLastCalledWith(projectId, 'song', { n: '#' });
  });

  it('reply: a group path renders; a placeholder the trigger lacks renders empty', async () => {
    await create(ACTION_KIND, {
      trigger: { type: 'chat_command', command: 'hi', account: ACC, argsPattern: '^(?<who>\\w+)$' },
      steps: [{ type: 'reply', inputs: { text: 'hi ${groups.who}, from ${user}${reward}' } }],
    }, 'hi');
    route(projectId, commandEvent('hi', ['Bob']));
    expect(replies()).toEqual(['hi Bob, from Alice']);
  });
});

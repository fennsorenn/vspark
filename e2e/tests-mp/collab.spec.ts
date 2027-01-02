import {
  test,
  expect,
  request as pw,
  type APIRequestContext,
  type APIResponse,
} from '@playwright/test';
import { createSocket } from 'node:dgram';
import { SERVERS } from '../playwright.multiplayer.config';

/**
 * Two servers, A and B, paired through a local rendezvous; A shares a scene for
 * collaboration and B mounts it. Every assertion reads back through REST on the
 * OTHER server, so a pass means the change crossed the server↔server mesh link
 * (WebRTC) and was persisted there.
 *
 * Receiver→author (B edits, A must follow) is the direction documented as
 * intermittently failing in dev-notes/modules/multiplayer.md; this suite is
 * the repro harness for it.
 *
 * Mounting creates a mount document on B (a `scene` of B's project
 * pointing at A's scene); B caches A's content (its mesh replica,
 * persisted in mesh_cache) while at least one mount points at the share. B's
 * REST reads of the author's scene id go through that replica.
 */

type Name = 'a' | 'b';

async function data<T = Record<string, unknown>>(res: APIResponse): Promise<T> {
  const body = (await res.json()) as { ok: boolean; data: T; error?: unknown };
  if (!body.ok) throw new Error(`${res.url()} → ${JSON.stringify(body.error)}`);
  return body.data;
}

const api = (name: Name): Promise<APIRequestContext> =>
  pw.newContext({ baseURL: `http://localhost:${SERVERS[name].backend}` });

async function identity(c: APIRequestContext): Promise<string> {
  return (
    await data<{ peerId: string }>(await c.get('/api/connections/identity'))
  ).peerId;
}

async function nodeIn(
  c: APIRequestContext,
  sceneId: string,
  nodeId: string
): Promise<Record<string, unknown> | undefined> {
  const res = await c.get(`/api/scenes/${sceneId}/nodes`);
  if (!res.ok()) return undefined;
  const rows = (await res.json()) as { data?: Record<string, unknown>[] };
  return rows.data?.find((n) => n.id === nodeId);
}

/** The nodes of a scene as one server lists them; none when it can't. */
async function nodesIn(
  c: APIRequestContext,
  sceneId: string
): Promise<Record<string, unknown>[]> {
  const res = await c.get(`/api/scenes/${sceneId}/nodes`);
  if (!res.ok()) return [];
  const rows = (await res.json()) as { data?: Record<string, unknown>[] };
  return rows.data ?? [];
}

/** The scenes of a project as one server lists them. */
async function scenesOf(
  c: APIRequestContext,
  projectId: string
): Promise<{ id: string; name: string }[]> {
  const res = await c.get(`/api/projects/${projectId}/scenes`);
  if (!res.ok()) return [];
  const body = (await res.json()) as {
    data?: { scenes?: { id: string; name: string }[] };
  };
  return body.data?.scenes ?? [];
}

/** B mounts A's shared scene into one of its projects; the mount's id. */
async function mount(
  ownerPeerId: string,
  sceneId: string,
  projectId: string
): Promise<string> {
  const { mountId } = await data<{ mountId: string }>(
    await B.post('/api/connections/collab/mount', {
      data: { ownerPeerId, sceneId, projectId },
    })
  );
  expect(mountId).toBeTruthy();
  return mountId;
}

/** Pair A and B and bring their WebRTC link up. */
async function pairAndConnect(
  A: APIRequestContext,
  B: APIRequestContext
): Promise<{ idA: string; idB: string }> {
  // Both must be registered at the rendezvous first.
  for (const c of [A, B])
    await expect
      .poll(
        async () =>
          (
            await data<{ status: string }>(
              await c.get('/api/connections/status')
            )
          ).status,
        {
          timeout: 30_000,
        }
      )
      .toBe('ready');
  const idA = await identity(A);
  const idB = await identity(B);
  const { code } = await data<{ code: string }>(
    await A.post('/api/connections/pair/create')
  );
  await data(await B.post('/api/connections/pair/join', { data: { code } }));
  // A learns about B from the rendezvous once the pairing completes.
  await expect
    .poll(
      async () =>
        (
          await data<{ peerId: string }[]>(
            await A.get('/api/connections/peers')
          )
        ).some((p) => p.peerId === idB),
      { timeout: 30_000 }
    )
    .toBe(true);
  // B dials; A accepts the prompted inbound connection.
  await data(await B.post(`/api/connections/peers/${idA}/connect`));
  await expect
    .poll(
      async () => {
        await A.post(`/api/connections/peers/${idB}/accept`);
        const peers = await data<{ peerId: string; connected: boolean }[]>(
          await A.get('/api/connections/peers')
        );
        return peers.find((p) => p.peerId === idB)?.connected ?? false;
      },
      { timeout: 45_000, intervals: [1000] }
    )
    .toBe(true);
  return { idA, idB };
}

let A: APIRequestContext;
let B: APIRequestContext;
let idA = '';
let idB = '';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  A = await api('a');
  B = await api('b');
  ({ idA, idB } = await pairAndConnect(A, B));
});

test.afterAll(async () => {
  await A.dispose();
  await B.dispose();
});

/** A scene with one node on A, shared with B and mounted into a B project. */
async function sharedScene(nodeName: string): Promise<{
  projA: string;
  projB: string;
  sceneId: string;
  nodeId: string;
  mountId: string;
}> {
  const projA = await data<{ id: string }>(
    await A.post('/api/projects', { data: { name: 'Studio A' } })
  );
  const scene = await data<{ id: string }>(
    await A.post(`/api/projects/${projA.id}/scenes`, {
      data: { name: 'Shared stage' },
    })
  );
  const node = await data<{ id: string }>(
    await A.post(`/api/scenes/${scene.id}/nodes`, {
      data: { name: nodeName, kind: 'group' },
    })
  );
  await data(
    await A.post(`/api/connections/scenes/${scene.id}/share-collab`, {
      data: { granteePeerId: idB },
    })
  );
  const projB = await data<{ id: string }>(
    await B.post('/api/projects', { data: { name: 'Studio B' } })
  );
  const mountId = await mount(idA, scene.id, projB.id);
  await expect
    .poll(async () => (await nodeIn(B, scene.id, node.id))?.name, {
      timeout: 30_000,
    })
    .toBe(nodeName);
  return {
    projA: projA.id,
    projB: projB.id,
    sceneId: scene.id,
    nodeId: node.id,
    mountId,
  };
}

test('a collab scene syncs both ways across two servers', async () => {
  const { sceneId, nodeId } = await sharedScene('Prop');
  const scene = { id: sceneId };
  const node = { id: nodeId };

  // Author → receiver.
  await data(
    await A.put(`/api/scene-nodes/${node.id}`, {
      data: { name: 'Renamed on A' },
    })
  );
  await expect
    .poll(async () => (await nodeIn(B, scene.id, node.id))?.name, {
      timeout: 20_000,
    })
    .toBe('Renamed on A');

  // Receiver → author (the direction multiplayer.md reports as flaky).
  await data(
    await B.put(`/api/scene-nodes/${node.id}`, {
      data: { name: 'Renamed on B' },
    })
  );
  await expect
    .poll(async () => (await nodeIn(A, scene.id, node.id))?.name, {
      timeout: 20_000,
    })
    .toBe('Renamed on B');

  // A node created on B appears on A; deleting it on A removes it on B.
  const made = await data<{ id: string }>(
    await B.post(`/api/scenes/${scene.id}/nodes`, {
      data: { name: 'Made on B', kind: 'group' },
    })
  );
  await expect
    .poll(async () => (await nodeIn(A, scene.id, made.id))?.name, {
      timeout: 20_000,
    })
    .toBe('Made on B');
  await A.delete(`/api/scene-nodes/${made.id}`);
  await expect
    .poll(async () => await nodeIn(B, scene.id, made.id), { timeout: 20_000 })
    .toBeUndefined();
});

test("a rename in B's editor shows up in A's editor", async ({ browser }) => {
  const { projA, projB, nodeId } = await sharedScene('Lamp');
  const ctxA = await browser.newContext({
    baseURL: `http://localhost:${SERVERS.a.frontend}`,
  });
  const ctxB = await browser.newContext({
    baseURL: `http://localhost:${SERVERS.b.frontend}`,
  });
  const tabA = await ctxA.newPage();
  const tabB = await ctxB.newPage();
  await tabA.goto(`/editor/${projA}`);
  await tabB.goto(`/editor/${projB}`);
  await expect(tabA.getByText('Lamp', { exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await expect(tabB.getByText('Lamp', { exact: true })).toBeVisible({
    timeout: 30_000,
  });

  await tabB.getByText('Lamp', { exact: true }).click();
  const name = tabB.locator('.vs-node-name');
  await expect(name).toHaveValue('Lamp');
  await name.fill('Lantern');
  await name.blur();

  // Tab B → server B → server A → tab A.
  await expect(tabA.getByText('Lantern', { exact: true })).toBeVisible({
    timeout: 20_000,
  });
  expect(nodeId).toBeTruthy();
  await ctxA.close();
  await ctxB.close();
});

test('an open tab reads a scene its project mounts, and leaves it with the project', async ({
  browser,
}) => {
  const { sceneId, nodeId } = await sharedScene('Banner');
  // Two more projects of B: one the tab has open when it mounts the scene, one
  // that doesn't mount it.
  const stamp = Date.now();
  const mounts = `Mounts ${stamp}`;
  const plain = `Plain ${stamp}`;
  const [open, other] = [
    await data<{ id: string }>(
      await B.post('/api/projects', { data: { name: mounts } })
    ),
    await data<{ id: string }>(
      await B.post('/api/projects', { data: { name: plain } })
    ),
  ];
  const own = await data<{ id: string }>(
    await B.post(`/api/projects/${other.id}/scenes`, {
      data: { name: 'Own stage', populate: false },
    })
  );
  await data(
    await B.post(`/api/scenes/${own.id}/nodes`, {
      data: { name: 'OwnProp', kind: 'group' },
    })
  );

  const ctx = await browser.newContext({
    baseURL: `http://localhost:${SERVERS.b.frontend}`,
  });
  const tab = await ctx.newPage();
  const row = (name: string) => tab.locator('.vs-node-row', { hasText: name });
  const openProject = async (name: string) => {
    await tab.getByRole('button', { name: '← vspark' }).click();
    await tab
      .locator('.vs-project-card', { hasText: name })
      .locator('.vs-project-open')
      .click();
  };
  await tab.goto(`/editor/${open.id}`);
  await expect(tab.getByRole('button', { name: '← vspark' })).toBeVisible({
    timeout: 30_000,
  });
  await expect(row('Banner')).toHaveCount(0);
  await mount(idA, sceneId, open.id);
  await expect(row('Banner')).toBeVisible({ timeout: 20_000 });

  await openProject(plain);
  await expect(row('OwnProp')).toBeVisible({ timeout: 20_000 });
  await expect(row('Banner')).toHaveCount(0);

  await openProject(mounts);
  await expect(row('Banner')).toBeVisible({ timeout: 20_000 });
  await data(
    await A.put(`/api/scene-nodes/${nodeId}`, { data: { name: 'Pennant' } })
  );
  await expect(row('Pennant')).toBeVisible({ timeout: 20_000 });
  await ctx.close();
});

test("a drag in A's editor previews live in B's editor before it commits", async ({
  browser,
}) => {
  const { projA, projB, sceneId, nodeId } = await sharedScene('Crate');
  const ctxA = await browser.newContext({
    baseURL: `http://localhost:${SERVERS.a.frontend}`,
  });
  const ctxB = await browser.newContext({
    baseURL: `http://localhost:${SERVERS.b.frontend}`,
  });
  const tabA = await ctxA.newPage();
  const tabB = await ctxB.newPage();
  for (const [tab, proj] of [
    [tabA, projA],
    [tabB, projB],
  ] as const) {
    await tab.goto(`/editor/${proj}`);
    await tab.getByText('Crate', { exact: true }).click({ timeout: 30_000 });
    await expect(tab.locator('.vs-node-name')).toHaveValue('Crate');
  }
  const x = (tab: typeof tabA) =>
    tab.locator('.vs-transform-position input').nth(0);

  // In flight: `fill` previews (onChange) without committing (no blur).
  await x(tabA).fill('4.25');
  await expect
    .poll(async () => Number(await x(tabB).inputValue()), { timeout: 20_000 })
    .toBeCloseTo(4.25, 2);
  // Nothing persisted on either server yet.
  for (const c of [A, B]) {
    const row = await nodeIn(c, sceneId, nodeId);
    expect(row).toBeDefined();
    const comps =
      typeof row!.components === 'string'
        ? (JSON.parse(row!.components) as { transform?: { x?: number } })
        : (row!.components as { transform?: { x?: number } } | undefined);
    expect(comps?.transform?.x ?? 0).toBe(0);
  }

  await ctxA.close();
  await ctxB.close();
});

test("B's tab gets A's tab's traffic over a direct link", async ({
  browser,
}) => {
  const { projA, projB } = await sharedScene('Beacon');
  const ctxA = await browser.newContext({
    baseURL: `http://localhost:${SERVERS.a.frontend}`,
  });
  const ctxB = await browser.newContext({
    baseURL: `http://localhost:${SERVERS.b.frontend}`,
  });
  const tabA = await ctxA.newPage();
  const tabB = await ctxB.newPage();
  await tabA.goto(`/editor/${projA}`);
  await tabB.goto(`/editor/${projB}`);
  for (const tab of [tabA, tabB])
    await expect(tab.getByText('Beacon', { exact: true })).toBeVisible({
      timeout: 30_000,
    });

  // Server B reports, per tab of its own, whom that tab gets data from
  // first-hand. A's tab is among them once the WebRTC link is up and serving.
  await expect
    .poll(
      async () => {
        const { direct } = (await (await B.get('/api/mesh/status')).json()) as {
          direct: Record<string, string[]>;
        };
        return Object.values(direct)
          .flat()
          .some((p) => p.startsWith(`${idA}#`));
      },
      { timeout: 30_000 }
    )
    .toBe(true);

  await ctxA.close();
  await ctxB.close();
});

test("live face frames on A's avatar reach B's tab, and end with the avatar", async ({
  browser,
}) => {
  const { projB, sceneId } = await sharedScene('Chair');
  const avatar = await data<{ id: string }>(
    await A.post(`/api/scenes/${sceneId}/nodes`, {
      data: { name: 'Singer', kind: 'avatar' },
    })
  );
  const port = 49_993;
  await data(
    await A.post(`/api/scene-nodes/${avatar.id}/behaviors`, {
      data: {
        kind: 'ifacialmocap_receiver',
        config: { port, deviceHost: '', mirror: false },
      },
    })
  );

  const ctxB = await browser.newContext({
    baseURL: `http://localhost:${SERVERS.b.frontend}`,
  });
  const tabB = await ctxB.newPage();
  /** Open-mouth values B's tab was sent for the avatar, over its own server's
   *  /ws (A's graph turns the phone's `jawOpen` into the avatar's own shape). */
  const jaws: number[] = [];
  tabB.on('websocket', (ws) =>
    ws.on('framereceived', ({ payload }) => {
      if (typeof payload !== 'string' || !payload.includes('vmc_blendshapes'))
        return;
      if (!payload.includes(avatar.id)) return;
      const jaw = /"Fcl_MTH_A":([\d.]+)/.exec(payload);
      if (jaw) jaws.push(Number(jaw[1]));
    })
  );
  await tabB.goto(`/editor/${projB}`);
  await expect(tabB.getByText('Singer', { exact: true })).toBeVisible({
    timeout: 30_000,
  });

  // A phone running iFacialMocap sends a text packet per frame, over UDP.
  const phone = createSocket('udp4');
  const sending = setInterval(
    () => phone.send('jawOpen&40|=head#1,2,3,0,0,0|', port, '127.0.0.1'),
    33
  );
  try {
    await expect
      .poll(() => jaws.some((j) => j > 0), { timeout: 20_000 })
      .toBe(true);

    // Deleting the avatar on A ends it on B while the phone keeps sending.
    await A.delete(`/api/scene-nodes/${avatar.id}`);
    await expect
      .poll(async () => await nodeIn(B, sceneId, avatar.id), {
        timeout: 20_000,
      })
      .toBeUndefined();
    await tabB.waitForTimeout(500);
    const seen = jaws.length;
    await tabB.waitForTimeout(1500);
    expect(jaws.length).toBe(seen);
  } finally {
    clearInterval(sending);
    phone.close();
  }
  await ctxB.close();
});

test("a tracker B adds to A's avatar runs on B only, and A's tab sees it", async ({
  browser,
}) => {
  const { projA, sceneId } = await sharedScene('Lamp');
  const avatar = await data<{ id: string }>(
    await A.post(`/api/scenes/${sceneId}/nodes`, {
      data: { name: 'Dancer', kind: 'avatar' },
    })
  );
  await expect
    .poll(async () => (await nodeIn(B, sceneId, avatar.id))?.name, {
      timeout: 20_000,
    })
    .toBe('Dancer');
  const port = 49_994;
  const behavior = await data<{ id: string; enabled: boolean }>(
    await B.post(`/api/scene-nodes/${avatar.id}/behaviors`, {
      data: {
        kind: 'ifacialmocap_receiver',
        config: { port, deviceHost: '', mirror: false },
      },
    })
  );
  expect(behavior.enabled).toBe(true);
  /** `enabled` of the behavior's document: A's own switch. */
  const onAtA = async () =>
    (
      await data<{ id: string; enabled: number }[]>(
        await A.get(`/api/scene-nodes/${avatar.id}/behaviors`)
      )
    ).find((b) => b.id === behavior.id)?.enabled;
  await expect.poll(onAtA, { timeout: 20_000 }).toBe(0);
  const runsAt = async (c: APIRequestContext) =>
    (
      await c.get(
        `/api/signal/graphs/ifacialmocap-pipeline:${behavior.id}/node-states`
      )
    ).ok();
  await expect.poll(() => runsAt(B), { timeout: 20_000 }).toBe(true);
  expect(await runsAt(A)).toBe(false);

  const ctxA = await browser.newContext({
    baseURL: `http://localhost:${SERVERS.a.frontend}`,
  });
  const tabA = await ctxA.newPage();
  const jaws: number[] = [];
  tabA.on('websocket', (ws) =>
    ws.on('framereceived', ({ payload }) => {
      if (typeof payload !== 'string' || !payload.includes('vmc_blendshapes'))
        return;
      if (!payload.includes(avatar.id)) return;
      const jaw = /"Fcl_MTH_A":([\d.]+)/.exec(payload);
      if (jaw) jaws.push(Number(jaw[1]));
    })
  );
  await tabA.goto(`/editor/${projA}`);
  await expect(tabA.getByText('Dancer', { exact: true })).toBeVisible({
    timeout: 30_000,
  });
  const phone = createSocket('udp4');
  const sending = setInterval(
    () => phone.send('jawOpen&40|=head#1,2,3,0,0,0|', port, '127.0.0.1'),
    33
  );
  try {
    await expect
      .poll(() => jaws.some((j) => j > 0), { timeout: 20_000 })
      .toBe(true);

    // Switched off on B it stops, and A's switch is as it was.
    await data(
      await B.put(`/api/behaviors/${behavior.id}`, { data: { enabled: false } })
    );
    await expect.poll(() => runsAt(B), { timeout: 20_000 }).toBe(false);
    await tabA.waitForTimeout(500);
    const seen = jaws.length;
    await tabA.waitForTimeout(1000);
    expect(jaws.length).toBe(seen);
    expect(await onAtA()).toBe(0);
  } finally {
    clearInterval(sending);
    phone.close();
  }
  await ctxA.close();
});

test("removing the mount leaves the author's scene", async () => {
  const { projB, sceneId, nodeId, mountId } = await sharedScene('Stool');

  // The mount is B's own document: deleting it is B's decision alone.
  await data(await B.delete(`/api/scene-nodes/${mountId}`));
  await expect
    .poll(async () => (await scenesOf(B, projB)).map((s) => s.id), {
      timeout: 20_000,
    })
    .not.toContain(mountId);
  // With no mount left B's cache goes …
  await expect
    .poll(async () => (await nodesIn(B, sceneId)).length, { timeout: 20_000 })
    .toBe(0);
  // … and A's scene is untouched.
  expect((await nodeIn(A, sceneId, nodeId))?.name).toBe('Stool');

  // Mounting again brings the content back.
  const again = await mount(idA, sceneId, projB);
  expect(again).not.toBe(mountId);
  await expect
    .poll(async () => (await nodeIn(B, sceneId, nodeId))?.name, {
      timeout: 30_000,
    })
    .toBe('Stool');
});

test('undo brings a removed mount back', async ({ browser }) => {
  const { projB, sceneId, nodeId, mountId } = await sharedScene('Lamp');
  // The mount's name comes from the share's offer once it has arrived.
  let mountName = '';
  await expect
    .poll(
      async () => {
        mountName =
          (await scenesOf(B, projB)).find((s) => s.id === mountId)?.name ?? '';
        return mountName;
      },
      { timeout: 20_000 }
    )
    .not.toBe('');

  const ctxB = await browser.newContext({
    baseURL: `http://localhost:${SERVERS.b.frontend}`,
  });
  const tabB = await ctxB.newPage();
  await tabB.goto(`/editor/${projB}`);
  const lamp = tabB.getByText('Lamp', { exact: true });
  await expect(lamp).toBeVisible({ timeout: 30_000 });

  // Delete the mounted scene in the scene graph and confirm.
  const row = tabB.locator('.vs-scene-row').filter({ hasText: mountName });
  // Delete scene sits in the scene row's ⋯ menu ("Remove" for a mount).
  await row.locator('.vs-scene-more').click();
  await tabB.locator('.vs-scene-delete').click();
  await tabB.locator('.vs-dialog-confirm').click();
  await expect(lamp).toHaveCount(0, { timeout: 20_000 });
  await expect
    .poll(async () => (await scenesOf(B, projB)).map((s) => s.id), {
      timeout: 20_000,
    })
    .not.toContain(mountId);

  // One undo recreates the mount; it subscribes again and the content returns.
  await tabB.keyboard.press('ControlOrMeta+z');
  await expect(lamp).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(async () => (await scenesOf(B, projB)).map((s) => s.id), {
      timeout: 20_000,
    })
    .toContain(mountId);
  await expect
    .poll(async () => (await nodeIn(B, sceneId, nodeId))?.name, {
      timeout: 30_000,
    })
    .toBe('Lamp');

  await ctxB.close();
});

test('unsharing drops the content, sharing again brings it back', async () => {
  const { sceneId, nodeId } = await sharedScene('Easel');
  const sharedByA = async () =>
    (
      await data<{ sceneId: string }[]>(
        await A.get('/api/connections/collab-scenes')
      )
    ).map((l) => l.sceneId);
  expect(await sharedByA()).toContain(sceneId);

  await data(await A.post(`/api/connections/objects/${sceneId}/unshare-all`));
  // Phase 4 (user): unsharing drops the receiver's cached copy.
  await expect
    .poll(async () => await nodeIn(B, sceneId, nodeId), { timeout: 20_000 })
    .toBeUndefined();
  // The author keeps everything.
  expect((await nodeIn(A, sceneId, nodeId))?.name).toBe('Easel');
  expect(await sharedByA()).not.toContain(sceneId);

  // The mount stayed, so a new share fills it again.
  await data(
    await A.post(`/api/connections/scenes/${sceneId}/share-collab`, {
      data: { granteePeerId: idB },
    })
  );
  await expect
    .poll(async () => (await nodeIn(B, sceneId, nodeId))?.name, {
      timeout: 20_000,
    })
    .toBe('Easel');
  expect(await sharedByA()).toContain(sceneId);
});

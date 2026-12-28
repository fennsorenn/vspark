import {
  test,
  expect,
  request as pw,
  type APIRequestContext,
  type APIResponse,
  type Page,
} from '@playwright/test';
import { SERVERS } from '../playwright.multiplayer.config';

/**
 * The Multiplayer window, driven through its controls on two servers (UX
 * bundle B4): A creates a pairing code, B joins it, B connects and A accepts,
 * A shares its open scene with Share…, then B disconnects and unpairs. Each
 * step is read back over REST on the server it changed.
 *
 * Handles: vs-connections-section-pairing / -contacts / -shared-by-you /
 * -advanced, vs-connections-pair-create / -copy / -input / -join,
 * vs-connections-request-accept, vs-contact-connect / -disconnect / -unpair
 * / -unpair-confirm, vs-connections-share, vs-share-with-peer.
 */

type Name = 'a' | 'b';

async function data<T = Record<string, unknown>>(res: APIResponse): Promise<T> {
  const body = (await res.json()) as { ok: boolean; data: T; error?: unknown };
  if (!body.ok) throw new Error(`${res.url()} → ${JSON.stringify(body.error)}`);
  return body.data;
}

const api = (name: Name): Promise<APIRequestContext> =>
  pw.newContext({ baseURL: `http://localhost:${SERVERS[name].backend}` });

type Peer = { peerId: string; connected: boolean };
const peersOf = async (c: APIRequestContext) =>
  data<Peer[]>(await c.get('/api/connections/peers'));

let A: APIRequestContext;
let B: APIRequestContext;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  A = await api('a');
  B = await api('b');
  for (const c of [A, B])
    await expect
      .poll(
        async () =>
          (
            await data<{ status: string }>(
              await c.get('/api/connections/status')
            )
          ).status,
        { timeout: 30_000 }
      )
      .toBe('ready');
  // Start with no contacts on either side (another spec may have paired
  // them): unpairing is mutual.
  for (const c of [A, B])
    for (const p of await peersOf(c))
      await c.delete(`/api/connections/peers/${p.peerId}`);
});

test.afterAll(async () => {
  await A.dispose();
  await B.dispose();
});

async function project(c: APIRequestContext, name: string) {
  const proj = await data<{ id: string }>(
    await c.post('/api/projects', { data: { name } })
  );
  await data(
    await c.post(`/api/projects/${proj.id}/scenes`, {
      data: { name: `${name} stage` },
    })
  );
  return proj.id;
}

async function openWindow(page: Page) {
  await page.locator('.vs-topbar-connections').click({ timeout: 30_000 });
  const win = page.locator('.vs-connections-window');
  await expect(win).toBeVisible();
  await expect(win.locator('.vs-connections-status')).toContainText(
    'Ready to connect',
    { timeout: 30_000 }
  );
  return win;
}

test('pair, connect, share, disconnect and unpair from the window', async ({
  browser,
}) => {
  const idA = (
    await data<{ peerId: string }>(await A.get('/api/connections/identity'))
  ).peerId;
  const projA = await project(A, 'Window A');
  const projB = await project(B, 'Window B');
  const ctxA = await browser.newContext({
    baseURL: `http://localhost:${SERVERS.a.frontend}`,
  });
  const ctxB = await browser.newContext({
    baseURL: `http://localhost:${SERVERS.b.frontend}`,
  });
  await ctxA.grantPermissions(['clipboard-read', 'clipboard-write']);
  const tabA = await ctxA.newPage();
  const tabB = await ctxB.newPage();
  await tabA.goto(`/editor/${projA}`);
  await tabB.goto(`/editor/${projB}`);
  const winA = await openWindow(tabA);
  const winB = await openWindow(tabB);

  // Advanced is folded; it holds the mesh and rendezvous details.
  const adv = winA.locator('.vs-connections-section-advanced');
  await expect(adv).toHaveAttribute('aria-expanded', 'false');
  await adv.click();
  await expect(winA.getByText(/^Rendezvous: /)).toBeVisible();

  // No contacts yet: "Pair with someone" is open on its own.
  await expect(winA.locator('.vs-connections-section-pairing')).toHaveAttribute(
    'aria-expanded',
    'true'
  );
  await winA.locator('.vs-connections-pair-create').click();
  const code = (
    await winA.locator('.vs-connections-pair-code').textContent({
      timeout: 15_000,
    })
  )?.trim();
  expect(code).toBeTruthy();
  await winA.locator('.vs-connections-pair-copy').click();

  await winB.locator('.vs-connections-pair-input').fill(code!);
  await winB.locator('.vs-connections-pair-join').click();
  await expect(winB.getByText(/^✓ Paired with /)).toBeVisible({
    timeout: 15_000,
  });
  await expect
    .poll(async () => (await peersOf(B)).some((p) => p.peerId === idA), {
      timeout: 15_000,
    })
    .toBe(true);

  // B connects to A; A accepts the request.
  const contactsB = winB.locator('.vs-connections-section-contacts');
  await expect(contactsB).toHaveAttribute('aria-expanded', 'true');
  await winB.locator('.vs-contact-connect').first().click();
  await winA
    .locator('.vs-connections-request-accept')
    .first()
    .click({ timeout: 30_000 });
  await expect
    .poll(
      async () => (await peersOf(B)).find((p) => p.peerId === idA)?.connected,
      { timeout: 45_000, intervals: [1000] }
    )
    .toBe(true);
  await expect(winB.locator('.vs-contact-disconnect')).toBeVisible({
    timeout: 15_000,
  });

  // A shares its open scene (nothing selected) with B through Share….
  const share = winA.locator('.vs-connections-share');
  await expect(share).toBeEnabled({ timeout: 15_000 });
  await share.click();
  await tabA
    .locator('.vs-connections-share-menu .vs-share-with-peer')
    .first()
    .click();
  await expect
    .poll(
      async () =>
        (
          await data<{ shareKind: string }[]>(
            await A.get('/api/connections/shares')
          )
        ).some((s) => s.shareKind === 'scene'),
      { timeout: 15_000 }
    )
    .toBe(true);
  // A second click on Share… closes its menu.
  await share.click();
  await expect(tabA.locator('.vs-connections-share-menu')).toBeHidden();
  // The count is every share on server A (earlier specs in this run leave
  // theirs), so compare it with A's own list.
  const sharesOnA = (
    await data<unknown[]>(await A.get('/api/connections/shares'))
  ).length;
  await expect(
    winA.locator('.vs-connections-section-shared-by-you')
  ).toContainText(`(${sharesOnA})`, { timeout: 15_000 });

  // B disconnects, then unpairs (✕, then "Unpair?").
  await winB.locator('.vs-contact-disconnect').click();
  await expect
    .poll(
      async () => (await peersOf(B)).find((p) => p.peerId === idA)?.connected,
      { timeout: 30_000 }
    )
    .toBe(false);
  await winB.locator('.vs-contact-unpair').first().click();
  await winB.locator('.vs-contact-unpair-confirm').click();
  await expect
    .poll(async () => (await peersOf(B)).some((p) => p.peerId === idA), {
      timeout: 15_000,
    })
    .toBe(false);

  await ctxA.close();
  await ctxB.close();
});

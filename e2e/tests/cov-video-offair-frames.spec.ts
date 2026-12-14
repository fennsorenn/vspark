import { test, expect } from '../fixtures/controlCoverage';
import type { APIRequestContext, Page } from '@playwright/test';

/**
 * Off-air slowdown, measured on a real viewer page: frames are counted with a
 * hook on WebGL `clear()`, which the renderer calls once per frame. The page
 * poses as an OBS browser source and reports itself hidden or shown; the
 * project's Video settings are set in the editor's Video tab.
 *
 * Full speed → hidden at 2 fps → shown again (full at once) → 0 fps (no
 * frames) → shown again.
 */

/** Install the frame counter before any page script runs: a display refresh
 *  (requestAnimationFrame callback) that cleared a WebGL buffer counts as one
 *  rendered frame, however many passes it drew. */
const countFrames = () => {
  const w = window as unknown as {
    __frames: number;
    __clears: number;
    obsstudio: object;
  };
  w.__frames = 0;
  w.__clears = 0;
  w.obsstudio = {};
  for (const C of [WebGLRenderingContext, WebGL2RenderingContext]) {
    const clear = C.prototype.clear;
    C.prototype.clear = function (this: WebGLRenderingContext, mask: number) {
      w.__clears++;
      return clear.call(this, mask);
    };
  }
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) =>
    raf((t) => {
      const before = w.__clears;
      cb(t);
      if (w.__clears > before) w.__frames++;
    });
};

/** Frames drawn per second over `ms`. */
async function fps(page: Page, ms = 2000): Promise<number> {
  const a = await page.evaluate(
    () => (window as never as { __frames: number }).__frames
  );
  await page.waitForTimeout(ms);
  const b = await page.evaluate(
    () => (window as never as { __frames: number }).__frames
  );
  return ((b - a) * 1000) / ms;
}

const setShown = (page: Page, active: boolean) =>
  page.evaluate(
    (a) =>
      window.dispatchEvent(
        new CustomEvent('obsSourceActiveChanged', { detail: { active: a } })
      ),
    active
  );

async function seed(request: APIRequestContext) {
  const projectId = (
    await (
      await request.post('/api/projects', {
        data: { name: `E2E Frames ${Date.now()}` },
      })
    ).json()
  ).data.id as string;
  // A populated scene brings a camera and a compose scene with its view.
  await request.post(`/api/projects/${projectId}/scenes`, {
    data: { name: 'Scene', populate: true },
  });
  const compose = (
    await (
      await request.get(`/api/projects/${projectId}/compose-scenes`)
    ).json()
  ).data as { id: string }[];
  return { projectId, composeId: compose[0].id };
}

test('an off-air page draws at the set rate and recovers at once', async ({
  page,
  browser,
  request,
}) => {
  test.setTimeout(90_000);
  const { projectId, composeId } = await seed(request);

  // Settings → Video: on, 2 fps.
  await page.goto(`/editor/${projectId}`);
  await page.locator('.vs-topbar-settings').click();
  await page.locator('.vs-settings-tab-video').click();
  await page.locator('.vs-video-off-air').click();
  await expect(page.locator('.vs-video-off-air')).toBeChecked();
  const rate = page.locator('.vs-video-off-air-fps input');
  const status = page.locator('.vs-video-off-air-status');

  const ctx = await browser.newContext();
  const viewer = await ctx.newPage();
  await viewer.addInitScript(countFrames);
  await viewer.goto(`/viewer/${projectId}/compose/${composeId}`);
  await expect(status).toContainText('0 of 1');

  // Full speed: headless Chromium refreshes at ~60 Hz.
  await expect.poll(() => fps(viewer, 1000)).toBeGreaterThan(20);

  await setShown(viewer, false);
  await expect(status).toContainText('1 of 1');
  const slow = await fps(viewer, 3000);
  expect(slow).toBeGreaterThan(1);
  expect(slow).toBeLessThanOrEqual(3);

  await setShown(viewer, true);
  await expect(status).toContainText('0 of 1');
  expect(await fps(viewer, 1000)).toBeGreaterThan(20);

  await rate.fill('0');
  await rate.press('Enter');
  await setShown(viewer, false);
  await expect(status).toContainText('1 of 1');
  await viewer.waitForTimeout(300);
  expect(await fps(viewer, 2000)).toBe(0);

  await setShown(viewer, true);
  await expect(status).toContainText('0 of 1');
  expect(await fps(viewer, 1000)).toBeGreaterThan(20);
  await ctx.close();
});

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { seedProjectScene } from '../fixtures/seed';

/**
 * Shared media playback: two viewers of one compose scene show the same
 * moment of an autoplay video, even when the second opens seconds later
 * (before, each viewer started the video on its own load).
 */
const VIDEO = fileURLToPath(
  new URL('../fixtures/media/testsrc-6s.webm', import.meta.url)
);

test('two viewers opened apart play the same frame of a looping video', async ({
  browser,
  request,
  baseURL,
}) => {
  const { projectId } = await seedProjectScene(request);
  const asset = (
    await (
      await request.post(`/api/projects/${projectId}/assets`, {
        data: {
          name: 'testsrc.webm',
          mimeType: 'video/webm',
          data: readFileSync(VIDEO).toString('base64'),
        },
      })
    ).json()
  ).data;
  const sceneId = (
    await (
      await request.post(`/api/projects/${projectId}/compose-scenes`, {
        data: { name: 'Sync' },
      })
    ).json()
  ).data.id as string;
  await request.post(`/api/compose-scenes/${sceneId}/layers`, {
    data: {
      name: 'Clip',
      kind: 'video',
      assetId: asset.id,
      x: 0,
      y: 0,
      width: 320,
      height: 180,
      config: { autoplay: true, loop: true, muted: true },
    },
  });

  const url = `/viewer/${projectId}/compose/${sceneId}`;
  const open = async () => {
    const ctx = await browser.newContext({ baseURL });
    const page = await ctx.newPage();
    await page.goto(url);
    await expect
      .poll(() => page.evaluate(() => document.querySelector('video')?.currentTime ?? 0), {
        timeout: 15_000,
      })
      .toBeGreaterThan(0);
    return { ctx, page };
  };

  const first = await open();
  await first.page.waitForTimeout(2000);
  const second = await open();
  // Let the late one settle (it seeks on load, then fine-tunes its rate).
  await second.page.waitForTimeout(1500);

  const read = (p: typeof first.page) =>
    p.evaluate(() => {
      const v = document.querySelector('video')!;
      return { t: v.currentTime, d: v.duration, at: Date.now() };
    });
  for (let i = 0; i < 3; i++) {
    const [a, b] = await Promise.all([read(first.page), read(second.page)]);
    // Compare at the same wall moment, the short way round the loop.
    let diff = a.t + (b.at - a.at) / 1000 - b.t;
    diff = ((((diff + a.d / 2) % a.d) + a.d) % a.d) - a.d / 2;
    expect(Math.abs(diff)).toBeLessThan(0.25);
    await first.page.waitForTimeout(500);
  }
  await first.ctx.close();
  await second.ctx.close();
});

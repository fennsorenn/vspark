import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';

/**
 * Project audio output (Settings → Audio): of several open viewers only one
 * plays the project's sound, chosen by the project's audio mode.
 *
 * Exercises AudioPanel.tsx: vs-settings-tab-audio, vs-audio-mode-auto,
 * vs-audio-mode-manual, vs-audio-mode-web, vs-audio-scene,
 * vs-audio-copy-url, vs-audio-device. (Not `app`: it would open real output
 * windows on the machine running the tests.)
 */
const VIDEO = fileURLToPath(
  new URL('../fixtures/media/testsrc-6s.webm', import.meta.url)
);

async function seedScenes(request: APIRequestContext) {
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
  const scenes: string[] = [];
  for (const name of ['Main', 'Break']) {
    const id = (
      await (
        await request.post(`/api/projects/${projectId}/compose-scenes`, {
          data: { name },
        })
      ).json()
    ).data.id as string;
    await request.post(`/api/compose-scenes/${id}/layers`, {
      data: {
        name: 'Clip',
        kind: 'video',
        assetId: asset.id,
        x: 0,
        y: 0,
        width: 320,
        height: 180,
        config: { autoplay: true, loop: true, muted: false },
      },
    });
    scenes.push(id);
  }
  return { projectId, scenes };
}

/** Whether the page's video plays its sound (null: no video yet). */
const audible = (p: Page) =>
  p.evaluate(() => {
    const v = document.querySelector('video');
    return v ? !v.muted : null;
  });

async function openAudioTab(page: Page, projectId: string) {
  await page.goto(`/editor/${projectId}`);
  await page.locator('.vs-topbar-settings').click();
  await page.locator('.vs-settings-tab-audio').click();
  await expect(page.locator('.vs-audio-panel')).toBeVisible();
}

test('only one viewer plays; manual and web mode move the sound', async ({
  page,
  browser,
  request,
  baseURL,
}) => {
  const { projectId, scenes } = await seedScenes(request);
  const viewer = async (url: string) => {
    const ctx = await browser.newContext({ baseURL });
    const p = await ctx.newPage();
    await p.goto(url);
    return { ctx, p };
  };
  const main = await viewer(`/viewer/${projectId}/compose/${scenes[0]}`);
  const brk = await viewer(`/viewer/${projectId}/compose/${scenes[1]}`);
  await expect.poll(() => audible(main.p), { timeout: 15_000 }).not.toBeNull();
  await expect.poll(() => audible(brk.p), { timeout: 15_000 }).not.toBeNull();

  // Auto: exactly one of the two plays.
  await expect
    .poll(
      async () =>
        [await audible(main.p), await audible(brk.p)].filter(Boolean).length,
      {
        timeout: 10_000,
      }
    )
    .toBe(1);

  await openAudioTab(page, projectId);
  await expect(page.locator('.vs-audio-status')).toContainText('browser tab');

  // Manual: the picked scene plays, the other is silent.
  await page.locator('.vs-audio-mode-manual').click();
  const boxes = page.locator('.vs-audio-scene');
  await expect(boxes).toHaveCount(2);
  await boxes.nth(1).click(); // Break
  await expect.poll(() => audible(brk.p), { timeout: 10_000 }).toBe(true);
  await expect.poll(() => audible(main.p), { timeout: 10_000 }).toBe(false);
  // Both picked: a warning.
  await boxes.nth(0).click();
  await expect(page.getByRole('note')).toBeVisible();
  await boxes.nth(0).click();

  // Web: viewers go silent; the audio page plays Break's media.
  await page.locator('.vs-audio-mode-web').click();
  await page.locator('.vs-audio-copy-url').click();
  const audio = await viewer(`/audio/${projectId}`);
  await expect.poll(() => audible(audio.p), { timeout: 15_000 }).toBe(true);
  await expect.poll(() => audible(brk.p), { timeout: 10_000 }).toBe(false);
  expect(await audible(main.p)).toBe(false);

  // The setting is the server's: it survives a reload.
  await openAudioTab(page, projectId);
  await expect(page.locator('.vs-audio-mode-web')).toBeChecked();

  // Closing the audio page leaves nothing playing (its presence goes).
  await audio.ctx.close();
  await expect(page.locator('.vs-audio-status')).toContainText(
    'No viewer or audio page for this mode is open',
    { timeout: 10_000 }
  );

  await page.locator('.vs-audio-mode-auto').click();
  await expect
    .poll(
      async () =>
        [await audible(main.p), await audible(brk.p)].filter(Boolean).length,
      {
        timeout: 10_000,
      }
    )
    .toBe(1);
  await main.ctx.close();
  await brk.ctx.close();
});

test('an output window lists its devices for the device picker', async ({
  page,
  browser,
  request,
  baseURL,
}) => {
  const { projectId, scenes } = await seedScenes(request);
  const ctx = await browser.newContext({ baseURL });
  const win = await ctx.newPage();
  // Playwright's Chromium offers no named output devices; the picker still
  // shows (an output window is open) with the system default.
  await win.goto(`/viewer/${projectId}/compose/${scenes[0]}?output=window`);
  await openAudioTab(page, projectId);
  const device = page.locator('.vs-audio-device');
  await expect(device).toBeVisible({ timeout: 10_000 });
  await device.selectOption('');
  await expect(page.locator('.vs-audio-status')).toContainText('output window');
  await ctx.close();
});

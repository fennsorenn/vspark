import { test, expect } from '../fixtures/controlCoverage';
import { seedMediaBehavior, seedProjectScene } from '../fixtures/seed';

/**
 * Control-coverage spec (UX B2): the shared FloatingWindow title bar.
 *   - FloatingWindow.tsx: vs-window-close, vs-window-collapse,
 *     vs-window-popout, vs-window-resize
 *   - per window: vs-media-close, vs-media-collapse, vs-connections-close,
 *     vs-help-close, vs-help-popout, vs-help-resize
 *
 * Escape closes a long-lived window only while focus is inside it (plan
 * D64); the Help window closes on Escape as the topmost overlay. Window
 * places are remembered in localStorage (D65), so a dragged window reopens
 * where it was left.
 */

async function waitForEditor(page: import('@playwright/test').Page) {
  await expect(page.getByText('Scene', { exact: true }).first()).toBeVisible({
    timeout: 30_000,
  });
}

test('media window: collapse, ✕ hides it, Escape inside closes it', async ({
  page,
  request,
}) => {
  const { projectId, sceneId } = await seedProjectScene(request);
  // Media only shows while the project has a lip sync or tracking behavior.
  await seedMediaBehavior(request, sceneId);
  await page.goto(`/editor/${projectId}`);
  await waitForEditor(page);

  await page.locator('.vs-topbar-media').click();
  const win = page.locator('.vs-media-window');
  await expect(win).toBeVisible();

  const collapse = win.locator('.vs-media-collapse');
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');
  await collapse.click();
  await expect(collapse).toHaveAttribute('aria-expanded', 'false');
  await collapse.click();
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');

  await win.locator('.vs-media-close').click();
  await expect(win).toBeHidden();

  // Reopened, it has focus: Escape closes it.
  await page.locator('.vs-topbar-media').click();
  await expect(win).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(win).toBeHidden();
});

test('connections window: ✕ closes it; Escape outside leaves it open', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  await page.goto(`/editor/${projectId}`);
  await waitForEditor(page);

  await page.locator('.vs-topbar-connections').click();
  const win = page.locator('.vs-connections-window');
  await expect(win).toBeVisible();

  // Focus elsewhere: Escape is not the window's.
  await page.locator('.vs-topbar-audio-preview').focus();
  await page.keyboard.press('Escape');
  await expect(win).toBeVisible();

  await win.locator('.vs-connections-close').click();
  await expect(win).toBeHidden();
});

test('connections window reopens where it was dragged to', async ({
  page,
  request,
}) => {
  const { projectId } = await seedProjectScene(request);
  await page.goto(`/editor/${projectId}`);
  await waitForEditor(page);

  await page.locator('.vs-topbar-connections').click();
  const win = page.locator('.vs-connections-window');
  const bar = win.locator('.ui-win-bar');
  const grip = (await bar.boundingBox())!;
  const before = (await win.boundingBox())!;
  await page.mouse.move(grip.x + 40, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + 140, grip.y + grip.height / 2 + 60, {
    steps: 5,
  });
  await page.mouse.up();
  const moved = (await win.boundingBox())!;
  expect(Math.round(moved.x - before.x)).toBe(100);

  await win.locator('.vs-connections-close').click();
  await page.locator('.vs-topbar-connections').click();
  const again = (await win.boundingBox())!;
  expect(Math.round(again.x)).toBe(Math.round(moved.x));
  expect(Math.round(again.y)).toBe(Math.round(moved.y));
});

test('help window: resize grip, pop-out and ✕', async ({ page, request }) => {
  const { projectId } = await seedProjectScene(request);
  await page.goto(`/editor/${projectId}`);
  await waitForEditor(page);

  // The top bar's "?" is a help menu; "Help for this screen" opens Help.
  const open = {
    click: async () => {
      await page.locator('.vs-topbar-help').click();
      await page.locator('.vs-topbar-help-screen').click();
    },
  };
  await open.click();
  const win = page.locator('.vs-help-window');
  await expect(win).toBeVisible();

  const grip = win.locator('.vs-help-resize');
  const box = (await win.boundingBox())!;
  const g = (await grip.boundingBox())!;
  await page.mouse.move(g.x + 8, g.y + 8);
  await page.mouse.down();
  await page.mouse.move(g.x - 52, g.y - 32, { steps: 5 });
  await page.mouse.up();
  const resized = (await win.boundingBox())!;
  expect(Math.round(box.width - resized.width)).toBe(60);

  await win.locator('.vs-help-close').click();
  await expect(win).toBeHidden();

  // Pop-out opens the page in a new tab/window and closes this one.
  await open.click();
  await expect(win).toBeVisible();
  const popup = page.waitForEvent('popup');
  await win.locator('.vs-help-popout').click();
  await (await popup).close();
  await expect(win).toBeHidden();

  // Escape closes Help wherever focus is.
  await open.click();
  await expect(win).toBeVisible();
  await page.locator('.vs-topbar-audio-preview').focus();
  await page.keyboard.press('Escape');
  await expect(win).toBeHidden();
});

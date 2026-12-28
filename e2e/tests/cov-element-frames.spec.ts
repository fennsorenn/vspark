/**
 * vs-element-frame-* — frames on elements (themes plan, phase 3): pick a
 * frame look for an image, change a value, turn it into own code, remove it
 * (None); a theme default for images framing a new image from the palette,
 * and one for a widget type framing a new widget;
 * the tree's Frame ▸ / Remove frame menu and frame marker; and a look chip
 * from the Looks dock dropped onto an element. Asserted by REST read-back of
 * `config.frame`.
 */
import { chooseLook, chosenLook } from '../fixtures/lookChooser';
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene } from '../fixtures/seed';
import type { APIRequestContext, Page } from '@playwright/test';

type Layer = { id: string; name: string; config: Record<string, unknown> };
type Frame = {
  id: string | null;
  vars?: Record<string, unknown>;
  css?: string;
} | null;

async function layers(request: APIRequestContext, sceneId: string) {
  const res = await request.get(`/api/compose-scenes/${sceneId}/layers`);
  return ((await res.json()).data ?? []) as Layer[];
}

async function answerPrompt(page: Page, text: string) {
  await expect(page.locator('.vs-dialog-confirm')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(text);
  await page.locator('.vs-dialog-confirm').click();
}

/** Dispatch a look chip drop onto the tree row named `to` (Playwright's
 *  dragTo doesn't drive HTML5 DnD in Chromium). */
async function dropLookOnRow(page: Page, to: string, lookId: string) {
  await page.evaluate(
    ([label, id]) => {
      const row = Array.from(document.querySelectorAll('.vs-layer-row')).find(
        (r) => r.textContent?.includes(label)
      ) as HTMLElement | undefined;
      if (!row) throw new Error(`row ${label} not found`);
      const rect = row.getBoundingClientRect();
      const dt = new DataTransfer();
      dt.setData('application/x-vspark-look', id);
      const ev = (t: string) =>
        new DragEvent(t, {
          bubbles: true,
          cancelable: true,
          dataTransfer: dt,
          clientX: rect.left + 10,
          clientY: rect.top + rect.height / 2,
        });
      row.dispatchEvent(ev('dragover'));
      row.dispatchEvent(ev('drop'));
    },
    [to, lookId] as const
  );
}

test('cov-element-frames: frames on elements', async ({ page, request }) => {
  const { projectId } = await seedProjectScene(request);
  const sceneId = (
    await (
      await request.post(`/api/projects/${projectId}/compose-scenes`, {
        data: { name: 'FramesScene' },
      })
    ).json()
  ).data.id as string;
  const imgId = (
    await (
      await request.post(`/api/compose-scenes/${sceneId}/layers`, {
        data: { name: 'Photo', kind: 'image', config: {} },
      })
    ).json()
  ).data.id as string;
  const frameOf = async (id: string) =>
    ((await layers(request, sceneId)).find((l) => l.id === id)!.config.frame ??
      null) as Frame;

  await page.goto(`/editor/${projectId}`);
  await page.getByRole('button', { name: 'Compose', exact: true }).click();
  await page
    .locator('.vs-compose-scene-row')
    .filter({ hasText: 'FramesScene' })
    .first()
    .click();
  const row = page.locator('.vs-layer-row', { hasText: 'Photo' }).first();
  await row.click();

  // ── The Frame section: a look, a value, own code, none ──
  const picker = page.locator('.vs-element-frame-look');
  await expect(picker).toBeVisible();
  await chooseLook(page, picker, 'Dashed');
  await expect
    .poll(async () => (await frameOf(imgId))?.id)
    .toBe('builtin:frame.dashed');
  await expect(row.locator('.vs-layer-frame-marker')).toBeVisible();

  const thickness = page.locator('.vs-look-var-thickness');
  await thickness.fill('9');
  await thickness.blur();
  await expect
    .poll(async () => (await frameOf(imgId))?.vars?.thickness)
    .toBe('9px');

  await page.locator('.vs-element-frame-edit-code').click();
  // Leaving the look asks first (U115).
  await page.locator('.vs-dialog-confirm').click();
  await expect.poll(async () => (await frameOf(imgId))?.id).toBeNull();
  expect((await frameOf(imgId))?.css).toContain('dashed');
  const css = page.locator('.vs-element-frame-css');
  await css.fill(
    ':scope { --glow: #ff0000; /* @color Glow */ border: var(--thickness) dotted var(--glow); }'
  );
  await css.blur();
  await expect
    .poll(async () => (await frameOf(imgId))?.css)
    .toContain('dotted');
  // The code's variable is a value now.
  await page.locator('.vs-look-var-glow').first().click();
  const hex = page.locator('.vs-color-picker-hex');
  await hex.fill('#00ff00');
  await hex.press('Enter');
  await page.keyboard.press('Escape');
  await expect
    .poll(async () => (await frameOf(imgId))?.vars?.glow)
    .toBe('#00ff00');
  await page.locator('.vs-element-frame-code-toggle').click();

  await chooseLook(page, picker, 'None');
  await expect.poll(async () => frameOf(imgId)).toBeNull();
  await expect(row.locator('.vs-layer-frame-marker')).toHaveCount(0);

  // ── The tree's context menu ──
  await row.click({ button: 'right' });
  await page.getByText('Frame', { exact: true }).first().hover();
  await page.getByText('Glow', { exact: true }).first().click();
  await expect
    .poll(async () => (await frameOf(imgId))?.id)
    .toBe('builtin:frame.glow');
  await row.click({ button: 'right' });
  await page.getByText('Remove frame', { exact: true }).click();
  await expect.poll(async () => frameOf(imgId)).toBeNull();

  // ── A look chip dropped onto the element ──
  await dropLookOnRow(page, 'Photo', 'builtin:frame.double');
  await expect
    .poll(async () => (await frameOf(imgId))?.id)
    .toBe('builtin:frame.double');

  // ── A theme default frames new images ──
  await page.locator('.vs-tab-looks').click();
  await page.locator('.vs-looks-new-theme').click();
  await answerPrompt(page, 'Framed');
  // Defaults sit in folded groups (LOOKS-7).
  await page.locator('.vs-theme-defaults-frames').click();
  await chooseLook(page, '.vs-theme-default-image_frame', 'Gradient');
  await expect(chosenLook(page, '.vs-theme-default-image_frame')).toHaveText(
    'Gradient'
  );
  // The dock's Create tab, called "Layers" on Compose.
  await page.locator('.vs-tab-create').click();
  await page.getByRole('button', { name: 'Image', exact: true }).click();
  await expect
    .poll(async () => {
      const l = (await layers(request, sceneId)).find(
        (x) => x.name === 'Image Layer'
      );
      return (l?.config.frame as Frame)?.id;
    })
    .toBe('builtin:frame.gradient');

  // ── A theme default frames new widgets of a type (Latest event) ──
  await page.locator('.vs-tab-looks').click();
  await page.locator('.vs-looks-theme').filter({ hasText: 'Framed' }).click();
  await page.locator('.vs-theme-defaults-widgets').first().click();
  await chooseLook(page, '.vs-theme-default-latest_event_frame', 'Double');
  await expect(
    chosenLook(page, '.vs-theme-default-latest_event_frame')
  ).toHaveText('Double');
  await page.locator('.vs-tab-create').click();
  await page
    .locator('.vs-palette-composite')
    .filter({ hasText: /^Latest Event/ })
    .first()
    .click();
  await expect
    .poll(async () => {
      const l = (await layers(request, sceneId)).find(
        (x) =>
          (x.config.composite as { type?: string } | undefined)?.type ===
          'latest_event'
      );
      return (l?.config.frame as Frame)?.id;
    })
    .toBe('builtin:frame.double');
});

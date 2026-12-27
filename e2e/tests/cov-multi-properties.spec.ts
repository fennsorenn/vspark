/**
 * vs-multi-kind — the Properties panel for several selected nodes of mixed
 * kinds (plan: dev-notes/plans/multi-select.md, step 8). The panel lists the
 * kinds with counts; clicking "2 Light" opens the light settings, where the
 * intensity shows "mixed" and a typed value goes to both lights (one undo
 * step) while each keeps its own colour. Read back over REST.
 */
import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene, seedNode } from '../fixtures/seed';
import type { APIRequestContext } from '@playwright/test';

type Light = { intensity?: number; color?: string };
type Node = {
  name: string;
  // The raw row may carry components as a JSON string.
  components?: string | { light?: Light };
};
const lightOf = (n: Node): Light | undefined =>
  (typeof n.components === 'string'
    ? (JSON.parse(n.components) as { light?: Light })
    : n.components
  )?.light;

const lights = async (request: APIRequestContext, sceneId: string) =>
  Object.fromEntries(
    (
      ((await (await request.get(`/api/scenes/${sceneId}/nodes`)).json())
        .data ?? []) as Node[]
    )
      .filter((n) => n.name.startsWith('Lamp'))
      .map((n) => [n.name, [lightOf(n)?.intensity, lightOf(n)?.color]])
  );

test('cov-multi-properties: edit two lights through the kind list', async ({
  page,
  request,
}) => {
  const { projectId, sceneId } = await seedProjectScene(request);
  await seedNode(request, sceneId, 'Box', 'group');
  for (const [name, intensity, color] of [
    ['Lamp A', 1, '#ff0000'],
    ['Lamp B', 2, '#00ff00'],
  ] as const)
    await request.post(`/api/scenes/${sceneId}/nodes`, {
      data: {
        name,
        kind: 'light',
        components: {
          light: { type: 'light', lightType: 'point', intensity, color },
        },
      },
    });

  await page.goto(`/editor/${projectId}`);
  const row = (name: string) =>
    page.locator(`.vs-node-row[data-attach-name="${name}"]`);
  await expect(row('Lamp B')).toBeVisible({ timeout: 30_000 });
  await row('Lamp A').click();
  await row('Lamp B').click({ modifiers: ['ControlOrMeta'] });
  await row('Box').click({ modifiers: ['ControlOrMeta'] });

  await expect(page.getByRole('status')).toContainText('3 selected');
  const kinds = page.locator('.vs-multi-kind');
  await expect(kinds).toHaveText(['2 Lights', '1 Group']);
  await expect(
    page.getByText('Click a kind to edit its settings for all of them.')
  ).toBeVisible();

  await kinds.filter({ hasText: 'Light' }).click();
  await expect(page.getByText('Changes here go to all 2 Lights')).toBeVisible();
  const intensity = page.locator('.vs-light-intensity input');
  await expect(intensity).toHaveAttribute('placeholder', 'mixed');
  await intensity.fill('5');
  await intensity.press('Enter');
  await expect
    .poll(() => lights(request, sceneId))
    .toEqual({ 'Lamp A': [5, '#ff0000'], 'Lamp B': [5, '#00ff00'] });

  await page.keyboard.press('ControlOrMeta+z');
  await expect
    .poll(() => lights(request, sceneId))
    .toEqual({ 'Lamp A': [1, '#ff0000'], 'Lamp B': [2, '#00ff00'] });
});

test('cov-multi-properties: a light edit keeps a colour changed elsewhere', async ({
  page,
  request,
}) => {
  // The panel shows the document and writes only the edited field: a colour
  // changed after the panel opened (another tab, a script, undo) survives the
  // next intensity edit.
  const { projectId, sceneId } = await seedProjectScene(request);
  const id = (
    await (
      await request.post(`/api/scenes/${sceneId}/nodes`, {
        data: {
          name: 'Lamp C',
          kind: 'light',
          components: {
            light: {
              type: 'light',
              lightType: 'point',
              intensity: 1,
              color: '#ff0000',
            },
          },
        },
      })
    ).json()
  ).data.id as string;

  await page.goto(`/editor/${projectId}`);
  const row = page.locator('.vs-node-row[data-attach-name="Lamp C"]');
  await expect(row).toBeVisible({ timeout: 30_000 });
  await row.click();
  const intensity = page.locator('.vs-light-intensity input');
  await expect(intensity).toHaveValue('1');

  await request.put(`/api/scene-nodes/${id}`, {
    data: {
      components: {
        light: {
          type: 'light',
          lightType: 'point',
          intensity: 1,
          color: '#0000ff',
        },
      },
    },
  });
  await expect
    .poll(() => lights(request, sceneId))
    .toEqual({ 'Lamp C': [1, '#0000ff'] });

  await intensity.fill('5');
  await intensity.press('Enter');
  await expect
    .poll(() => lights(request, sceneId))
    .toEqual({ 'Lamp C': [5, '#0000ff'] });
});

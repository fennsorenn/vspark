import { test, expect } from '../fixtures/controlCoverage';
import { seedProjectScene, seedNode, listNodes } from '../fixtures/seed';
import type { APIRequestContext, Page } from '@playwright/test';

/**
 * Project export / import from the start page (.vspark over mesh blobs):
 * a project exported with its assets comes back as a new project with the
 * same nodes and files; an asset pack goes into a chosen project; a file that
 * is not an archive is refused. Outcomes are read back over REST.
 */

interface Project {
  id: string;
  name: string;
}

const projects = async (request: APIRequestContext): Promise<Project[]> =>
  (await (await request.get('/api/projects')).json()).data;

const assets = async (request: APIRequestContext, projectId: string) =>
  (await (await request.get(`/api/projects/${projectId}/assets`)).json())
    .data as { original_name: string; stored_path: string }[];

async function exportFrom(
  page: Page,
  name: string,
  opts: { data?: boolean; secrets?: boolean } = {}
): Promise<string> {
  const card = page.locator('.vs-project-card').filter({ hasText: name });
  await card.locator('.vs-project-export').click();
  const panel = card.locator('.vs-project-export-panel');
  await expect(panel).toBeVisible();
  // Secrets: on and off again (exercised; the file goes without them).
  if (opts.secrets !== undefined) {
    await panel.locator('.vs-project-export-secrets').click();
    if (!opts.secrets)
      await panel.locator('.vs-project-export-secrets').click();
  }
  if (opts.data === false)
    await panel.locator('.vs-project-export-data').click();
  const download = page.waitForEvent('download');
  await panel.locator('.vs-project-export-start').click();
  const d = await download;
  const path = test.info().outputPath(d.suggestedFilename());
  await d.saveAs(path);
  await panel.locator('.vs-project-export-cancel').click();
  return path;
}

async function importFile(page: Page, path: string) {
  await page.locator('.vs-project-import-file').setInputFiles(path);
}

test('a project exported with its assets imports as a new copy', async ({
  page,
  request,
}) => {
  const name = `E2E Archive ${Date.now()}`;
  const { projectId, sceneId } = await seedProjectScene(request, {
    projectName: name,
  });
  await seedNode(request, sceneId, 'Group A');
  await request.post(`/api/projects/${projectId}/assets`, {
    data: {
      name: 'cue.wav',
      mimeType: 'audio/wav',
      data: Buffer.from('RIFF....WAVE').toString('base64'),
    },
  });

  await page.goto('/');
  const file = await exportFrom(page, name, { secrets: false });
  expect(file.endsWith('.vspark')).toBe(true);

  const before = await projects(request);
  await page.locator('.vs-project-import').click();
  await importFile(page, file);
  await expect(page.locator('.vs-project-notice')).toContainText(name);
  await page.locator('.vs-project-notice-dismiss').click();

  const after = await projects(request);
  expect(after).toHaveLength(before.length + 1);
  const copy = after.find((p) => !before.some((b) => b.id === p.id))!;
  expect(copy.name).toBe(name);
  expect(copy.id).not.toBe(projectId);
  // Same scene content, under new ids.
  const scenes = (
    await (await request.get(`/api/projects/${copy.id}/scenes`)).json()
  ).data.scenes as { id: string }[];
  expect(scenes).toHaveLength(1);
  expect(scenes[0].id).not.toBe(sceneId);
  const nodes = await listNodes(request, scenes[0].id);
  expect(nodes.map((n) => n.name)).toContain('Group A');
  // The asset came along, inside the new project's folder.
  const copied = await assets(request, copy.id);
  expect(copied.map((a) => a.original_name)).toContain('cue.wav');
  expect(copied[0].stored_path).toContain(`/uploads/${copy.id}/`);
  // The card for the copy appears without a reload.
  await expect(
    page.locator('.vs-project-card').filter({ hasText: name })
  ).toHaveCount(2);
});

test('an asset pack goes into the project chosen for it', async ({
  page,
  request,
}) => {
  const src = `E2E Pack ${Date.now()}`;
  const dst = `E2E Target ${Date.now()}`;
  const { projectId } = await seedProjectScene(request, { projectName: src });
  await request.post(`/api/projects/${projectId}/assets`, {
    data: {
      name: 'logo.png',
      mimeType: 'image/png',
      data: Buffer.from('\x89PNG....').toString('base64'),
    },
  });
  const target = (
    await (await request.post('/api/projects', { data: { name: dst } })).json()
  ).data.id as string;

  await page.goto('/');
  const file = await exportFrom(page, src, { data: false });
  await importFile(page, file);
  await expect(page.locator('.vs-project-import-target')).toBeVisible();
  await page.locator('.vs-project-import-target').selectOption(target);
  await page.locator('.vs-project-import-add').click();
  await expect(page.locator('.vs-project-notice')).toContainText(dst);
  expect((await assets(request, target)).map((a) => a.original_name)).toContain(
    'logo.png'
  );

  // Cancelling the question for another import leaves nothing behind.
  const count = (await projects(request)).length;
  await importFile(page, file);
  await page.locator('.vs-project-import-cancel').click();
  await expect(page.locator('.vs-project-import-target')).toHaveCount(0);
  expect((await projects(request)).length).toBe(count);
});

test('a file that is not a vspark archive is refused', async ({
  page,
  request,
}) => {
  const count = (await projects(request)).length;
  const path = test.info().outputPath('not-a-project.vspark');
  const { writeFileSync } = await import('node:fs');
  writeFileSync(path, 'definitely not a zip');
  await page.goto('/');
  await importFile(page, path);
  const err = page.getByText(
    /not a vspark project file|keine vspark-Projektdatei/
  );
  await expect(err).toBeVisible();
  await page.locator('.vs-project-import-dismiss').click();
  await expect(err).toHaveCount(0);
  expect((await projects(request)).length).toBe(count);
});

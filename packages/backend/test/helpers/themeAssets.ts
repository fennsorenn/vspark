/** Fixtures for theme asset tests: a Live2D model folder, a theme row. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { getDb } from '../../src/db/index.js';
import { UPLOADS_DIR } from '../../src/routes/shared.js';
import { putAsset } from '../../src/assets/store.js';

/** A Live2D model (`<stem>.model3.json` + a texture) registered in `projectId`. */
export function live2dModel(projectId: string, stem: string): string {
  const dir = join(UPLOADS_DIR, projectId, 'live2d', stem);
  mkdirSync(join(dir, 'tex'), { recursive: true });
  const manifest = JSON.stringify({
    Version: 3,
    FileReferences: { Textures: ['tex/skin.png'] },
  });
  writeFileSync(join(dir, `${stem}.model3.json`), manifest);
  writeFileSync(join(dir, 'tex', 'skin.png'), 'png-bytes');
  const id = randomUUID();
  putAsset({
    id,
    projectId,
    originalName: `${stem}.model3.json`,
    storedPath: `/uploads/${projectId}/live2d/${stem}/${stem}.model3.json`,
    mimeType: 'application/x-live2d-model',
    size: 20,
    hash: `h-${stem}-${id}`,
  });
  return id;
}

/** A theme row owning `assetIds`. */
export function ownTheme(
  projectId: string,
  id: string,
  sourceId: string,
  assetIds: string[]
): void {
  getDb()
    .prepare(
      'INSERT INTO themes (id, project_id, name, source_id, assets) VALUES (?, ?, ?, ?, ?)'
    )
    .run(
      id,
      projectId,
      id,
      sourceId,
      JSON.stringify(Object.fromEntries(assetIds.map((x) => [x, true])))
    );
}

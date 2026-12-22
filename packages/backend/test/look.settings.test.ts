import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { makeTestApp } from './helpers/testApp.js';
import { getMeshCollection } from '../src/mesh/index.js';
import { getDb } from '../src/db/index.js';
import { lookSettingsId } from '@vspark/shared/looks';

/** A project's look settings (colour-sources plan step 4): the theme's
 *  colours follow a picture — an element of the project, and a scheme. */
describe('look settings', () => {
  let app: Express;
  let projectId: string;
  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    projectId = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data.id as string;
  });

  it('persist, with an unknown scheme set to the default', async () => {
    const col = getMeshCollection('look_settings')!;
    const id = lookSettingsId(projectId);
    const out = await col.create({
      id,
      projectId,
      colourSource: 'layer-1',
      colourScheme: 'neon',
    }).ack;
    expect(out.status).toBe('corrected');
    expect(col.get(id)).toMatchObject({
      colourSource: 'layer-1',
      colourScheme: 'two-colours',
    });
    expect(
      getDb().prepare('SELECT * FROM look_settings WHERE id = ?').get(id)
    ).toMatchObject({ colour_source: 'layer-1', colour_scheme: 'two-colours' });

    await col.set(id, 'colourScheme', 'soft').ack;
    await col.set(id, 'colourSource', '').ack;
    expect(col.get(id)).toMatchObject({
      colourSource: null,
      colourScheme: 'soft',
    });
  });

  it('refuses settings of another id or project', async () => {
    const col = getMeshCollection('look_settings')!;
    const other = await col.create({
      id: 'ls:other',
      projectId,
      colourSource: null,
      colourScheme: 'soft',
    }).ack;
    expect(other.status).toBe('rejected');
    const unknown = await col.create({
      id: lookSettingsId('nope'),
      projectId: 'nope',
      colourSource: null,
      colourScheme: 'soft',
    }).ack;
    expect(unknown.status).toBe('rejected');
  });
});

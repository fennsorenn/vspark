/**
 * The mesh signs with a key pair of its own, beside the identity key in
 * server_identity (migration 077): made once, kept over restarts.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDb, getDb, runMigrations } from '../src/db/index.js';
import { getMeshKeys } from '../src/multiplayer/identity.js';
import { nodeEd25519 } from '../src/multiplayer/nodeEd25519.js';

beforeEach(async () => {
  process.env.VSPARK_DB_PATH = ':memory:';
  closeDb();
  await runMigrations();
});
afterEach(() => closeDb());

describe("the mesh's key pair", () => {
  it('is made on first use, saved, and the same from then on', () => {
    const first = getMeshKeys();
    expect(getMeshKeys()).toEqual(first);
    const row = getDb()
      .prepare(
        `SELECT mesh_public_key AS pub, mesh_secret_key AS sec,
                public_key AS identityPub, private_key AS identitySec
         FROM server_identity WHERE id = 1`
      )
      .get() as Record<string, string>;
    expect({ public: row.pub, secret: row.sec }).toEqual(first);
    expect(row.pub).not.toBe(row.identityPub);
    expect(row.sec).not.toBe(row.identitySec);
  });

  it('node:crypto signs as the mesh expects', () => {
    const { public: pub, secret } = nodeEd25519.generate();
    const msg = new TextEncoder().encode('frame');
    const sig = nodeEd25519.sign(msg, secret);
    expect(pub).toHaveLength(32);
    expect(sig).toHaveLength(64);
    expect(nodeEd25519.verify(sig, msg, pub)).toBe(true);
    expect(
      nodeEd25519.verify(sig, new TextEncoder().encode('other'), pub)
    ).toBe(false);
  });
});

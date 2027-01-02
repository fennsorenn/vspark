/**
 * Project export / import (.vspark): ids remapped (derived ids included),
 * secrets switchable, assets carried, asset packs, version checks, and the
 * mesh command path with the file as a blob.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'fs';
import { join } from 'path';
import { open } from 'fs/promises';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { makeTestApp } from './helpers/testApp.js';
import { mirrorRow } from './helpers/mesh.js';

type Row = Record<string, unknown>;

let db: typeof import('../src/db/index.js');
let archive: typeof import('../src/projectArchive/archive.js');
let shared: typeof import('../src/routes/shared.js');
let mesh: typeof import('../src/mesh/index.js');
const made: string[] = [];

const BEHAVIOR = 'comp-7-1700000000000';

async function fileSource(path: string) {
  const fh = await open(path, 'r');
  const size = (await fh.stat()).size;
  return {
    size,
    read: async (o: number, l: number) => {
      const b = new Uint8Array(l);
      const { bytesRead } = await fh.read(b, 0, l, o);
      return b.subarray(0, bytesRead);
    },
    close: () => fh.close(),
  };
}

function bytesSource(bytes: Uint8Array) {
  return {
    size: bytes.length,
    read: async (o: number, l: number) => bytes.subarray(o, o + l),
  };
}

/** A project with a scene, a node with a model file, a behavior and its
 *  graph, a variable, a plugin app and an OBS connection with secrets. */
function seed(): { pid: string; root: string; node: string } {
  const d = db.getDb();
  const pid = 'aaaaaaaa-1111-4111-8111-000000000001';
  const root = 'aaaaaaaa-1111-4111-8111-000000000002';
  const node = 'aaaaaaaa-1111-4111-8111-000000000003';
  made.push(pid);
  d.prepare('INSERT INTO projects (id, name) VALUES (?, ?)').run(
    pid,
    'Stream: Main'
  );
  d.prepare(
    "INSERT INTO scene_nodes (id, root_scene_node_id, parent_id, name, kind, project_id) VALUES (?, ?, NULL, 'Scene', 'scene', ?)"
  ).run(root, root, pid);
  const modelPath = `/uploads/${pid}/models/avatar.vrm`;
  d.prepare(
    "INSERT INTO scene_nodes (id, root_scene_node_id, parent_id, name, kind, file_path, project_id) VALUES (?, ?, ?, 'Avatar', 'vrm', ?, ?)"
  ).run(node, root, root, modelPath, pid);
  d.prepare(
    "INSERT INTO behaviors (id, node_id, kind, enabled, config) VALUES (?, ?, 'breathing', 1, ?)"
  ).run(BEHAVIOR, node, JSON.stringify({ target: node }));
  d.prepare(
    "INSERT INTO logic (id, owner_kind, owner_id, name) VALUES (?, 'behavior', ?, 'g')"
  ).run(`breathing:${BEHAVIOR}`, BEHAVIOR);
  d.prepare(
    "INSERT INTO variables (id, project_id, scope, name, value) VALUES (?, ?, '', 'goal', '5')"
  ).run(`var:${pid}::goal`, pid);
  d.prepare(
    "INSERT INTO plugin_apps (id, project_id, provider, fields, secrets) VALUES (?, ?, 'spotify:spotify', '{}', ?)"
  ).run(`${pid}:spotify:spotify`, pid, JSON.stringify({ clientSecret: 's3' }));
  d.prepare(
    "INSERT INTO obs_connections (id, project_id, label, host, port, password, status) VALUES (?, ?, 'OBS', 'localhost', 4455, 'pw', 'connected')"
  ).run('aaaaaaaa-1111-4111-8111-000000000004', pid);
  d.prepare(
    "INSERT INTO asset_files (id, project_id, original_name, stored_path, mime_type, size, hash) VALUES (?, ?, 'avatar.vrm', ?, 'model/gltf-binary', 4, '')"
  ).run('aaaaaaaa-1111-4111-8111-000000000005', pid, modelPath);
  const dir = join(shared.UPLOADS_DIR, pid, 'models');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'avatar.vrm'), 'GLTF');
  return { pid, root, node };
}

const activate = (pid: string) =>
  db.getDb().prepare('UPDATE projects SET active = 1 WHERE id = ?').run(pid);

const rowsOf = (sql: string, ...p: unknown[]) =>
  db
    .getDb()
    .prepare(sql)
    .all(...p) as Row[];
const rowOf = (sql: string, ...p: unknown[]) =>
  db
    .getDb()
    .prepare(sql)
    .get(...p) as Row | undefined;

async function roundTrip(
  pid: string,
  opts: { data: boolean; assets: boolean; secrets: boolean },
  target?: string
) {
  const out = await archive.exportProject(pid, opts);
  const src = await fileSource(out.path);
  try {
    const res = await archive.importArchive(src, { targetProjectId: target });
    made.push(res.projectId);
    return { out, res };
  } finally {
    await src.close();
    rmSync(out.path, { force: true });
  }
}

beforeEach(async () => {
  await makeTestApp({ mesh: true });
  db = await import('../src/db/index.js');
  archive = await import('../src/projectArchive/archive.js');
  shared = await import('../src/routes/shared.js');
  mesh = await import('../src/mesh/index.js');
});

afterEach(() => {
  for (const id of made.splice(0))
    rmSync(join(shared.UPLOADS_DIR, id), { recursive: true, force: true });
});

describe('project export / import', () => {
  it('imports a copy with fresh ids, derived ids and paths following', async () => {
    const { pid, node } = seed();
    const { out, res } = await roundTrip(pid, {
      data: true,
      assets: true,
      secrets: false,
    });
    expect(out.filename).toBe('Stream Main.vspark');
    expect(res.kind).toBe('project');
    const np = res.projectId;
    expect(np).not.toBe(pid);
    expect(res.projectName).toBe('Stream: Main');
    // An import arrives switched off: nothing in it runs until activated.
    expect(
      rowsOf('SELECT active FROM projects WHERE id = ?', np)[0].active
    ).toBe(0);

    const nodes = rowsOf('SELECT * FROM scene_nodes WHERE project_id = ?', np);
    expect(nodes).toHaveLength(2);
    const avatar = nodes.find((n) => n.kind === 'vrm')!;
    const scene = nodes.find((n) => n.kind === 'scene')!;
    expect(avatar.id).not.toBe(node);
    expect(avatar.parent_id).toBe(scene.id);
    expect(avatar.root_scene_node_id).toBe(scene.id);
    expect(avatar.file_path).toBe(`/uploads/${np}/models/avatar.vrm`);
    expect(
      readFileSync(join(shared.UPLOADS_DIR, np, 'models', 'avatar.vrm'), 'utf8')
    ).toBe('GLTF');
    expect(
      rowOf('SELECT stored_path FROM asset_files WHERE project_id = ?', np)
        ?.stored_path
    ).toBe(`/uploads/${np}/models/avatar.vrm`);

    const b = rowOf('SELECT * FROM behaviors WHERE node_id = ?', avatar.id)!;
    expect(b.id).toMatch(/^comp-\d+-\d+$/);
    expect(b.id).not.toBe(BEHAVIOR);
    expect(JSON.parse(String(b.config)).target).toBe(avatar.id);
    expect(rowOf('SELECT id FROM logic WHERE owner_id = ?', b.id)?.id).toBe(
      `breathing:${b.id}`
    );
    expect(rowOf('SELECT id FROM variables WHERE project_id = ?', np)?.id).toBe(
      `var:${np}::goal`
    );
    const app = rowOf('SELECT * FROM plugin_apps WHERE project_id = ?', np)!;
    expect(app.id).toBe(`${np}:spotify:spotify`);
    expect(app.secrets).toBe('{}');
    const obs = rowOf(
      'SELECT * FROM obs_connections WHERE project_id = ?',
      np
    )!;
    expect(obs.password).toBe('');
    expect(obs.status).toBe('disconnected');

    // The bound documents are in the mesh.
    expect(
      mesh.getMeshCollection('scene_node')?.get(String(avatar.id))
    ).toBeTruthy();
    expect(mesh.getMeshCollection('behavior')?.get(String(b.id))).toBeTruthy();

    // The original is untouched.
    expect(
      rowsOf('SELECT id FROM scene_nodes WHERE project_id = ?', pid)
    ).toHaveLength(2);
    expect(
      rowOf('SELECT password FROM obs_connections WHERE project_id = ?', pid)
        ?.password
    ).toBe('pw');
  });

  it('carries secrets when asked to', async () => {
    const { pid } = seed();
    const { res } = await roundTrip(pid, {
      data: true,
      assets: false,
      secrets: true,
    });
    const np = res.projectId;
    expect(
      rowOf('SELECT password FROM obs_connections WHERE project_id = ?', np)
        ?.password
    ).toBe('pw');
    expect(
      JSON.parse(
        String(
          rowOf('SELECT secrets FROM plugin_apps WHERE project_id = ?', np)
            ?.secrets
        )
      )
    ).toEqual({ clientSecret: 's3' });
    // Assets off: no file written.
    expect(
      existsSync(join(shared.UPLOADS_DIR, np, 'models', 'avatar.vrm'))
    ).toBe(false);
  });

  it('imports the same file twice as two projects', async () => {
    const { pid } = seed();
    const a = await roundTrip(pid, {
      data: true,
      assets: true,
      secrets: false,
    });
    const b = await roundTrip(pid, {
      data: true,
      assets: true,
      secrets: false,
    });
    expect(a.res.projectId).not.toBe(b.res.projectId);
    expect(rowsOf('SELECT id FROM projects')).toHaveLength(3);
  });

  it('an asset pack adds its files to the target project', async () => {
    const { pid } = seed();
    const target = 'bbbbbbbb-2222-4222-8222-000000000001';
    made.push(target);
    db.getDb()
      .prepare('INSERT INTO projects (id, name) VALUES (?, ?)')
      .run(target, 'Other');
    await mirrorRow('project', target);
    const { out, res } = await roundTrip(
      pid,
      { data: false, assets: true, secrets: false },
      target
    );
    expect(out.filename).toBe('Stream Main-assets.vspark');
    expect(res).toMatchObject({
      kind: 'assets',
      projectId: target,
      assetCount: 1,
    });
    expect(
      existsSync(join(shared.UPLOADS_DIR, target, 'models', 'avatar.vrm'))
    ).toBe(true);
    expect(
      rowOf('SELECT stored_path FROM asset_files WHERE project_id = ?', target)
        ?.stored_path
    ).toBe(`/uploads/${target}/models/avatar.vrm`);
    // Importing it again does not duplicate the same file.
    const again = await roundTrip(
      pid,
      { data: false, assets: true, secrets: false },
      target
    );
    expect(again.res.assetCount).toBe(0);
    expect(rowsOf('SELECT id FROM projects')).toHaveLength(2);
  });

  it('an asset pack needs a target project', async () => {
    const { pid } = seed();
    await expect(
      roundTrip(pid, { data: false, assets: true, secrets: false })
    ).rejects.toMatchObject({ code: 'no_target_project' });
  });

  it('orders behaviors of a file from before they had an order key', async () => {
    const { pid, node } = seed();
    const d = db.getDb();
    for (const [id, kind] of [
      ['comp-8-1700000000000', 'lipsync'],
      ['comp-9-1700000000000', 'vmc_receiver'],
    ])
      d.prepare(
        "INSERT INTO behaviors (id, node_id, kind, enabled, config) VALUES (?, ?, ?, 1, '{}')"
      ).run(id, node, kind);
    const out = await archive.exportProject(pid, {
      data: true,
      assets: false,
      secrets: false,
    });
    const files = unzipSync(new Uint8Array(readFileSync(out.path)));
    rmSync(out.path, { force: true });
    const data = JSON.parse(strFromU8(files['data.json'])) as {
      tables: Record<string, Row[]>;
    };
    const number: Row = { breathing: 2, lipsync: 0, vmc_receiver: 1 };
    data.tables.behaviors = data.tables.behaviors.map((r) => {
      const { order_key: _, ...rest } = r;
      return { ...rest, sort_order: number[r.kind as string] };
    });
    files['data.json'] = strToU8(JSON.stringify(data));
    const res = await archive.importArchive(bytesSource(zipSync(files)));
    made.push(res.projectId);
    const there = rowOf(
      "SELECT id FROM scene_nodes WHERE project_id = ? AND kind = 'vrm'",
      res.projectId
    )!;
    expect(
      mesh
        .getMeshCollection('behavior')!
        .children(String(there.id))
        .map((b) => (b as unknown as Row).kind)
    ).toEqual(['lipsync', 'vmc_receiver', 'breathing']);
  });

  it('refuses an export with nothing selected', async () => {
    const { pid } = seed();
    await expect(
      archive.exportProject(pid, { data: false, assets: false, secrets: true })
    ).rejects.toMatchObject({ code: 'nothing_selected' });
  });

  it('refuses a file that is not an archive, or from a newer vspark', async () => {
    await expect(
      archive.importArchive(bytesSource(strToU8('hello, not a zip')))
    ).rejects.toMatchObject({ code: 'not_an_archive' });
    const newer = zipSync({
      'manifest.json': strToU8(
        JSON.stringify({
          format: 'vspark-project',
          formatVersion: 1,
          migrations: ['999_from_the_future'],
          contents: { data: true, assets: false, secrets: false },
          project: { id: 'x', name: 'x' },
        })
      ),
    });
    await expect(
      archive.importArchive(bytesSource(newer))
    ).rejects.toMatchObject({
      code: 'newer_version',
    });
  });

  it('round-trips through the mesh command with the file as a blob', async () => {
    const { pid } = seed();
    const { runCommand } =
      await import('../src/mesh/projectArchiveCommands.js');
    const peer = mesh.getMeshPeer()!;
    const exp = await runCommand(peer, {
      action: 'export',
      projectId: pid,
      data: true,
      assets: true,
      secrets: false,
    });
    expect(exp.ok).toBe(true);
    expect(exp.file?.mime).toBe(archive.ARCHIVE_MIME);
    const imp = await runCommand(peer, { action: 'import', file: exp.file! });
    expect(imp).toMatchObject({ ok: true, kind: 'project' });
    made.push(imp.projectId!);
    expect(
      rowsOf('SELECT id FROM scene_nodes WHERE project_id = ?', imp.projectId)
    ).toHaveLength(2);
  });

  it('duplicates a project next to the original, logins and files included', async () => {
    const { pid } = seed();
    activate(pid);
    const { runCommand } =
      await import('../src/mesh/projectArchiveCommands.js');
    const peer = mesh.getMeshPeer()!;
    const dup = await runCommand(peer, {
      action: 'duplicate',
      projectId: pid,
      name: 'Stream: Main (Kopie)',
    });
    expect(dup).toMatchObject({
      ok: true,
      kind: 'project',
      projectName: 'Stream: Main (Kopie)',
    });
    const np = dup.projectId!;
    made.push(np);
    expect(np).not.toBe(pid);
    const proj = rowOf('SELECT name, active FROM projects WHERE id = ?', np)!;
    // The given name, and switched off like an import.
    expect(proj).toMatchObject({ name: 'Stream: Main (Kopie)', active: 0 });
    expect(mesh.getMeshCollection('project')?.get(np)).toMatchObject({
      name: 'Stream: Main (Kopie)',
    });
    expect(
      rowsOf('SELECT id FROM scene_nodes WHERE project_id = ?', np)
    ).toHaveLength(2);
    // Logins come along: the copy stays on this machine.
    expect(
      rowOf('SELECT password FROM obs_connections WHERE project_id = ?', np)
        ?.password
    ).toBe('pw');
    expect(
      readFileSync(join(shared.UPLOADS_DIR, np, 'models', 'avatar.vrm'), 'utf8')
    ).toBe('GLTF');
    // The original is untouched and still on.
    expect(
      rowOf('SELECT name, active FROM projects WHERE id = ?', pid)
    ).toEqual({ name: 'Stream: Main', active: 1 });
  });

  it('names a duplicate "<name> (copy)" when the request names none', async () => {
    const { pid } = seed();
    const { runCommand } =
      await import('../src/mesh/projectArchiveCommands.js');
    const dup = await runCommand(mesh.getMeshPeer()!, {
      action: 'duplicate',
      projectId: pid,
      name: '  ',
    });
    made.push(dup.projectId!);
    expect(dup.projectName).toBe('Stream: Main (copy)');
  });

  it('refuses to duplicate a project that does not exist', async () => {
    const { runCommand } =
      await import('../src/mesh/projectArchiveCommands.js');
    await expect(
      runCommand(mesh.getMeshPeer()!, {
        action: 'duplicate',
        projectId: 'no-such-project',
      })
    ).rejects.toMatchObject({ code: 'not_found' });
  });
});

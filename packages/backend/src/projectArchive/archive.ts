/**
 * Project export / import: a `.vspark` file is a zip with
 *
 *   manifest.json   format, versions, what it contains, the source project
 *   data.json       { tables: { <table>: rows[] } }   (when data is on)
 *   files/<path>    files under uploads/, by their path below it
 *
 * Plan and decisions: dev-notes/plans/project-export-import.md. The file
 * moves between tab and server as a mesh blob (mesh/projectArchiveCommands.ts);
 * this module only reads and writes zips on disk.
 *
 * Import writes all rows in one SQL transaction (user decision 2026-12-13),
 * then mirrors the bound documents into the mesh and starts the runtimes.
 */
import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeSync,
} from 'node:fs';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, sep } from 'node:path';
import { Unzip, UnzipInflate, Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import { getDb } from '../db/index.js';
import { getInstallDir } from '../routes/update.js';
import {
  UPLOADS_DIR,
  discoverAssets,
  isSafeRelPath,
} from '../routes/shared.js';
import { mirrorIntoMesh } from '../mesh/index.js';
import { refreshAllBehaviorManagers } from '../behaviors/refresh.js';
import { logicLifecycle } from '../logic/lifecycle.js';
import { TABLES, paramCount } from './tables.js';
import { planRemap, remapRows, remapper, type Rows } from './remap.js';
import { keysBetween } from '../db/migrations/orderKeys037.js';
import {
  LIGHT_AIM_MIGRATION,
  parseComponents,
  rewriteLegacyLights,
  type AimNode,
} from '../transform/legacyLightAim.js';

export const ARCHIVE_FORMAT = 'vspark-project';
export const ARCHIVE_FORMAT_VERSION = 1;
export const ARCHIVE_MIME = 'application/vnd.vspark.project+zip';

export interface ArchiveManifest {
  format: typeof ARCHIVE_FORMAT;
  formatVersion: number;
  vsparkVersion: string;
  /** Migrations applied to the database that wrote the file. */
  migrations: string[];
  exportedAt: string;
  contents: { data: boolean; assets: boolean; secrets: boolean };
  project: { id: string; name: string };
}

export interface ExportOptions {
  data: boolean;
  assets: boolean;
  secrets: boolean;
}

export class ArchiveError extends Error {
  constructor(
    readonly code:
      | 'not_found'
      | 'nothing_selected'
      | 'not_an_archive'
      | 'newer_version'
      | 'no_target_project',
    message?: string
  ) {
    super(message ?? code);
  }
}

// --- export ------------------------------------------------------------------------

/** Write the project's archive to a temp file; the caller deletes it. */
export async function exportProject(
  projectId: string,
  opts: ExportOptions
): Promise<{ path: string; filename: string; size: number }> {
  if (!opts.data && !opts.assets) throw new ArchiveError('nothing_selected');
  const db = getDb();
  const project = db
    .prepare(
      'SELECT id, name FROM projects WHERE id = ? AND owner_peer_id IS NULL'
    )
    .get(projectId) as { id: string; name: string } | undefined;
  if (!project) throw new ArchiveError('not_found');

  const tables = opts.data ? dumpTables(projectId, opts.secrets) : undefined;
  const files = opts.assets ? collectFiles(projectId, tables) : [];

  const manifest: ArchiveManifest = {
    format: ARCHIVE_FORMAT,
    formatVersion: ARCHIVE_FORMAT_VERSION,
    vsparkVersion: appVersion(),
    migrations: appliedMigrations(),
    exportedAt: new Date().toISOString(),
    contents: { ...opts, secrets: opts.data && opts.secrets },
    project: { id: project.id, name: project.name },
  };

  const path = join(tmpdir(), `vspark-export-${randomUUID()}.zip`);
  const out = createWriteStream(path);
  let failed: Error | undefined;
  const finished = new Promise<void>((resolve, reject) => {
    out.on('finish', resolve);
    out.on('error', reject);
  });
  const zip = new Zip((err, chunk, final) => {
    if (err) {
      failed = err;
      out.destroy(err);
      return;
    }
    out.write(chunk);
    if (final) out.end();
  });
  const drain = async () => {
    if (failed) throw failed;
    if (out.writableNeedDrain) await once(out, 'drain');
  };
  const addJson = (name: string, value: unknown) => {
    const f = new ZipDeflate(name, { level: 6 });
    zip.add(f);
    f.push(new TextEncoder().encode(JSON.stringify(value)), true);
  };
  try {
    addJson('manifest.json', manifest);
    if (tables) addJson('data.json', { tables });
    await drain();
    for (const rel of files) {
      const f = new ZipPassThrough(`files/${rel}`);
      zip.add(f);
      const abs = join(UPLOADS_DIR, ...rel.split('/'));
      for await (const buf of createReadStream(abs, {
        highWaterMark: 1024 * 1024,
      })) {
        f.push(new Uint8Array(buf as Buffer), false);
        await drain();
      }
      f.push(new Uint8Array(0), true);
      await drain();
    }
    zip.end();
    await finished;
  } catch (e) {
    out.destroy();
    rmSync(path, { force: true });
    throw e;
  }
  const stem = sanitizeName(project.name) || 'project';
  return {
    path,
    filename: `${stem}${opts.data ? '' : '-assets'}.vspark`,
    size: statSync(path).size,
  };
}

function dumpTables(projectId: string, secrets: boolean): Rows {
  const db = getDb();
  const out: Rows = {};
  for (const spec of TABLES) {
    if (!tableExists(spec.table)) continue;
    const rows = db
      .prepare(`SELECT * FROM ${spec.table} WHERE ${spec.where}`)
      .all(...Array(paramCount(spec.where)).fill(projectId)) as Record<
      string,
      unknown
    >[];
    out[spec.table] =
      secrets || !spec.secrets
        ? rows
        : rows.map((r) => ({ ...r, ...pickColumns(spec.secrets!, r) }));
  }
  return out;
}

/** Only the columns the row has (a secret column added by a later migration
 *  is not invented on an older row). */
function pickColumns(
  values: Record<string, unknown>,
  row: Record<string, unknown>
): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(values)) if (k in row) o[k] = v;
  return o;
}

const UPLOAD_REF_RE = /\/uploads\/([^"'\s?#<>)]+)/g;

/** Paths below uploads/ (with `/`) of the files that go into the archive:
 *  the project's folder, and — with data — any other uploaded file the
 *  rows refer to (shared or another project's). An asset pack leaves out
 *  `thumbnails/`, which is keyed by asset ids of this project. */
function collectFiles(projectId: string, tables: Rows | undefined): string[] {
  const out = new Set<string>();
  const walk = (absDir: string) => {
    for (const e of readdirSync(absDir, { withFileTypes: true })) {
      const abs = join(absDir, e.name);
      if (e.isDirectory()) walk(abs);
      else if (e.isFile())
        out.add(relative(UPLOADS_DIR, abs).split(sep).join('/'));
    }
  };
  const projectDir = join(UPLOADS_DIR, projectId);
  if (existsSync(projectDir)) {
    for (const e of readdirSync(projectDir, { withFileTypes: true })) {
      if (!tables && e.name === 'thumbnails') continue;
      const abs = join(projectDir, e.name);
      if (e.isDirectory()) walk(abs);
      else if (e.isFile()) out.add(`${projectId}/${e.name}`);
    }
  }
  if (tables) {
    for (const rows of Object.values(tables))
      for (const r of rows)
        for (const v of Object.values(r)) {
          if (typeof v !== 'string' || !v.includes('/uploads/')) continue;
          for (const m of v.matchAll(UPLOAD_REF_RE)) {
            let rel = m[1];
            try {
              rel = decodeURIComponent(rel);
            } catch {
              /* keep as written */
            }
            if (!isSafeRelPath(rel)) continue;
            const abs = join(UPLOADS_DIR, ...rel.split('/'));
            try {
              if (statSync(abs).isFile()) out.add(rel);
            } catch {
              /* not a file here */
            }
          }
        }
  }
  return [...out].sort();
}

// --- import ------------------------------------------------------------------------

export interface ImportResult {
  kind: 'project' | 'assets';
  projectId: string;
  projectName: string;
  assetCount: number;
}

/** Ranged reads of the archive (a mesh blob). */
export interface ArchiveSource {
  size: number;
  read(offset: number, length: number): Promise<Uint8Array>;
}

export async function importArchive(
  src: ArchiveSource,
  opts: {
    targetProjectId?: string;
    /** A project file: the new project's name (a duplicate's "… (copy)")
     *  instead of the one in the file. */
    projectName?: string;
  } = {}
): Promise<ImportResult> {
  const staging = join(UPLOADS_DIR, `.import-${randomUUID()}`);
  mkdirSync(staging, { recursive: true });
  try {
    const { manifest, data, files } = await unpack(src, staging);
    if (manifest.contents.data && data)
      return importProject(manifest, data, files, staging, opts.projectName);
    return importAssetPack(manifest, files, staging, opts.targetProjectId);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

interface Unpacked {
  manifest: ArchiveManifest;
  data?: { tables: Rows };
  /** Paths below uploads/ as written in the file. */
  files: string[];
}

async function unpack(src: ArchiveSource, staging: string): Promise<Unpacked> {
  const json = new Map<string, Uint8Array[]>();
  const files: string[] = [];
  let failed: Error | undefined;
  const uz = new Unzip();
  uz.register(UnzipInflate);
  uz.onfile = (f) => {
    const name = f.name;
    if (name === 'manifest.json' || name === 'data.json') {
      const parts: Uint8Array[] = [];
      json.set(name, parts);
      f.ondata = (err, chunk) => {
        if (err) failed = err;
        else parts.push(chunk);
      };
      f.start();
      return;
    }
    if (!name.startsWith('files/') || name.endsWith('/')) return;
    const rel = name.slice('files/'.length);
    if (!isSafeRelPath(rel)) return;
    const abs = join(staging, ...rel.split('/'));
    mkdirSync(dirname(abs), { recursive: true });
    const fd = openSync(abs, 'w');
    files.push(rel);
    f.ondata = (err, chunk, final) => {
      if (err) failed = err;
      else if (chunk.length) writeSync(fd, chunk);
      if (final || err) closeSync(fd);
    };
    f.start();
  };
  const BLOCK = 1024 * 1024;
  try {
    for (let off = 0; off < src.size; off += BLOCK) {
      const chunk = await src.read(off, Math.min(BLOCK, src.size - off));
      uz.push(chunk, off + chunk.length >= src.size);
      if (failed) break;
    }
    if (src.size === 0) uz.push(new Uint8Array(0), true);
  } catch (e) {
    throw new ArchiveError('not_an_archive', (e as Error).message);
  }
  if (failed) throw new ArchiveError('not_an_archive', failed.message);
  const text = (name: string) => {
    const parts = json.get(name);
    if (!parts) return undefined;
    return Buffer.concat(parts).toString('utf8');
  };
  let manifest: ArchiveManifest;
  try {
    manifest = JSON.parse(text('manifest.json') ?? 'null');
  } catch {
    throw new ArchiveError('not_an_archive');
  }
  if (!manifest || manifest.format !== ARCHIVE_FORMAT)
    throw new ArchiveError('not_an_archive');
  if (!(manifest.formatVersion <= ARCHIVE_FORMAT_VERSION))
    throw new ArchiveError('newer_version');
  const known = new Set(appliedMigrations());
  if ((manifest.migrations ?? []).some((m) => !known.has(m)))
    throw new ArchiveError('newer_version');
  let data: Unpacked['data'];
  const raw = text('data.json');
  if (raw !== undefined) {
    try {
      data = JSON.parse(raw);
    } catch {
      throw new ArchiveError('not_an_archive');
    }
    if (!data || typeof data.tables !== 'object')
      throw new ArchiveError('not_an_archive');
  }
  return { manifest, data, files };
}

function importProject(
  manifest: ArchiveManifest,
  data: { tables: Rows },
  files: string[],
  staging: string,
  projectName?: string
): ImportResult {
  const db = getDb();
  // Only tables this install knows, only rows that are objects.
  const tables: Rows = {};
  for (const spec of TABLES) {
    const rows = data.tables[spec.table];
    if (Array.isArray(rows) && tableExists(spec.table))
      tables[spec.table] = rows.filter((r) => r && typeof r === 'object');
  }
  const oldProjectId = manifest.project?.id;
  if (!tables.projects?.length || tables.projects[0].id !== oldProjectId)
    throw new ArchiveError('not_an_archive', 'the file has no project row');
  // A file written before migration 070: its unrotated directional and spot
  // lights get the same rotation the migration gave stored ones.
  if (
    !(manifest.migrations ?? []).includes(LIGHT_AIM_MIGRATION) &&
    tables.scene_nodes
  )
    tables.scene_nodes = aimArchivedLights(tables.scene_nodes);
  // A file from before behaviors had an order key names their order in a number.
  if (tables.behaviors) tables.behaviors = withOrderKeys(tables.behaviors);

  const map = planRemap(tables);
  const remap = remapper(map);
  const newProjectId = map.get(oldProjectId) ?? oldProjectId;

  // Where each file goes. Inside the project's folder: the remapped path.
  // Elsewhere (a shared or another project's file): the same path when it is
  // free or already holds the same bytes, else a copy in the new project.
  const moves: { from: string; to: string }[] = [];
  const pathRewrites = new Map<string, string>();
  for (const rel of files) {
    const staged = join(staging, ...rel.split('/'));
    let to = remap(rel);
    if (!to.startsWith(`${newProjectId}/`)) {
      const abs = join(UPLOADS_DIR, ...to.split('/'));
      if (existsSync(abs)) {
        if (sameContent(abs, staged)) continue;
        to = `${newProjectId}/imported/${basename(rel)}`;
        pathRewrites.set(`/uploads/${rel}`, `/uploads/${to}`);
      }
    }
    moves.push({ from: staged, to });
  }

  let rows = remapRows(tables, map);
  if (pathRewrites.size) rows = rewritePaths(rows, pathRewrites);
  if (projectName)
    rows.projects = [
      { ...rows.projects[0], name: projectName },
      ...rows.projects.slice(1),
    ];
  // Connection state of the install that wrote the file does not carry over,
  // and the project arrives switched off. Applied whether or not the row has
  // the column (a file from before a migration lacks it); the insert below
  // keeps only columns this install's table has.
  for (const spec of TABLES) {
    const list = rows[spec.table];
    if (!list) continue;
    const reset = {
      ...(spec.reset ?? {}),
      ...(manifest.contents.secrets ? {} : (spec.resetWithoutSecrets ?? {})),
    };
    if (Object.keys(reset).length)
      rows[spec.table] = list.map((r) => ({ ...r, ...reset }));
  }

  // One transaction: the project arrives whole or not at all.
  db.exec('BEGIN');
  try {
    db.exec('PRAGMA defer_foreign_keys = ON');
    for (const spec of TABLES) {
      const list = rows[spec.table];
      if (!list?.length) continue;
      const columns = new Set(
        (
          db.prepare(`PRAGMA table_info(${spec.table})`).all() as {
            name: string;
          }[]
        ).map((c) => c.name)
      );
      for (const r of list) {
        const cols = Object.keys(r).filter((c) => columns.has(c));
        db.prepare(
          `INSERT INTO ${spec.table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`
        ).run(...cols.map((c) => toSql(r[c])));
      }
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }

  for (const m of moves) {
    const abs = join(UPLOADS_DIR, ...m.to.split('/'));
    mkdirSync(dirname(abs), { recursive: true });
    renameSync(m.from, abs);
  }

  mirrorImported(rows);
  discoverAssets(newProjectId);
  const name = String(rows.projects[0].name ?? '');
  return {
    kind: 'project',
    projectId: newProjectId,
    projectName: name,
    assetCount: moves.length,
  };
}

/** Archived behaviors with a `sort_order`, each node's in that order
 *  (migration 080). */
function withOrderKeys(
  list: Record<string, unknown>[]
): Record<string, unknown>[] {
  if (!list.some((r) => 'sort_order' in r)) return list;
  const sorted = [...list].sort(
    (a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0)
  );
  const keys = keysBetween(null, null, sorted.length);
  return sorted.map((r, i) => ({ ...r, order_key: keys[i] }));
}

/** Archived scene-node rows with unrotated directional and spot lights aimed
 *  where they shone before rotation counted (transform/legacyLightAim.ts). */
function aimArchivedLights(
  list: Record<string, unknown>[]
): Record<string, unknown>[] {
  const nodes = new Map<string, AimNode>();
  for (const r of list)
    nodes.set(String(r.id), {
      kind: String(r.kind ?? ''),
      components: parseComponents(r.components),
      parentId: (r.parent_id as string | null) ?? null,
      boneAttachment: (r.bone_attachment as string | null) ?? null,
    });
  const aimed = new Map<string, string>();
  rewriteLegacyLights(
    nodes.keys(),
    (id) => nodes.get(id),
    (id, components) => aimed.set(id, JSON.stringify(components))
  );
  if (!aimed.size) return list;
  return list.map((r) =>
    aimed.has(String(r.id)) ? { ...r, components: aimed.get(String(r.id)) } : r
  );
}

/** The bound documents into the mesh (parents before children), then the
 *  runtimes: behavior managers re-read their rows, Logic graphs reconcile. */
function mirrorImported(rows: Rows): void {
  const byDepth = (list: Record<string, unknown>[]) => {
    const parent = new Map(
      list.map((r) => [r.id as string, r.parent_id as string | null])
    );
    const depth = (id: string) => {
      let d = 0;
      for (let p = parent.get(id); p && d < 1000; p = parent.get(p)) d++;
      return d;
    };
    return [...list].sort(
      (a, b) => depth(a.id as string) - depth(b.id as string)
    );
  };
  for (const spec of TABLES) {
    if (!spec.rtype) continue;
    const list = rows[spec.table] ?? [];
    const ordered =
      spec.table === 'scene_nodes' || spec.table === 'compose_layers'
        ? byDepth(list)
        : list;
    for (const r of ordered)
      mirrorIntoMesh(
        spec.table === 'scene_nodes' && r.kind === 'scene'
          ? 'scene'
          : spec.rtype,
        String(r.id)
      );
  }
  refreshAllBehaviorManagers();
  for (const r of rows.logic ?? [])
    if (r.owner_kind !== 'behavior') logicLifecycle.onCommitted(String(r.id));
}

function importAssetPack(
  manifest: ArchiveManifest,
  files: string[],
  staging: string,
  targetProjectId: string | undefined
): ImportResult {
  const target = targetProjectId
    ? (getDb()
        .prepare(
          'SELECT id, name FROM projects WHERE id = ? AND owner_peer_id IS NULL'
        )
        .get(targetProjectId) as { id: string; name: string } | undefined)
    : undefined;
  if (!target) throw new ArchiveError('no_target_project');
  const prefix = `${manifest.project?.id ?? ''}/`;
  const projectDir = join(UPLOADS_DIR, target.id);
  /** Live2D bundles move as a whole: old bundle dir → new name. */
  const bundleNames = new Map<string, string>();
  let count = 0;
  for (const rel of files) {
    if (!rel.startsWith(prefix)) continue;
    const parts = rel.slice(prefix.length).split('/');
    if (parts.length < 2) continue;
    const staged = join(staging, ...rel.split('/'));
    let destParts = parts;
    if (parts[0] === 'live2d' && parts.length >= 3) {
      let name = bundleNames.get(parts[1]);
      if (!name) {
        name = parts[1];
        for (let n = 2; existsSync(join(projectDir, 'live2d', name)); n++)
          name = `${parts[1]}-${n}`;
        bundleNames.set(parts[1], name);
      }
      destParts = ['live2d', name, ...parts.slice(2)];
    } else {
      const dir = join(projectDir, ...parts.slice(0, -1));
      const file = parts[parts.length - 1];
      const abs = join(dir, file);
      if (existsSync(abs)) {
        if (sameContent(abs, staged)) continue;
        const dot = file.lastIndexOf('.');
        const stem = dot > 0 ? file.slice(0, dot) : file;
        const ext = dot > 0 ? file.slice(dot) : '';
        let n = 2;
        while (existsSync(join(dir, `${stem}-${n}${ext}`))) n++;
        destParts = [...parts.slice(0, -1), `${stem}-${n}${ext}`];
      }
    }
    const abs = join(projectDir, ...destParts);
    mkdirSync(dirname(abs), { recursive: true });
    renameSync(staged, abs);
    count++;
  }
  discoverAssets(target.id);
  return {
    kind: 'assets',
    projectId: target.id,
    projectName: target.name,
    assetCount: count,
  };
}

// --- helpers -----------------------------------------------------------------------

function rewritePaths(rows: Rows, rewrites: Map<string, string>): Rows {
  const keys = [...rewrites.keys()].sort((a, b) => b.length - a.length);
  const out: Rows = {};
  for (const [t, list] of Object.entries(rows))
    out[t] = list.map((r) => {
      const o: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(r)) {
        let s = v;
        if (typeof s === 'string' && s.includes('/uploads/'))
          for (const key of keys)
            s = (s as string).split(key).join(rewrites.get(key)!);
        o[k] = s;
      }
      return o;
    });
  return out;
}

function toSql(v: unknown): string | number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number' || typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return JSON.stringify(v);
}

function sameContent(a: string, b: string): boolean {
  try {
    if (statSync(a).size !== statSync(b).size) return false;
    return hashFile(a) === hashFile(b);
  } catch {
    return false;
  }
}

function hashFile(p: string): string {
  const h = createHash('sha256');
  const fd = openSync(p, 'r');
  try {
    const buf = Buffer.alloc(1024 * 1024);
    for (let n; (n = readSync(fd, buf, 0, buf.length, null)) > 0; )
      h.update(buf.subarray(0, n));
  } finally {
    closeSync(fd);
  }
  return h.digest('hex');
}

function tableExists(table: string): boolean {
  return !!getDb()
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(table);
}

function appliedMigrations(): string[] {
  return (
    getDb().prepare('SELECT name FROM _migrations ORDER BY name').all() as {
      name: string;
    }[]
  ).map((r) => r.name);
}

function appVersion(): string {
  try {
    const v = JSON.parse(
      readFileSync(join(getInstallDir(), 'version.json'), 'utf8')
    ) as { version?: string };
    return v.version ?? 'dev';
  } catch {
    return 'dev';
  }
}

function sanitizeName(name: string): string {
  return name
    .replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

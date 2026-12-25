/**
 * `theme_file` requests (control channel) that our tabs send: pack a theme
 * file, or read one into a project (themes plan phase 6). A theme file is a
 * zip: `theme.json` (@vspark/shared/looks `ThemeFile`) and, under `files/`,
 * the files its image values use, the files it owns (theme assets, plan
 * dev-notes/plans/theme-assets.md; a Live2D model as its folder) and the
 * files its presets use. It travels as a mesh blob both ways and is written
 * and read through temp files, like the project archive
 * (projectArchiveCommands.ts), so models of any size fit.
 *
 * The tab gathers the theme (its looks, presets, owned files, the asset ids
 * its image values use) and, on import, applies what comes back — the theme logic
 * (update in place, ids, elements using its looks) lives in the editor.
 * Here: the zip, and the files written to (or found in) the project's assets.
 */
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import {
  closeSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeSync,
} from 'node:fs';
import { open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { Unzip, UnzipInflate, Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import { BlobError, type Collection, type MeshPeer } from '@fennsorenn/mesh';
import type {
  BlobRefValue,
  ThemeFileCommand,
  ThemeFileReply,
} from '@vspark/shared/types';
import { THEME_FILE_EXT, THEME_FILE_FORMAT } from '@vspark/shared/looks';
import { getDb } from '../db/index.js';
import { resolveAbsPath } from '../presets/assets.js';
import { UPLOADS_DIR, isSafeRelPath } from '../routes/shared.js';
import {
  addAssetFromFile,
  addLive2dFromFolder,
  isLive2dMime,
  live2dFolderOf,
} from '../assets/fileAssets.js';

export const THEME_FILE_RTYPE = 'theme_file';
export const THEME_MIME = 'application/vnd.vspark.theme+zip';
const TTL_MS = 30 * 60 * 1000;

let _commands: Collection<{ id: string } & Record<string, unknown>> | null =
  null;

export function initMeshThemeFiles(peer: MeshPeer): void {
  if (_commands) return;
  _commands = peer.collection(THEME_FILE_RTYPE);
  peer.grants.grant({
    id: 'tabs:' + THEME_FILE_RTYPE,
    grantee: peer.id,
    root: { rtype: 'home', id: peer.id },
    types: [THEME_FILE_RTYPE],
    rights: { read: true, create: true, update: true },
  });
  const commands = _commands;
  commands.observe('**', (change) => {
    if (!change.request) return;
    const cmd = change.doc as unknown as ThemeFileCommand | undefined;
    void runThemeFileCommand(peer, cmd)
      .catch((e: unknown) => failure(e))
      .then((reply) => commands.reply(change, { id: change.id, ...reply }));
  });
}

export function resetMeshThemeFiles(): void {
  _commands = null;
}

/** A file name without path separators or odd characters. */
const safeName = (s: string) =>
  s.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').slice(0, 120) || 'file';

/** Every file below `dir`, as paths relative to it ('/'-separated). */
function filesBelow(dir: string): string[] {
  const out: string[] = [];
  const walk = (p: string) => {
    for (const e of readdirSync(p, { withFileTypes: true })) {
      const abs = join(p, e.name);
      if (e.isDirectory()) walk(abs);
      else if (e.isFile()) out.push(relative(dir, abs).split(sep).join('/'));
    }
  };
  walk(dir);
  return out;
}

/** Ranged reads of a theme file (a mesh blob, or bytes in tests). */
export interface ThemeSource {
  size: number;
  read(offset: number, length: number): Promise<Uint8Array>;
}

/** Write a theme's zip — `theme.json` and its files — to a temp file,
 *  streaming the files in (models can be large). The caller removes it. */
export async function packThemeFile(
  projectId: string,
  theme: Record<string, unknown>,
  assetIds: readonly string[]
): Promise<{ path: string; size: number }> {
  const db = getDb();
  // What goes in: zip path → file on disk.
  const sources: { zipPath: string; abs: string }[] = [];
  const files: ThemeFileEntry[] = [];
  for (const id of new Set(assetIds)) {
    const row = db
      .prepare(
        'SELECT original_name, stored_path, mime_type FROM asset_files WHERE id = ? AND project_id = ?'
      )
      .get(id, projectId) as
      | { original_name: string; stored_path: string; mime_type: string }
      | undefined;
    if (!row) continue;
    if (isLive2dMime(row.mime_type)) {
      // A Live2D model: its whole folder.
      const f = live2dFolderOf(projectId, row.stored_path);
      if (!f || !existsSync(f.dirAbs)) continue;
      const base = `files/${id}/${safeName(f.dirName)}/`;
      for (const rel of filesBelow(f.dirAbs))
        sources.push({
          zipPath: base + rel,
          abs: join(f.dirAbs, ...rel.split('/')),
        });
      files.push({
        id,
        name: row.original_name,
        mime: row.mime_type,
        path: base,
        manifest: f.manifestRel,
      });
      continue;
    }
    const abs = resolveAbsPath(row.stored_path);
    if (!existsSync(abs)) continue; // a missing file: the value stays, without its image
    const path = `files/${id}/${safeName(row.original_name)}`;
    sources.push({ zipPath: path, abs });
    files.push({ id, name: row.original_name, mime: row.mime_type, path });
  }
  // Files the presets use (unless embedded): imported by hash, which is how
  // a preset finds its files in the project it is placed in.
  const presetFiles: {
    sha256: string;
    name: string;
    mime: string;
    path: string;
  }[] = [];
  const taken = new Set(sources.map((s) => s.zipPath));
  for (const a of presetAssets(theme)) {
    if (a.dataBase64 || !a.sha256 || !a.originalPath) continue;
    const path = `files/presets/${safeName(a.sha256)}`;
    if (taken.has(path) || !existsSync(a.originalPath)) continue;
    taken.add(path);
    sources.push({ zipPath: path, abs: a.originalPath });
    presetFiles.push({
      sha256: a.sha256,
      name: a.name ?? 'file',
      mime: a.mime ?? '',
      path,
    });
  }
  const owned = new Set(files.map((f) => f.id));
  const json = {
    ...theme,
    format: THEME_FILE_FORMAT,
    files,
    presetFiles,
    // Only the owned files that made it into the zip.
    ...(Array.isArray(theme.assets)
      ? {
          assets: (theme.assets as unknown[]).filter(
            (x): x is string => typeof x === 'string' && owned.has(x)
          ),
        }
      : {}),
  };

  const path = join(tmpdir(), `vspark-theme-${randomUUID()}.zip`);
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
  try {
    const tj = new ZipDeflate('theme.json', { level: 6 });
    zip.add(tj);
    tj.push(new TextEncoder().encode(JSON.stringify(json, null, 2)), true);
    await drain();
    for (const s of sources) {
      const f = new ZipPassThrough(s.zipPath);
      zip.add(f);
      for await (const buf of createReadStream(s.abs, {
        highWaterMark: 1 << 20,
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
  return { path, size: statSync(path).size };
}

interface ThemeFileEntry {
  id: string;
  name: string;
  mime: string;
  path: string;
  manifest?: string;
}

/** The zip of a theme, as bytes (tests; the command streams from disk). */
export async function packTheme(
  projectId: string,
  theme: Record<string, unknown>,
  assetIds: readonly string[]
): Promise<Uint8Array> {
  const out = await packThemeFile(projectId, theme, assetIds);
  try {
    return new Uint8Array(readFileSync(out.path));
  } finally {
    rmSync(out.path, { force: true });
  }
}

const bytesSource = (zip: Uint8Array): ThemeSource => ({
  size: zip.length,
  read: async (offset, length) => zip.subarray(offset, offset + length),
});

/** Read a theme zip into a project: its `theme.json`, and each file as an
 *  asset of the project. An identical file already there is reused — for a
 *  file the theme owns, only one in no theme or in the theme being updated
 *  (importing a theme never takes a file away from another theme). */
export async function unpackTheme(
  projectId: string,
  zip: Uint8Array | ThemeSource
): Promise<{ theme: Record<string, unknown>; assets: Record<string, string> }> {
  const src = zip instanceof Uint8Array ? bytesSource(zip) : zip;
  const staging = join(UPLOADS_DIR, `.theme-import-${randomUUID()}`);
  mkdirSync(staging, { recursive: true });
  try {
    const theme = await unzipTo(src, staging);
    if (theme.format !== THEME_FILE_FORMAT)
      throw new ThemeFileError('not_a_theme');
    const at = (p: string) => join(staging, ...p.split('/').filter(Boolean));
    const ownedIds = new Set(
      Array.isArray(theme.assets)
        ? (theme.assets as unknown[]).filter((x) => typeof x === 'string')
        : []
    );
    const sourceId = typeof theme.sourceId === 'string' ? theme.sourceId : '';
    const mayReuse = ownerCheck(projectId, sourceId);
    const assets: Record<string, string> = {};
    const files = Array.isArray(theme.files) ? theme.files : [];
    for (const f of files as Partial<ThemeFileEntry>[]) {
      if (
        typeof f.id !== 'string' ||
        typeof f.path !== 'string' ||
        !isSafeZipPath(f.path)
      )
        continue;
      const opts = ownedIds.has(f.id) ? { reuse: mayReuse } : {};
      const name = typeof f.name === 'string' ? safeName(f.name) : 'file';
      if (typeof f.manifest === 'string') {
        const dir = at(f.path);
        if (
          !isSafeRelPath(f.manifest) ||
          !existsSync(join(dir, ...f.manifest.split('/')))
        )
          continue;
        const folderName = f.path.split('/').filter(Boolean).pop() ?? 'model';
        assets[f.id] = await addLive2dFromFolder(
          projectId,
          { abs: dir, name: folderName, manifestRel: f.manifest },
          opts
        );
        continue;
      }
      const abs = at(f.path);
      if (!existsSync(abs)) continue;
      assets[f.id] = await addAssetFromFile(
        projectId,
        { name, mime: typeof f.mime === 'string' ? f.mime : '', abs },
        opts
      );
    }
    const presetFiles = Array.isArray(theme.presetFiles)
      ? theme.presetFiles
      : [];
    for (const f of presetFiles as {
      name?: unknown;
      mime?: unknown;
      path?: unknown;
    }[]) {
      if (typeof f.path !== 'string' || !isSafeZipPath(f.path)) continue;
      const abs = at(f.path);
      if (!existsSync(abs)) continue;
      await addAssetFromFile(projectId, {
        name: typeof f.name === 'string' ? safeName(f.name) : 'file',
        mime: typeof f.mime === 'string' ? f.mime : '',
        abs,
      });
    }
    delete theme.presetFiles;
    return { theme, assets };
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

const isSafeZipPath = (p: string) => isSafeRelPath(p.replace(/\/$/, ''));

/** May an existing asset be used for a file the imported theme owns? Yes
 *  when it is in no theme, or in the theme the file updates (same source). */
function ownerCheck(
  projectId: string,
  sourceId: string
): (assetId: string) => boolean {
  const rows = getDb()
    .prepare('SELECT id, source_id, assets FROM themes WHERE project_id = ?')
    .all(projectId) as { id: string; source_id: string; assets: string }[];
  const owner = new Map<string, { id: string; source_id: string }>();
  for (const r of rows) {
    let map: Record<string, unknown> = {};
    try {
      map = JSON.parse(r.assets || '{}');
    } catch {
      /* a broken column owns nothing */
    }
    for (const [k, v] of Object.entries(map))
      if (v === true && !owner.has(k)) owner.set(k, r);
  }
  return (assetId) => {
    const o = owner.get(assetId);
    if (!o) return true;
    return (
      !!sourceId &&
      (o.source_id === sourceId || (!o.source_id && o.id === sourceId))
    );
  };
}

/** Stream the zip into `staging` (files) and return its `theme.json`. */
async function unzipTo(
  src: ThemeSource,
  staging: string
): Promise<Record<string, unknown>> {
  const jsonParts: Uint8Array[] = [];
  let sawJson = false;
  let failed: Error | undefined;
  const uz = new Unzip();
  uz.register(UnzipInflate);
  uz.onfile = (f) => {
    const name = f.name;
    if (name === 'theme.json') {
      sawJson = true;
      f.ondata = (err, chunk) => {
        if (err) failed = err;
        else jsonParts.push(chunk);
      };
      f.start();
      return;
    }
    if (
      !name.startsWith('files/') ||
      name.endsWith('/') ||
      !isSafeRelPath(name)
    )
      return;
    const abs = join(staging, ...name.split('/'));
    mkdirSync(dirname(abs), { recursive: true });
    const fd = openSync(abs, 'w');
    f.ondata = (err, chunk, final) => {
      if (err) failed = err;
      else if (chunk.length) writeSync(fd, chunk);
      if (final || err) closeSync(fd);
    };
    f.start();
  };
  const BLOCK = 1 << 20;
  try {
    for (let off = 0; off < src.size; off += BLOCK) {
      const chunk = await src.read(off, Math.min(BLOCK, src.size - off));
      uz.push(chunk, off + chunk.length >= src.size);
      if (failed) break;
    }
    if (src.size === 0) uz.push(new Uint8Array(0), true);
  } catch {
    throw new ThemeFileError('not_a_theme');
  }
  if (failed || !sawJson) throw new ThemeFileError('not_a_theme');
  try {
    const theme = JSON.parse(
      Buffer.concat(jsonParts).toString('utf8')
    ) as Record<string, unknown>;
    if (!theme || typeof theme !== 'object') throw new Error();
    return theme;
  } catch {
    throw new ThemeFileError('not_a_theme');
  }
}

interface PresetAssetLike {
  sha256?: string;
  originalPath?: string;
  name?: string;
  mime?: string;
  dataBase64?: string;
}

function presetAssets(theme: Record<string, unknown>): PresetAssetLike[] {
  const out: PresetAssetLike[] = [];
  const presets = theme.presets;
  if (!presets || typeof presets !== 'object') return out;
  for (const p of Object.values(presets as Record<string, unknown>)) {
    const payload = (p as { payload?: { assets?: unknown } } | null)?.payload;
    if (Array.isArray(payload?.assets))
      out.push(...(payload.assets as PresetAssetLike[]));
  }
  return out;
}

export async function runThemeFileCommand(
  peer: MeshPeer,
  cmd: ThemeFileCommand | undefined
): Promise<ThemeFileReply> {
  if (cmd?.action === 'export') {
    const out = await packThemeFile(
      cmd.projectId,
      cmd.theme ?? {},
      cmd.assetIds ?? []
    );
    try {
      const fh = await open(out.path, 'r');
      try {
        const ref = await peer.blobs.putStream(
          {
            size: out.size,
            read: async (offset, length) => {
              const buf = new Uint8Array(length);
              const { bytesRead } = await fh.read(buf, 0, length, offset);
              return buf.subarray(0, bytesRead);
            },
          },
          THEME_MIME,
          { ttlMs: TTL_MS }
        );
        const name =
          typeof cmd.theme?.name === 'string' ? cmd.theme.name : 'theme';
        return {
          ok: true,
          file: ref as BlobRefValue,
          filename: `${safeName(name)}${THEME_FILE_EXT}`,
        };
      } finally {
        await fh.close();
      }
    } finally {
      rmSync(out.path, { force: true });
    }
  }
  if (cmd?.action === 'import') {
    const ref = cmd.file;
    if (!ref || typeof ref.$blob !== 'string')
      return { ok: false, error: 'not_a_theme' };
    const st = await peer.blobs.ensure(ref.$blob);
    return {
      ok: true,
      ...(await unpackTheme(cmd.projectId, {
        size: st.size,
        read: (offset, length) => peer.blobs.read(ref.$blob, offset, length),
      })),
    };
  }
  return { ok: false, error: 'failed', message: 'unknown action' };
}

class ThemeFileError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

function failure(e: unknown): ThemeFileReply {
  if (e instanceof ThemeFileError) return { ok: false, error: e.code };
  if (e instanceof BlobError && e.reason === 'too_large')
    return { ok: false, error: 'too_large', message: e.message };
  return {
    ok: false,
    error: 'failed',
    message: e instanceof Error ? e.message : String(e),
  };
}

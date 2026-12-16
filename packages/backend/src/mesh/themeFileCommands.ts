/**
 * `theme_file` requests (control channel) that our tabs send: pack a theme
 * file, or read one into a project (themes plan phase 6). A theme file is a
 * zip: `theme.json` (@vspark/shared/looks `ThemeFile`) and the files its
 * image values use under `files/`. It travels as a mesh blob both ways, like
 * the project archive (projectArchiveCommands.ts).
 *
 * The tab gathers the theme (its looks, presets, the asset ids its image
 * values use) and, on import, applies what comes back — the theme logic
 * (update in place, ids, elements using its looks) lives in the editor.
 * Here: the zip, and the files written to (or found in) the project's assets.
 */
import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { BlobError, type Collection, type MeshPeer } from '@vspark/mesh';
import type {
  BlobRefValue,
  ThemeFileCommand,
  ThemeFileReply,
} from '@vspark/shared/types';
import { THEME_FILE_EXT, THEME_FILE_FORMAT } from '@vspark/shared/looks';
import { getDb } from '../db/index.js';
import { materializeAsset, resolveAbsPath } from '../presets/assets.js';

export const THEME_FILE_RTYPE = 'theme_file';
export const THEME_MIME = 'application/vnd.vspark.theme+zip';
/** Theme files are read whole; bigger is not a theme. */
const MAX_THEME_BYTES = 64 * 1024 * 1024;
const TTL_MS = 30 * 60 * 1000;

let _commands: Collection<{ id: string } & Record<string, unknown>> | null =
  null;

export function initMeshThemeFiles(peer: MeshPeer): void {
  if (_commands) return;
  _commands = peer.collection(THEME_FILE_RTYPE);
  peer.grants.grant({
    grantee: peer.id,
    entityRtype: THEME_FILE_RTYPE,
    entityId: '*',
    includeDescendants: false,
    pathPrefix: '',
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

/** The zip of a theme: `theme.json` and its files. Exported for tests. */
export function packTheme(
  projectId: string,
  theme: Record<string, unknown>,
  assetIds: readonly string[]
): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  const files: { id: string; name: string; mime: string; path: string }[] = [];
  const db = getDb();
  for (const id of new Set(assetIds)) {
    const row = db
      .prepare(
        'SELECT original_name, stored_path, mime_type FROM asset_files WHERE id = ? AND project_id = ?'
      )
      .get(id, projectId) as
      | { original_name: string; stored_path: string; mime_type: string }
      | undefined;
    if (!row) continue;
    let data: Buffer;
    try {
      data = readFileSync(resolveAbsPath(row.stored_path));
    } catch {
      continue; // a missing file: the value stays, without its image
    }
    const path = `files/${id}/${safeName(row.original_name)}`;
    entries[path] = new Uint8Array(data);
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
  for (const a of presetAssets(theme)) {
    if (a.dataBase64 || !a.sha256 || !a.originalPath) continue;
    const path = `files/presets/${safeName(a.sha256)}`;
    if (entries[path]) continue;
    try {
      entries[path] = new Uint8Array(readFileSync(a.originalPath));
    } catch {
      continue; // missing: placing the preset reports it
    }
    presetFiles.push({
      sha256: a.sha256,
      name: a.name ?? 'file',
      mime: a.mime ?? '',
      path,
    });
  }
  const json = { ...theme, format: THEME_FILE_FORMAT, files, presetFiles };
  entries['theme.json'] = strToU8(JSON.stringify(json, null, 2));
  return zipSync(entries, { level: 6 });
}

/** Read a theme zip into a project: its `theme.json`, and each file as an
 *  asset of the project (an identical one already there is reused). */
export function unpackTheme(
  projectId: string,
  zip: Uint8Array
): { theme: Record<string, unknown>; assets: Record<string, string> } {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(zip);
  } catch {
    throw new ThemeFileError('not_a_theme');
  }
  const raw = entries['theme.json'];
  if (!raw) throw new ThemeFileError('not_a_theme');
  let theme: Record<string, unknown>;
  try {
    theme = JSON.parse(strFromU8(raw)) as Record<string, unknown>;
  } catch {
    throw new ThemeFileError('not_a_theme');
  }
  if (theme.format !== THEME_FILE_FORMAT)
    throw new ThemeFileError('not_a_theme');
  const assets: Record<string, string> = {};
  const files = Array.isArray(theme.files) ? theme.files : [];
  for (const f of files as {
    id?: unknown;
    name?: unknown;
    mime?: unknown;
    path?: unknown;
  }[]) {
    if (typeof f.id !== 'string' || typeof f.path !== 'string') continue;
    const data = entries[f.path];
    if (!data) continue;
    const { assetFileId } = materializeAsset(
      projectId,
      typeof f.name === 'string' ? safeName(f.name) : 'file',
      typeof f.mime === 'string' ? f.mime : '',
      Buffer.from(data).toString('base64')
    );
    assets[f.id] = assetFileId;
  }
  const presetFiles = Array.isArray(theme.presetFiles) ? theme.presetFiles : [];
  for (const f of presetFiles as {
    name?: unknown;
    mime?: unknown;
    path?: unknown;
  }[]) {
    if (typeof f.path !== 'string') continue;
    const data = entries[f.path];
    if (!data) continue;
    materializeAsset(
      projectId,
      typeof f.name === 'string' ? safeName(f.name) : 'file',
      typeof f.mime === 'string' ? f.mime : '',
      Buffer.from(data).toString('base64')
    );
  }
  delete theme.presetFiles;
  return { theme, assets };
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
    const zip = packTheme(cmd.projectId, cmd.theme ?? {}, cmd.assetIds ?? []);
    const ref = await peer.blobs.putStream(
      {
        size: zip.length,
        read: async (offset, length) => zip.subarray(offset, offset + length),
      },
      THEME_MIME,
      { ttlMs: TTL_MS }
    );
    const name = typeof cmd.theme?.name === 'string' ? cmd.theme.name : 'theme';
    return {
      ok: true,
      file: ref as BlobRefValue,
      filename: `${safeName(name)}${THEME_FILE_EXT}`,
    };
  }
  if (cmd?.action === 'import') {
    const ref = cmd.file;
    if (!ref || typeof ref.$blob !== 'string')
      return { ok: false, error: 'not_a_theme' };
    const st = await peer.blobs.ensure(ref.$blob);
    if (st.size > MAX_THEME_BYTES) return { ok: false, error: 'too_large' };
    const zip = await peer.blobs.read(ref.$blob, 0, st.size);
    return { ok: true, ...unpackTheme(cmd.projectId, zip) };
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

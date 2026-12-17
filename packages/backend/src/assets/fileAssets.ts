/**
 * Project files made from files on disk: a copy of an asset (theme assets,
 * plan dev-notes/plans/theme-assets.md), and a file read from a theme file's
 * staging folder. A Live2D model is a folder (`live2d/<dir>/…`) registered as
 * its `*.model3.json`; it is copied as a whole.
 *
 * Copying and registering happen in one tick, so the uploads-folder scan
 * never sees a written file without its row.
 */
import { createHash, randomUUID } from 'node:crypto';
import {
  createReadStream,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  unlinkSync,
} from 'node:fs';
import { basename, extname, join } from 'node:path';
import { getDb } from '../db/index.js';
import {
  LIVE2D_MODEL_MIME,
  LIVE2D_SUBFOLDER,
  MIME_BY_EXT,
  SUBFOLDER_BY_EXT,
  UPLOADS_DIR,
  allocateFilename,
  sanitizeStem,
} from '../routes/shared.js';
import { extractVrmMetadata } from '../vrm/metadata.js';
import { assetDoc, putAsset, removeAsset, setAssetMtime } from './store.js';
import { resolveAbsPath } from '../presets/assets.js';

/** SHA-256 of a file, read in chunks (models can be large). */
export async function hashFileStreamed(absPath: string): Promise<string> {
  const h = createHash('sha256');
  for await (const chunk of createReadStream(absPath, {
    highWaterMark: 1 << 20,
  }))
    h.update(chunk as Buffer);
  return h.digest('hex');
}

export const isLive2dMime = (mime: string) => mime === LIVE2D_MODEL_MIME;

/** A Live2D asset's folder (absolute) and its model file's path inside. */
export function live2dFolderOf(
  projectId: string,
  storedPath: string
): { dirAbs: string; dirName: string; manifestRel: string } | null {
  const prefix = `/uploads/${projectId}/${LIVE2D_SUBFOLDER}/`;
  if (!storedPath.startsWith(prefix)) return null;
  const rest = storedPath.slice(prefix.length);
  const slash = rest.indexOf('/');
  if (slash <= 0) return null;
  const dirName = rest.slice(0, slash);
  return {
    dirAbs: join(UPLOADS_DIR, projectId, LIVE2D_SUBFOLDER, dirName),
    dirName,
    manifestRel: rest.slice(slash + 1),
  };
}

/** A free folder name under the project's live2d/ for `stem`. */
function allocateLive2dDir(
  projectId: string,
  stem: string
): { abs: string; name: string } {
  const base = join(UPLOADS_DIR, projectId, LIVE2D_SUBFOLDER);
  mkdirSync(base, { recursive: true });
  const s = sanitizeStem(stem) || 'model';
  let name = s;
  for (let n = 2; existsSync(join(base, name)); n++) name = `${s}_${n}`;
  return { abs: join(base, name), name };
}

function folderSize(abs: string): number {
  let total = 0;
  const walk = (p: string) => {
    const st = statSync(p);
    if (st.isDirectory()) {
      for (const e of readdirSync(p)) walk(join(p, e));
    } else total += st.size;
  };
  walk(abs);
  return total;
}

function metadataFor(absPath: string) {
  const ext = extname(absPath).toLowerCase();
  return ext === '.vrm' || ext === '.glb' || ext === '.gltf'
    ? extractVrmMetadata(absPath)
    : null;
}

export class FileAssetError extends Error {
  constructor(readonly code: 'not_found' | 'missing_file' | 'id_taken') {
    super(code);
  }
}

/** A separate copy of a project file, as a new asset of the same project,
 *  under `id` (new, or one a tab chose — redoing an undone copy brings it
 *  back under the same id). Returns the new asset's id. */
export function copyAsset(
  projectId: string,
  assetId: string,
  id: string = randomUUID()
): string {
  const src = assetDoc(assetId);
  if (!src || src.projectId !== projectId)
    throw new FileAssetError('not_found');
  if (assetDoc(id)) throw new FileAssetError('id_taken');
  if (isLive2dMime(src.mimeType)) {
    const f = live2dFolderOf(projectId, src.storedPath);
    if (!f || !existsSync(f.dirAbs)) throw new FileAssetError('missing_file');
    const dest = allocateLive2dDir(projectId, f.dirName);
    cpSync(f.dirAbs, dest.abs, { recursive: true });
    putAsset({
      id,
      projectId,
      originalName: src.originalName,
      storedPath: `/uploads/${projectId}/${LIVE2D_SUBFOLDER}/${dest.name}/${f.manifestRel}`,
      mimeType: src.mimeType,
      size: src.size,
      hash: src.hash,
    });
    return id;
  }
  const abs = resolveAbsPath(src.storedPath);
  if (!existsSync(abs)) throw new FileAssetError('missing_file');
  const ext =
    extname(src.originalName).toLowerCase() || extname(abs).toLowerCase();
  const sub = SUBFOLDER_BY_EXT[ext] ?? 'other';
  const dir = join(UPLOADS_DIR, projectId, sub);
  const filename = allocateFilename(dir, src.originalName);
  const destAbs = join(dir, filename);
  copyFileSync(abs, destAbs);
  putAsset({
    id,
    projectId,
    originalName: src.originalName,
    storedPath: `/uploads/${projectId}/${sub}/${filename}`,
    mimeType: src.mimeType,
    size: src.size,
    hash: src.hash,
    metadata: src.metadata ?? null,
  });
  setAssetMtime(id, statSync(destAbs).mtimeMs.toString());
  return id;
}

/** Delete a project file: its row, its file on disk (a Live2D model's whole
 *  folder) and its cached thumbnail. Used to undo a copy, so the copy's own
 *  file goes with it and the uploads-folder scan does not bring it back. */
export function deleteAssetFiles(projectId: string, id: string): void {
  const doc = assetDoc(id);
  if (!doc || doc.projectId !== projectId) return;
  const quiet = (fn: () => void) => {
    try {
      fn();
    } catch {
      /* already gone */
    }
  };
  const folder = isLive2dMime(doc.mimeType)
    ? live2dFolderOf(projectId, doc.storedPath)
    : null;
  if (folder) quiet(() => rmSync(folder.dirAbs, { recursive: true }));
  else quiet(() => unlinkSync(resolveAbsPath(doc.storedPath)));
  quiet(() =>
    unlinkSync(join(UPLOADS_DIR, projectId, 'thumbnails', `${id}.png`))
  );
  removeAsset(id);
}

/** Ids of the project's files with this content hash (and mime, for Live2D:
 *  its hash is the model file's only). */
function sameContent(
  projectId: string,
  hash: string,
  live2d: boolean
): string[] {
  const rows = getDb()
    .prepare(
      'SELECT id, mime_type FROM asset_files WHERE project_id = ? AND hash = ? ORDER BY created_at'
    )
    .all(projectId, hash) as { id: string; mime_type: string }[];
  return rows
    .filter((r) => isLive2dMime(r.mime_type) === live2d)
    .map((r) => r.id);
}

export interface AddOptions {
  /** Whether an identical file already in the project may be used instead
   *  of a new one (default: any may). */
  reuse?: (assetId: string) => boolean;
}

/** A project file from a file on disk (copied in), or an identical one the
 *  project already has. Returns the asset id. */
export async function addAssetFromFile(
  projectId: string,
  file: { name: string; mime: string; abs: string },
  opts: AddOptions = {}
): Promise<string> {
  const hash = await hashFileStreamed(file.abs);
  const reuse = sameContent(projectId, hash, false).find(
    (id) => opts.reuse?.(id) ?? true
  );
  if (reuse) return reuse;
  const name = basename(file.name) || 'file';
  const ext = extname(name).toLowerCase() || '.bin';
  const sub = SUBFOLDER_BY_EXT[ext] ?? 'other';
  const dir = join(UPLOADS_DIR, projectId, sub);
  const filename = allocateFilename(dir, name);
  const destAbs = join(dir, filename);
  copyFileSync(file.abs, destAbs);
  const id = randomUUID();
  putAsset({
    id,
    projectId,
    originalName: name,
    storedPath: `/uploads/${projectId}/${sub}/${filename}`,
    mimeType: file.mime || MIME_BY_EXT[ext] || 'application/octet-stream',
    size: statSync(destAbs).size,
    hash,
    metadata: metadataFor(destAbs),
  });
  setAssetMtime(id, statSync(destAbs).mtimeMs.toString());
  return id;
}

/** A Live2D model from a folder on disk (copied in whole), or an identical
 *  one the project already has. Returns the asset id. */
export async function addLive2dFromFolder(
  projectId: string,
  folder: { abs: string; name: string; manifestRel: string },
  opts: AddOptions = {}
): Promise<string> {
  const hash = await hashFileStreamed(join(folder.abs, folder.manifestRel));
  const reuse = sameContent(projectId, hash, true).find(
    (id) => opts.reuse?.(id) ?? true
  );
  if (reuse) return reuse;
  const dest = allocateLive2dDir(projectId, folder.name);
  cpSync(folder.abs, dest.abs, { recursive: true });
  const id = randomUUID();
  putAsset({
    id,
    projectId,
    originalName: basename(folder.manifestRel),
    storedPath: `/uploads/${projectId}/${LIVE2D_SUBFOLDER}/${dest.name}/${folder.manifestRel}`,
    mimeType: LIVE2D_MODEL_MIME,
    size: folderSize(dest.abs),
    hash,
  });
  return id;
}

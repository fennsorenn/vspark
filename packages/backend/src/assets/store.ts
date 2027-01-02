/**
 * A project's files as mesh documents (`asset_file`, @vspark/shared/models).
 *
 * Every writer of the `asset_files` table goes through here: the document is
 * written to the mesh collection, whose persistence tap stores the row
 * (sync/resources.ts), so every open page — editor, viewers, output windows,
 * the audio page — sees a new, changed or removed file at once. Before, pages
 * loaded the list once over REST and missed files added later (an alert's
 * sound uploaded after the audio page opened never played).
 *
 * Without a mesh (scripts, a test without one) the row is written directly.
 *
 * `file_mtime` is not part of the document: it is the uploads-folder scan's
 * freshness gate (routes/shared.ts), set with `setAssetMtime`.
 */
import type { AssetFile, VrmAssetMetadata } from '@vspark/shared';
import { getDb } from '../db/index.js';
import { getMeshCollection } from '../mesh/index.js';
import { getResource } from '../sync/registry.js';
import { putRow, rowOf } from '../mesh/stored.js';

/** A file as the routes and the importers use it: its document with the
 *  project it is in (the shared `AssetFile`). */
export type AssetDoc = AssetFile;

/** The fields a new file needs; the rest get defaults. */
export interface NewAsset {
  id: string;
  projectId: string;
  originalName: string;
  storedPath: string;
  mimeType: string;
  size: number;
  hash: string;
  metadata?: VrmAssetMetadata | null;
  isDeduplicated?: boolean;
  createdAt?: string;
}

const OPTS = { undo: false } as const;
const col = () => getMeshCollection('asset_file');
const resource = () => getResource('asset_file');

/** The current document of a file, if there is one. */
export function assetDoc(id: string): AssetDoc | undefined {
  const fromMesh = col()?.get(id);
  if (fromMesh) return rowOf<AssetDoc>('asset_file', fromMesh);
  return resource()?.load?.(id) as AssetDoc | undefined;
}

/** Add a file (or replace its document). */
export function putAsset(a: NewAsset): AssetDoc {
  const doc: AssetDoc = {
    id: a.id,
    projectId: a.projectId,
    originalName: a.originalName,
    storedPath: a.storedPath,
    mimeType: a.mimeType || 'application/octet-stream',
    size: a.size,
    hash: a.hash,
    isDeduplicated: a.isDeduplicated ?? false,
    createdAt: a.createdAt ?? new Date().toISOString(),
    metadata: a.metadata ?? null,
    missing: false,
  };
  const c = col();
  if (c) putRow(c, doc, OPTS);
  else resource()?.save?.(doc as unknown as Record<string, unknown>);
  return doc;
}

/** Change some fields of a file's document. No-op for an unknown file. */
export function updateAsset(
  id: string,
  fields: Partial<Omit<AssetDoc, 'id' | 'projectId'>>
): void {
  const cur = assetDoc(id);
  if (!cur) return;
  const next = { ...cur, ...fields };
  const c = col();
  // Whole fields, not a merge-patch: new metadata replaces the old object.
  if (c)
    for (const [k, v] of Object.entries(fields)) c.set(id, k, v ?? null, OPTS);
  else resource()?.save?.(next as unknown as Record<string, unknown>);
}

/** Remove a file's document (and row). The file on disk is the caller's. */
export function removeAsset(id: string): void {
  const c = col();
  if (c?.get(id)) c.remove(id, OPTS);
  else resource()?.remove?.(id);
}

/** Record the file's modification time for the folder scan. */
export function setAssetMtime(id: string, mtime: string | null): void {
  getDb()
    .prepare('UPDATE asset_files SET file_mtime = ? WHERE id = ?')
    .run(mtime, id);
}

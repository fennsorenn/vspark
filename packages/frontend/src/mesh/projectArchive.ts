/**
 * Project export / import / duplicate from the tab: `project_archive` requests
 * to this tab's server (backend
 * mesh/projectArchiveCommands.ts). The file moves as a streaming mesh blob
 * both ways — mesh principle 7, no REST
 * (dev-notes/plans/project-export-import.md).
 */
import { createSha256, type BlobRef } from '@fennsorenn/mesh';
import type {
  ProjectArchiveCommand,
  ProjectArchiveReply,
} from '@vspark/shared/types';
import { failedOr, requestCommand } from './commands';
import { getMeshHandles } from './peer';

/** MIME of a .vspark file (the backend's ARCHIVE_MIME). */
export const ARCHIVE_MIME = 'application/vnd.vspark.project+zip';
/** Exports of big projects take a while to pack. */
const REQUEST_TIMEOUT_MS = 30 * 60 * 1000;
/** A picked file stays offered to the server this long. */
const UPLOAD_TTL_MS = 30 * 60 * 1000;
const HASH_BLOCK = 4 * 1024 * 1024;

async function send(cmd: ProjectArchiveCommand): Promise<ProjectArchiveReply> {
  const out = await requestCommand<ProjectArchiveReply>(
    'project_archive',
    cmd,
    REQUEST_TIMEOUT_MS
  );
  if ('error' in out) return { ok: false, error: failedOr(out.error) };
  return { ...out.reply, ok: out.reply.ok === true };
}

export interface ExportedFile {
  blob: Blob;
  filename: string;
}

/** Ask the server for the archive, then fetch it into this tab. */
export async function exportProjectFile(
  projectId: string,
  opts: { data: boolean; assets: boolean; secrets: boolean },
  onProgress?: (phase: 'packing' | 'downloading', fraction: number) => void
): Promise<ExportedFile | ProjectArchiveReply> {
  onProgress?.('packing', 0);
  const reply = await send({ action: 'export', projectId, ...opts });
  if (!reply.ok || !reply.file)
    return reply.ok ? { ok: false, error: 'failed' } : reply;
  const handles = getMeshHandles();
  if (!handles) return { ok: false, error: 'offline' };
  const ref = reply.file as BlobRef;
  await handles.peer.blobs.ensure(ref, {
    onProgress: (got, size) =>
      onProgress?.('downloading', size ? got / size : 1),
  });
  const blob = handles.blobStore.blobOf(ref.$blob);
  if (!blob) return { ok: false, error: 'failed' };
  return { blob, filename: reply.filename ?? 'project.vspark' };
}

/** Offer a picked file to the server as a blob (hashed here, not copied). */
export async function offerFile(
  file: Blob,
  onProgress?: (fraction: number) => void
): Promise<BlobRef | null> {
  const handles = getMeshHandles();
  if (!handles) return null;
  const h = createSha256();
  for (let off = 0; off < file.size; off += HASH_BLOCK) {
    const part = new Uint8Array(
      await file.slice(off, off + HASH_BLOCK).arrayBuffer()
    );
    h.update(part);
    onProgress?.(Math.min(1, (off + part.length) / file.size));
  }
  const hash = h.digestHex();
  handles.blobStore.putBlob(hash, file, ARCHIVE_MIME, UPLOAD_TTL_MS);
  return { $blob: hash, mime: ARCHIVE_MIME, size: file.size };
}

/** Import an offered file; an asset pack needs `targetProjectId`. */
export function importProjectFile(
  file: BlobRef,
  targetProjectId?: string
): Promise<ProjectArchiveReply> {
  return send({ action: 'import', file, targetProjectId });
}

/** Copy a project next to itself on the server (data, asset files and
 *  logins); the copy, named `name`, starts inactive. The server makes and
 *  reads the archive itself, so nothing is downloaded here. */
export function duplicateProject(
  projectId: string,
  name: string
): Promise<ProjectArchiveReply> {
  return send({ action: 'duplicate', projectId, name });
}

/** Save a Blob as a download. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

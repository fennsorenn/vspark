/**
 * `project_archive` requests (control channel) that our tabs send: export a
 * project to a `.vspark` file or import one. The file travels as a mesh blob
 * both ways (mesh principle 7 — no REST; streaming blobs carry files of any
 * size up to the blob cap). Zips are made and read in projectArchive/.
 *
 * Export: the archive is written to a temp file, put into the blob store and
 * the reply carries its reference; the reply grants the tab access to it.
 * Import: the request carries the tab's reference; we fetch it into our store
 * (streamed to disk) and read it from there.
 * Duplicate: the whole project (data, asset files and logins — the copy stays
 * on this machine) is exported to a temp file and imported from it, so the
 * file never goes through the tab. The copy arrives switched off, like an
 * import, so it doesn't compete with the original for ports and accounts.
 */
import { open } from 'node:fs/promises';
import { rmSync } from 'node:fs';
import { BlobError, type Collection, type MeshPeer } from '@fennsorenn/mesh';
import type {
  BlobRefValue,
  ProjectArchiveCommand,
  ProjectArchiveReply,
} from '@vspark/shared/types';
import {
  ARCHIVE_MIME,
  ArchiveError,
  exportProject,
  importArchive,
} from '../projectArchive/archive.js';
import { getDb } from '../db/index.js';

export const PROJECT_ARCHIVE_RTYPE = 'project_archive';
/** An export stays fetchable this long. */
const EXPORT_TTL_MS = 30 * 60 * 1000;

let _commands: Collection<{ id: string } & Record<string, unknown>> | null =
  null;

export function initMeshProjectArchive(peer: MeshPeer): void {
  if (_commands) return;
  _commands = peer.collection(PROJECT_ARCHIVE_RTYPE);
  // Our tabs may send requests (a request is a write on the control channel).
  peer.grants.grant({
    id: 'tabs:' + PROJECT_ARCHIVE_RTYPE,
    grantee: peer.id,
    root: { rtype: 'home', id: peer.id },
    types: [PROJECT_ARCHIVE_RTYPE],
    rights: { read: true, create: true, update: true },
  });
  const commands = _commands;
  commands.observe('**', (change) => {
    if (!change.request) return;
    const cmd = change.doc as unknown as ProjectArchiveCommand | undefined;
    void runCommand(peer, cmd)
      .catch((e: unknown) => failure(e))
      .then((reply) => commands.reply(change, { id: change.id, ...reply }));
  });
}

export function resetMeshProjectArchive(): void {
  _commands = null;
}

export async function runCommand(
  peer: MeshPeer,
  cmd: ProjectArchiveCommand | undefined
): Promise<ProjectArchiveReply> {
  if (cmd?.action === 'export') {
    const out = await exportProject(cmd.projectId, {
      data: cmd.data === true,
      assets: cmd.assets === true,
      secrets: cmd.secrets === true,
    });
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
          ARCHIVE_MIME,
          { ttlMs: EXPORT_TTL_MS }
        );
        return { ok: true, file: ref as BlobRefValue, filename: out.filename };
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
      return { ok: false, error: 'not_an_archive' };
    const st = await peer.blobs.ensure(ref.$blob);
    const res = await importArchive(
      {
        size: st.size,
        read: (offset, length) => peer.blobs.read(ref.$blob, offset, length),
      },
      { targetProjectId: cmd.targetProjectId }
    );
    return { ok: true, ...res };
  }
  if (cmd?.action === 'duplicate') return duplicate(cmd.projectId, cmd.name);
  return { ok: false, error: 'failed', message: 'unknown action' };
}

async function duplicate(
  projectId: string,
  name: string | undefined
): Promise<ProjectArchiveReply> {
  const out = await exportProject(projectId, {
    data: true,
    assets: true,
    secrets: true,
  });
  try {
    const fh = await open(out.path, 'r');
    try {
      const res = await importArchive(
        {
          size: out.size,
          read: async (offset, length) => {
            const buf = new Uint8Array(length);
            const { bytesRead } = await fh.read(buf, 0, length, offset);
            return buf.subarray(0, bytesRead);
          },
        },
        { projectName: name?.trim() || defaultCopyName(projectId) }
      );
      return { ok: true, ...res };
    } finally {
      await fh.close();
    }
  } finally {
    rmSync(out.path, { force: true });
  }
}

/** "<name> (copy)", for a request that names no copy (the tab sends its own,
 *  localized). The export above has already refused a missing project. */
function defaultCopyName(projectId: string): string {
  const row = getDb()
    .prepare('SELECT name FROM projects WHERE id = ?')
    .get(projectId) as { name: string } | undefined;
  return `${row?.name ?? ''} (copy)`;
}

function failure(e: unknown): ProjectArchiveReply {
  if (e instanceof ArchiveError)
    return { ok: false, error: e.code, message: e.message };
  if (e instanceof BlobError && e.reason === 'too_large')
    return { ok: false, error: 'too_large', message: e.message };
  return {
    ok: false,
    error: 'failed',
    message: e instanceof Error ? e.message : String(e),
  };
}

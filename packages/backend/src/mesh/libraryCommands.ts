/**
 * `library_command` requests (control channel) that our tabs send for the
 * file and preset library (plan: dev-notes/plans/theme-assets.md):
 *
 *   copy_asset     a separate copy of a project file — a Live2D model's whole
 *                  folder too — as a new asset (copied into another theme)
 *   copy_assets    several copies at once, under ids the tab chose (so a redo
 *                  brings them back under the same ids); all or nothing
 *   delete_assets  delete files with their files on disk (undoing a copy)
 *   create_preset  a project preset from a payload (a theme preset moved out
 *                  of its theme, or kept when its theme is deleted)
 *
 * Asset rows are written by the server only (assets/store.ts); project
 * presets live in the `presets` table. Mesh principle: no new REST routes.
 */
import { randomUUID } from 'node:crypto';
import type { Collection, MeshPeer } from '@vspark/mesh';
import type { LibraryCommand, LibraryReply } from '@vspark/shared/types';
import { getDb } from '../db/index.js';
import {
  FileAssetError,
  copyAsset,
  deleteAssetFiles,
} from '../assets/fileAssets.js';

export const LIBRARY_RTYPE = 'library_command';

let _commands: Collection<{ id: string } & Record<string, unknown>> | null =
  null;

export function initMeshLibrary(peer: MeshPeer): void {
  if (_commands) return;
  _commands = peer.collection(LIBRARY_RTYPE);
  peer.grants.grant({
    id: 'tabs:' + LIBRARY_RTYPE,
    grantee: peer.id,
    root: { rtype: 'home', id: peer.id },
    types: [LIBRARY_RTYPE],
    rights: { read: true, create: true, update: true },
  });
  const commands = _commands;
  commands.observe('**', (change) => {
    if (!change.request) return;
    const cmd = change.doc as unknown as LibraryCommand | undefined;
    commands.reply(change, { id: change.id, ...runLibraryCommand(cmd) });
  });
}

export function resetMeshLibrary(): void {
  _commands = null;
}

const ownProject = (id: unknown) =>
  typeof id === 'string' &&
  !!getDb()
    .prepare('SELECT 1 FROM projects WHERE id = ? AND owner_peer_id IS NULL')
    .get(id);

export function runLibraryCommand(
  cmd: LibraryCommand | undefined
): LibraryReply {
  try {
    return run(cmd);
  } catch (e) {
    return failure(e);
  }
}

function run(cmd: LibraryCommand | undefined): LibraryReply {
  if (!cmd || !ownProject(cmd.projectId))
    return { ok: false, error: 'not_found' };
  if (cmd.action === 'copy_asset') {
    if (typeof cmd.assetId !== 'string')
      return { ok: false, error: 'not_found' };
    return { ok: true, newId: copyAsset(cmd.projectId, cmd.assetId) };
  }
  if (cmd.action === 'copy_assets') {
    const copies = Array.isArray(cmd.copies) ? cmd.copies : null;
    if (
      !copies ||
      !copies.every(
        (c) =>
          c && typeof c.from === 'string' && typeof c.id === 'string' && c.id
      )
    )
      return { ok: false, error: 'failed', message: 'invalid copies' };
    const made: string[] = [];
    try {
      for (const c of copies) made.push(copyAsset(cmd.projectId, c.from, c.id));
    } catch (e) {
      for (const id of made) deleteAssetFiles(cmd.projectId, id);
      throw e;
    }
    return { ok: true, newIds: made };
  }
  if (cmd.action === 'delete_assets') {
    if (!Array.isArray(cmd.assetIds))
      return { ok: false, error: 'failed', message: 'invalid ids' };
    for (const id of cmd.assetIds)
      if (typeof id === 'string') deleteAssetFiles(cmd.projectId, id);
    return { ok: true };
  }
  if (cmd.action === 'create_preset') {
    const { name, description, rootKind, payload } = cmd;
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      (rootKind !== 'scene_node' && rootKind !== 'compose_layer') ||
      !payload ||
      typeof payload !== 'object'
    )
      return { ok: false, error: 'failed', message: 'invalid preset' };
    const id = randomUUID();
    getDb()
      .prepare(
        'INSERT INTO presets (id, project_id, name, description, root_kind, payload) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(
        id,
        cmd.projectId,
        name,
        typeof description === 'string' ? description : '',
        rootKind,
        JSON.stringify(payload)
      );
    return { ok: true, newId: id };
  }
  return { ok: false, error: 'failed', message: 'unknown action' };
}

function failure(e: unknown): LibraryReply {
  if (e instanceof FileAssetError) return { ok: false, error: e.code };
  return {
    ok: false,
    error: 'failed',
    message: e instanceof Error ? e.message : String(e),
  };
}

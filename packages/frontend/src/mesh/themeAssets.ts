/**
 * Theme assets (plan: dev-notes/plans/theme-assets.md): the project files and
 * presets a theme owns, and moving / copying them between themes and the
 * project.
 *
 * A theme lists its files in `Theme.assets` (asset id → true). A file belongs
 * to at most one theme (user decision 2026-12-17): moving it writes the new
 * owner and clears the old one in one batch; if two themes ever list the same
 * file, the first in theme order owns it. Copies are separate files, made by
 * the server (`library_command` copy_assets; undoable through a recorded
 * undo step). Theme presets live in
 * `Theme.presets`; project presets in the project's preset list (REST), and a
 * preset leaving its theme for the project is created there by the server
 * (`library_command` create_preset).
 */
import type { Theme, ThemePreset } from '@vspark/shared/looks';
import type { LibraryCommand, LibraryReply } from '@vspark/shared/types';
import { randomUUID } from '@fennsorenn/mesh';
import { useProjectStore } from '../store/projectStore';
import * as api from '../api/client';
import type { AssetFile } from '../api/client';
import { collectionOf } from './docs';
import { getMeshHandles, meshBatch, meshRecordUndoStep } from './peer';
import { setThemeField, themesNow } from './looks';

/** Where a file or preset lives: a theme's id, or null for the project. */
export type Place = string | null;

const REQUEST_TIMEOUT_MS = 2 * 60 * 1000;
let seq = 0;

export async function sendLibrary(cmd: LibraryCommand): Promise<LibraryReply> {
  const handles = getMeshHandles();
  if (!handles) return { ok: false, error: 'offline' };
  const id = `lib-${Date.now().toString(36)}-${(seq++).toString(36)}`;
  const out = await collectionOf<{ id: string }>('library_command').request(
    id,
    { id, ...cmd },
    { to: handles.serverPeerId, timeoutMs: REQUEST_TIMEOUT_MS }
  );
  if (out.status !== 'replied')
    return {
      ok: false,
      error: out.status === 'error' ? (out.reason ?? 'failed') : 'failed',
    };
  const reply = (out.data ?? {}) as LibraryReply;
  return { ...reply, ok: reply.ok === true };
}

// ── Files ───────────────────────────────────────────────────────────────────

/** Asset id → the theme that owns it (the first in theme order). */
export function assetOwners(themes: readonly Theme[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const t of themes)
    for (const [id, v] of Object.entries(t.assets ?? {}))
      if (v === true && !out.has(id)) out.set(id, t.id);
  return out;
}

export interface Section<T> {
  /** The theme, or null: the project's own section. */
  theme: Theme | null;
  items: T[];
}

/** Items grouped by owner: one section per theme that has some (in theme
 *  order) — and always for `keep` (the theme open in the editor, a drop
 *  target) — then the project's section. */
export function sectionsOf<T>(
  items: readonly T[],
  ownerOf: (item: T) => string | undefined,
  themes: readonly Theme[],
  keep: string | null = null
): Section<T>[] {
  const byTheme = new Map<string, T[]>();
  const rest: T[] = [];
  for (const it of items) {
    const o = ownerOf(it);
    if (o && themes.some((t) => t.id === o)) {
      const l = byTheme.get(o) ?? [];
      l.push(it);
      byTheme.set(o, l);
    } else rest.push(it);
  }
  const out: Section<T>[] = [];
  for (const t of themes) {
    const l = byTheme.get(t.id);
    if (l || t.id === keep) out.push({ theme: t, items: l ?? [] });
  }
  out.push({ theme: null, items: rest });
  return out;
}

/** Files grouped for a picker (a dropdown or suggestion list): the files of
 *  no theme first, then one group per theme that has some, in theme order
 *  (user decision 2026-12-17 — the Assets dock puts themes first). */
export function pickerGroups<T extends { id: string }>(
  items: readonly T[],
  themes: readonly Theme[]
): Section<T>[] {
  const owners = assetOwners(themes);
  const sections = sectionsOf(items, (it) => owners.get(it.id), themes);
  const own = sections.pop()!;
  return [own, ...sections];
}

/** Move files to a theme (or to the project: `to` null), as one undo step. */
export function moveAssets(assetIds: readonly string[], to: Place): void {
  const themes = themesNow();
  meshBatch(() => {
    for (const id of assetIds) {
      for (const t of themes)
        if (t.id !== to && t.assets?.[id])
          setThemeField(t.id, `assets.${id}`, null);
      if (to && !themes.find((t) => t.id === to)?.assets?.[id])
        setThemeField(to, `assets.${id}`, true);
    }
  });
}

export const moveAsset = (assetId: string, to: Place): void =>
  moveAssets([assetId], to);

/** Separate copies of files, placed in a theme (or the project), as one
 *  undo step (user decision 2026-12-17): undo deletes the copies on the
 *  server, redo copies again under the same ids. Returns the copies' ids. */
export async function copyAssets(
  assetIds: readonly string[],
  to: Place
): Promise<string[]> {
  const projectId = useProjectStore.getState().projectId;
  if (!projectId) throw new Error('no project');
  const copies = assetIds.map((from) => ({ from, id: randomUUID() }));
  const ids = copies.map((c) => c.id);
  const copy = () => sendLibrary({ action: 'copy_assets', projectId, copies });
  const reply = await copy();
  if (!reply.ok) throw new Error(reply.message ?? reply.error);
  meshBatch(() => {
    meshRecordUndoStep({
      undo: () =>
        void sendLibrary({ action: 'delete_assets', projectId, assetIds: ids }),
      redo: () =>
        void copy().then((r) => {
          if (!r.ok) console.warn('[themeAssets] redo copy failed', r);
        }),
    });
    if (to) for (const id of ids) setThemeField(to, `assets.${id}`, true);
  });
  return ids;
}

/** One file copied (see `copyAssets`). Returns the copy's id. */
export async function copyAsset(assetId: string, to: Place): Promise<string> {
  return (await copyAssets([assetId], to))[0];
}

/** Delete files with their files on disk (a Live2D model's whole folder).
 *  Not undoable (user decision 2026-12-17: deleting asks first instead). */
export async function deleteAssets(assetIds: readonly string[]): Promise<void> {
  const projectId = useProjectStore.getState().projectId;
  if (!projectId) throw new Error('no project');
  const reply = await sendLibrary({
    action: 'delete_assets',
    projectId,
    assetIds: [...assetIds],
  });
  if (!reply.ok) throw new Error(reply.message ?? reply.error);
}

// ── Presets ─────────────────────────────────────────────────────────────────

/** Where a dragged preset comes from. */
export type PresetSource =
  | { kind: 'project'; id: string }
  | { kind: 'theme'; themeId: string; key: string };

/** Move (or copy) a preset to a theme or the project. A project preset moved
 *  away is deleted from the project's list. Resolves once done. */
export async function placePreset(
  from: PresetSource,
  to: Place,
  copy: boolean
): Promise<void> {
  if (from.kind === 'theme' && from.themeId === to && !copy) return;
  if (from.kind === 'project' && to === null && !copy) return;
  const preset = await presetOf(from);
  if (!preset) return;
  if (to) setThemeField(to, `presets.${randomUUID()}`, preset);
  else {
    const projectId = useProjectStore.getState().projectId;
    if (!projectId) throw new Error('no project');
    const reply = await sendLibrary({
      action: 'create_preset',
      projectId,
      name: preset.name,
      description: preset.description,
      rootKind: preset.rootKind,
      payload: preset.payload,
    });
    if (!reply.ok) throw new Error(reply.message ?? reply.error);
  }
  if (copy) return;
  if (from.kind === 'theme')
    setThemeField(from.themeId, `presets.${from.key}`, null);
  else await api.deletePreset(from.id);
}

async function presetOf(from: PresetSource): Promise<ThemePreset | null> {
  if (from.kind === 'theme')
    return (
      themesNow().find((t) => t.id === from.themeId)?.presets?.[from.key] ??
      null
    );
  const d = await api.getPreset(from.id);
  return {
    name: d.name,
    ...(d.description ? { description: d.description } : {}),
    rootKind: d.rootKind,
    payload: d.payload,
  } as ThemePreset;
}

// ── Uses ────────────────────────────────────────────────────────────────────

/** Documents that may name a file (by id or path). */
const USING_RTYPES = [
  'scene_node',
  'compose_layer',
  'behavior',
  'logic',
  'track_clip',
  'camera_effect',
  'action',
  'look',
  'theme',
];

export interface AssetUse {
  rtype: string;
  id: string;
  name: string;
}

/** The project's documents that still use `asset` — searched by its id and
 *  its path anywhere in them. A theme's own list of files does not count,
 *  nor does the theme `except` (one about to be deleted). */
export function assetUses(
  asset: Pick<AssetFile, 'id' | 'url'>,
  except: string | null = null
): AssetUse[] {
  const out: AssetUse[] = [];
  for (const rtype of USING_RTYPES) {
    let docs: Record<string, unknown>[] = [];
    try {
      docs = collectionOf<Record<string, unknown>>(rtype).all();
    } catch {
      continue;
    }
    for (const d of docs) {
      if (rtype === 'theme' && d.id === except) continue;
      const text = JSON.stringify(
        rtype === 'theme' ? { ...d, assets: null } : d
      );
      if (text.includes(asset.id) || (asset.url && text.includes(asset.url)))
        out.push({
          rtype,
          id: String(d.id),
          name: typeof d.name === 'string' && d.name ? d.name : String(d.id),
        });
    }
  }
  return out;
}

// ── Deleting a theme ────────────────────────────────────────────────────────

/** What a theme owns: its files (those the project still has) and presets. */
export function themeContents(
  theme: Theme,
  assets: readonly AssetFile[]
): { assets: AssetFile[]; presets: [string, ThemePreset][] } {
  const owners = assetOwners(themesNow());
  return {
    assets: assets.filter((a) => owners.get(a.id) === theme.id),
    presets: Object.entries(theme.presets ?? {}).filter(
      (e): e is [string, ThemePreset] => !!e[1]
    ),
  };
}

export type ThemeContents = ReturnType<typeof themeContents>;

/** After a theme was removed: keep what it owned in the project (its files
 *  simply have no theme any more; its presets become project presets), or
 *  delete its files. `contents` is taken before the removal. */
export async function releaseThemeContents(
  contents: ThemeContents,
  choice: 'keep' | 'delete'
): Promise<void> {
  if (choice === 'delete') {
    for (const a of contents.assets) await api.deleteAsset(a.id);
    return;
  }
  const projectId = useProjectStore.getState().projectId;
  if (!projectId) return;
  for (const [, p] of contents.presets) {
    const reply = await sendLibrary({
      action: 'create_preset',
      projectId,
      name: p.name,
      description: p.description,
      rootKind: p.rootKind,
      payload: p.payload,
    });
    if (!reply.ok) throw new Error(reply.message ?? reply.error);
  }
}

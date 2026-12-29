/**
 * Theme files from the tab (themes plan phase 6): `theme_file` requests on
 * the control channel, addressed to this tab's server (backend
 * mesh/themeFileCommands.ts) — it packs and unpacks the zip and its files;
 * which theme goes in, and what an imported one changes, is decided here.
 *
 * Identity: a theme file carries the theme's `sourceId` (an exported theme's
 * is its id there) and a version; its looks carry theirs. Reading a file
 * whose theme the project already has updates that theme in place — same
 * ids, so elements using its looks follow — instead of adding a second one.
 */
import type { BlobRef } from '@fennsorenn/mesh';
import {
  THEME_FILE_EXT,
  type Look,
  type LookFrame,
  type Theme,
  type ThemeFile,
  type ThemePreset,
  type VarDecl,
  type VarDecls,
  upgradeThemeFile,
} from '@vspark/shared/looks';
import type { ThemeFileCommand, ThemeFileReply } from '@vspark/shared/types';
import { randomUUID } from '@fennsorenn/mesh';
import { useProjectStore } from '../store/projectStore';
import { collectionOf } from './docs';
import { getMeshHandles, meshBatch } from './peer';
import { offerFile, saveBlob } from './projectArchive';
import {
  createLook,
  createTheme,
  looksNow,
  patchLook,
  setThemeField,
  themesNow,
} from './looks';
import {
  removeLooksWithUses,
  type LookUse,
  type RemoveChoice,
} from './lookActions';

const REQUEST_TIMEOUT_MS = 5 * 60 * 1000;
let seq = 0;

async function send(cmd: ThemeFileCommand): Promise<ThemeFileReply> {
  const handles = getMeshHandles();
  if (!handles) return { ok: false, error: 'offline' };
  const id = `theme-${Date.now().toString(36)}-${(seq++).toString(36)}`;
  const out = await collectionOf<{ id: string }>('theme_file').request(
    id,
    { id, ...cmd },
    { to: handles.serverPeerId, timeoutMs: REQUEST_TIMEOUT_MS }
  );
  if (out.status !== 'replied')
    return {
      ok: false,
      error: out.status === 'error' ? (out.reason ?? 'failed') : 'failed',
    };
  const { id: _id, ...reply } = (out.data ?? {}) as ThemeFileReply & {
    id?: string;
  };
  return { ...reply, ok: reply.ok === true };
}

/** Declarations without removed (null) entries. */
function liveDecls(vars: VarDecls | undefined): Record<string, VarDecl> {
  const out: Record<string, VarDecl> = {};
  for (const [k, d] of Object.entries(vars ?? {})) if (d) out[k] = d;
  return out;
}

/** Asset ids the image values of `vars` use. */
function imageAssets(vars: VarDecls | undefined, into: Set<string>): void {
  for (const d of Object.values(vars ?? {})) {
    if (!d || d.type !== 'image') continue;
    for (const v of [d.default, d.value])
      if (typeof v === 'string' && v) into.add(v);
  }
}

/** `vars` with image values that are file ids replaced by `assets[id]`. */
export function remapImages(
  vars: Record<string, VarDecl>,
  assets: Record<string, string>
): Record<string, VarDecl> {
  const map = (v: VarDecl['default']) =>
    typeof v === 'string' && assets[v] ? assets[v] : v;
  const out: Record<string, VarDecl> = {};
  for (const [k, d] of Object.entries(vars)) {
    if (d.type !== 'image') {
      out[k] = d;
      continue;
    }
    const next: VarDecl = { ...d };
    if (d.default !== undefined) next.default = map(d.default);
    if (d.value !== undefined) next.value = map(d.value);
    out[k] = next;
  }
  return out;
}

/** `value` (a preset payload) with look references — `{ id, … }` objects
 *  whose id is a key of `ids` (a layer's `config.look` / `config.frame`, a
 *  node's `components.text.look`, a widget's look) — pointing at `ids[id]`.
 *  A theme's looks get new ids when it is read into another project, so the
 *  presets it carries name them by source id in the file. */
export function remapLookIds<T>(value: T, ids: ReadonlyMap<string, string>): T {
  if (ids.size === 0) return value;
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== 'object') return v;
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>))
      out[k] =
        k === 'id' && typeof x === 'string' && ids.has(x)
          ? ids.get(x)
          : walk(x);
    return out;
  };
  return walk(value) as T;
}

function remapPresets(
  presets: Record<string, ThemePreset | null> | undefined,
  ids: ReadonlyMap<string, string>
): Record<string, ThemePreset> {
  const out: Record<string, ThemePreset> = {};
  for (const [k, p] of Object.entries(presets ?? {}))
    if (p) out[k] = { ...p, payload: remapLookIds(p.payload, ids) };
  return out;
}

export type ThemeFileBody = Omit<ThemeFile, 'format' | 'files'>;

/** What goes into a theme's file: `theme.json` (less format and files) and
 *  the assets its image values use and it owns. Look ids become their source
 *  ids. */
export function themeFileOf(
  theme: Theme,
  looks: readonly Look[]
): { body: ThemeFileBody; assetIds: string[] } {
  const own = looks
    .filter((l) => l.themeId === theme.id)
    .sort((a, b) => (a.order ?? '').localeCompare(b.order ?? ''));
  const src = (l: Look) => l.sourceId || l.id;
  const srcOf = new Map(own.map((l) => [l.id, src(l)]));
  const assets = new Set<string>();
  imageAssets(theme.vars, assets);
  for (const l of own) imageAssets(l.vars, assets);
  const defaults: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(theme.defaults ?? {}))
    defaults[k] = typeof v === 'string' ? (srcOf.get(v) ?? v) : v;
  const presets = remapPresets(theme.presets, srcOf);
  // The files the theme owns (theme assets plan).
  const owned = Object.entries(theme.assets ?? {})
    .filter(([, v]) => v === true)
    .map(([id]) => id);
  for (const id of owned) assets.add(id);
  return {
    body: {
      sourceId: theme.sourceId || theme.id,
      version: theme.version || '1',
      name: theme.name,
      vars: liveDecls(theme.vars),
      defaults,
      looks: own.map((l) => ({
        sourceId: src(l),
        kind: l.kind,
        name: l.name,
        template: l.template,
        css: l.css,
        vars: liveDecls(l.vars),
        ...(l.order ? { order: l.order } : {}),
        ...(l.frame ? { frame: frameForFile(l.frame, looks) } : {}),
        ...(l.colours ? { colours: setForFile(l.colours, looks) } : {}),
      })),
      presets,
      assets: owned,
    },
    assetIds: [...assets],
  };
}

/** A look's frame in a theme file: the frame look by its source id (a look
 *  of another theme too, found by it while that theme is in the project),
 *  without removed values. */
function frameForFile(f: LookFrame, looks: readonly Look[]): LookFrame {
  const target = f.look ? looks.find((l) => l.id === f.look) : undefined;
  const vars = Object.fromEntries(
    Object.entries(f.vars ?? {}).filter(([, v]) => v !== null)
  );
  return {
    look: target ? target.sourceId || target.id : f.look,
    ...(Object.keys(vars).length ? { vars } : {}),
  };
}

/** A look's colour set in a theme file: the set by its source id. */
function setForFile(id: string, looks: readonly Look[]): string {
  const target = looks.find((l) => l.id === id);
  return target ? target.sourceId || target.id : id;
}

/** A look's frame from a theme file: a frame of the same file by its id in
 *  the project; another one stays a source id (found by it when drawn). An
 *  update writes the values the file drops as removed. */
function frameFromFile(
  f: LookFrame | null | undefined,
  idOf: ReadonlyMap<string, string>,
  prev: LookFrame | null | undefined
): LookFrame | null {
  if (!f) return null;
  const vars = f.vars ?? {};
  return {
    look: f.look ? (idOf.get(f.look) ?? f.look) : null,
    vars: prev?.vars ? withRemoved(vars, prev.vars) : { ...vars },
  };
}

/** Keys of `prev` that `next` lacks become null: a document cannot drop a
 *  key, so a value that is gone is written as removed. */
function withRemoved<T>(
  next: Record<string, T>,
  prev: Record<string, unknown> | undefined
): Record<string, T | null> {
  const out: Record<string, T | null> = { ...next };
  for (const k of Object.keys(prev ?? {})) if (!(k in next)) out[k] = null;
  return out;
}

export interface ThemeImportPlan {
  /** The theme the file updates in place; null: a new theme. */
  existing: Theme | null;
  themeId: string;
  theme: Pick<Theme, 'name' | 'sourceId' | 'version'> & {
    vars: VarDecls;
    defaults: Record<string, string | null>;
    presets: Record<string, ThemePreset | null>;
    assets: Record<string, true | null>;
  };
  looks: {
    id: string;
    create: boolean;
    look: Pick<Look, 'kind' | 'name' | 'template' | 'css' | 'sourceId'> & {
      vars: VarDecls;
      frame: LookFrame | null;
      /** The look's colour set ('' : inherited). */
      colours: string;
    };
  }[];
  /** Looks of the updated theme the file no longer has. */
  removed: string[];
}

/** What reading `file` (its files already in the project as `assets`)
 *  changes: pure, so it can be tested. */
export function planThemeImport(
  fileAsRead: ThemeFileBody,
  assets: Record<string, string>,
  themes: readonly Theme[],
  looks: readonly Look[],
  newId: () => string = randomUUID
): ThemeImportPlan {
  // A file from before colour sets: its colours become a set.
  const file = upgradeThemeFile(fileAsRead);
  const existing =
    themes.find((t) => t.sourceId === file.sourceId) ??
    themes.find((t) => !t.sourceId && t.id === file.sourceId) ??
    null;
  const themeId = existing?.id ?? newId();
  const mine = existing ? looks.filter((l) => l.themeId === existing.id) : [];
  const bySource = new Map(mine.map((l) => [l.sourceId || l.id, l]));
  const fileLooks = [...(file.looks ?? [])].sort((a, b) =>
    (a.order ?? '').localeCompare(b.order ?? '')
  );
  const idOf = new Map<string, string>();
  const planned: ThemeImportPlan['looks'] = [];
  for (const fl of fileLooks) {
    const have = bySource.get(fl.sourceId);
    const id = have?.id ?? newId();
    idOf.set(fl.sourceId, id);
    const vars = remapImages(liveDecls(fl.vars), assets);
    planned.push({
      id,
      create: !have,
      look: {
        kind: fl.kind,
        name: fl.name,
        template: fl.template ?? '',
        css: fl.css ?? '',
        sourceId: fl.sourceId,
        vars: have ? withRemoved(vars, have.vars) : vars,
        frame: null,
        colours: '',
      },
    });
  }
  // Frames point at looks of the same file: map them once every id is known.
  fileLooks.forEach((fl, i) => {
    const have = bySource.get(fl.sourceId);
    planned[i]!.look.frame = frameFromFile(fl.frame, idOf, have?.frame);
    planned[i]!.look.colours = fl.colours
      ? (idOf.get(fl.colours) ?? fl.colours)
      : '';
  });
  const removed = mine
    .filter((l) => !idOf.has(l.sourceId || l.id))
    .map((l) => l.id);
  const defaults: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(file.defaults ?? {}))
    defaults[k] = typeof v === 'string' ? (idOf.get(v) ?? v) : v;
  const vars = remapImages(liveDecls(file.vars), assets);
  const presets = remapPresets(file.presets, idOf);
  // The files the theme owns, by their id in this project.
  const owned: Record<string, true> = {};
  for (const id of file.assets ?? []) if (assets[id]) owned[assets[id]] = true;
  return {
    existing,
    themeId,
    theme: {
      name: file.name,
      sourceId: file.sourceId,
      version: file.version ?? '',
      vars: existing ? withRemoved(vars, existing.vars) : vars,
      defaults: existing ? withRemoved(defaults, existing.defaults) : defaults,
      presets: existing ? withRemoved(presets, existing.presets) : presets,
      assets: existing ? withRemoved(owned, existing.assets) : owned,
    },
    looks: planned,
    removed,
  };
}

export type ThemeFileResult =
  | { ok: true; themeId: string; updated: boolean }
  | { ok: false; error: string; message?: string };

/** From this size on, exporting asks before the file is fetched and saved
 *  (user decision 2026-12-17: warn only when the file is large). */
export const LARGE_THEME_BYTES = 50 * 1024 * 1024;

/** Export a theme: the server packs it, the file is saved as a download. A
 *  file of `LARGE_THEME_BYTES` or more is saved only if `confirmLarge` agrees
 *  (else the result is the error `cancelled`). */
export async function exportTheme(
  themeId: string,
  confirmLarge: (bytes: number) => Promise<boolean> = async () => true
): Promise<ThemeFileResult> {
  const projectId = useProjectStore.getState().projectId;
  const theme = themesNow().find((t) => t.id === themeId);
  if (!projectId || !theme) return { ok: false, error: 'failed' };
  const { body, assetIds } = themeFileOf(theme, looksNow());
  const reply = await send({
    action: 'export',
    projectId,
    theme: body as unknown as Record<string, unknown>,
    assetIds,
  });
  if (!reply.ok || !reply.file)
    return {
      ok: false,
      error: reply.error ?? 'failed',
      message: reply.message,
    };
  const handles = getMeshHandles();
  if (!handles) return { ok: false, error: 'offline' };
  const ref = reply.file as BlobRef;
  if (ref.size >= LARGE_THEME_BYTES && !(await confirmLarge(ref.size)))
    return { ok: false, error: 'cancelled' };
  await handles.peer.blobs.ensure(ref);
  const blob = handles.blobStore.blobOf(ref.$blob);
  if (!blob) return { ok: false, error: 'failed' };
  saveBlob(blob, reply.filename ?? `theme${THEME_FILE_EXT}`);
  return { ok: true, themeId, updated: false };
}

/** Read a picked theme file into the project. `confirmUpdate` is asked when
 *  the project already has the theme (false: nothing changes); `chooseRemove`
 *  when looks the update drops are still used. */
export async function importTheme(
  file: File,
  confirmUpdate: (current: Theme, next: ThemeFileBody) => Promise<boolean>,
  chooseRemove: (uses: LookUse[]) => Promise<RemoveChoice | null>
): Promise<ThemeFileResult> {
  const projectId = useProjectStore.getState().projectId;
  if (!projectId) return { ok: false, error: 'failed' };
  const ref = await offerFile(file);
  if (!ref) return { ok: false, error: 'offline' };
  const reply = await send({ action: 'import', projectId, file: ref });
  if (!reply.ok || !reply.theme)
    return {
      ok: false,
      error: reply.error ?? 'failed',
      message: reply.message,
    };
  const body = reply.theme as unknown as ThemeFileBody;
  const plan = planThemeImport(
    body,
    reply.assets ?? {},
    themesNow(),
    looksNow()
  );
  if (plan.existing && !(await confirmUpdate(plan.existing, body)))
    return { ok: false, error: 'cancelled' };
  await applyThemeImport(plan, chooseRemove);
  return { ok: true, themeId: plan.themeId, updated: !!plan.existing };
}

async function applyThemeImport(
  plan: ThemeImportPlan,
  chooseRemove: (uses: LookUse[]) => Promise<RemoveChoice | null>
): Promise<void> {
  if (!plan.existing)
    await createTheme(plan.theme.name, { id: plan.themeId, ...plan.theme });
  else
    meshBatch(() => {
      for (const [k, v] of Object.entries(plan.theme))
        setThemeField(plan.themeId, k, v);
    });
  for (const l of plan.looks)
    if (l.create)
      await createLook({ id: l.id, themeId: plan.themeId, ...l.look });
    else patchLook(l.id, l.look);
  // Dropped looks still in use: the user picks, as for any removal (a
  // cancel keeps the look).
  for (const id of plan.removed)
    await removeLooksWithUses({ lookId: id }, chooseRemove);
}

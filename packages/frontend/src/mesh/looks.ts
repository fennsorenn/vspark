/**
 * The open project's themes and looks, read from the replica, and the writes
 * the Looks dock and the element editors make (@vspark/shared/looks, plan:
 * dev-notes/plans/themes.md).
 */
import { useMemo } from 'react';
import { useMeshSelector } from '@fennsorenn/mesh-react';
import { useCollection } from './useCollection';
import { keyAfter, keyBefore, keyBetween } from '@vspark/shared/orderKeys';
import {
  sortThemes,
  type Look,
  type Theme,
  type VarDecl,
  type VarValue,
} from '@vspark/shared/looks';
import { randomUUID } from '@fennsorenn/mesh';
import {
  collectionOf,
  createDoc,
  patchDoc,
  previewField,
  removeDoc,
  setField,
} from './docs';
import { useProjectStore } from '../store/projectStore';

export type LookDoc = Look & { projectId: string };

const THEME = 'theme';
const LOOK = 'look';

const newId = () => randomUUID();

/** The open project's themes, top first. */
export function useThemes(): Theme[] {
  const docs = useMeshSelector(useCollection<Theme>(THEME), '**', (c) =>
    c.all()
  );
  const projectId = useProjectStore((s) => s.projectId);
  return useMemo(
    () => sortThemes(docs.filter((t) => t.projectId === projectId)),
    [docs, projectId]
  );
}

/** The open project's looks (every theme's). */
export function useLooks(): LookDoc[] {
  const docs = useMeshSelector(useCollection<LookDoc>(LOOK), '**', (c) =>
    c.all()
  );
  const projectId = useProjectStore((s) => s.projectId);
  return useMemo(
    () => docs.filter((l) => l.projectId === projectId),
    [docs, projectId]
  );
}

export function themesNow(): Theme[] {
  const projectId = useProjectStore.getState().projectId;
  return sortThemes(
    collectionOf<Theme>(THEME)
      .all()
      .filter((t) => t.projectId === projectId)
  );
}

export function looksNow(): LookDoc[] {
  const projectId = useProjectStore.getState().projectId;
  return collectionOf<LookDoc>(LOOK)
    .all()
    .filter((l) => l.projectId === projectId);
}

// ── Themes ──────────────────────────────────────────────────────────────────

/** Add a theme at the top of the list (imports and new themes go on top,
 *  so their looks become the defaults). */
export async function createTheme(
  name: string,
  fields: Partial<Theme> = {}
): Promise<Theme> {
  const projectId = useProjectStore.getState().projectId;
  if (!projectId) throw new Error('no project');
  const top = themesNow()[0];
  return createDoc<Theme>(THEME, {
    id: newId(),
    projectId,
    name,
    sourceId: '',
    version: '',
    own: false,
    vars: {},
    defaults: {},
    ...fields,
    order: keyBefore(top?.order || null),
  });
}

/** The project's own theme ("Save as look" lands there), made on first use
 *  — at the top, so what you save is what new elements get. */
export async function ensureOwnTheme(name: string): Promise<Theme> {
  const own = themesNow().find((t) => t.own);
  if (own) return own;
  return createTheme(name, { own: true });
}

/** Move `id` to `index` in the list (top = 0). */
export function moveTheme(id: string, index: number): void {
  const rest = themesNow().filter((t) => t.id !== id);
  const before = rest[index - 1]?.order || null;
  const after = rest[index]?.order || null;
  let key: string;
  try {
    key = keyBetween(before, after);
  } catch {
    key = after ? keyBefore(after) : keyAfter(before);
  }
  setField(THEME, id, 'order', key);
}

export function setThemeField(id: string, path: string, value: unknown): void {
  setField(THEME, id, path, value);
}

export function previewThemeField(
  id: string,
  path: string,
  value: unknown
): void {
  previewField(THEME, id, path, value);
}

export function removeTheme(id: string): Promise<boolean> {
  return removeDoc(THEME, id);
}

// ── Looks ───────────────────────────────────────────────────────────────────

export async function createLook(
  look: Omit<LookDoc, 'id' | 'projectId' | 'order'> & { id?: string }
): Promise<LookDoc> {
  const projectId = useProjectStore.getState().projectId;
  if (!projectId) throw new Error('no project');
  const last = looksNow()
    .filter((l) => l.themeId === look.themeId)
    .map((l) => l.order ?? '')
    .sort()
    .pop();
  return createDoc<LookDoc>(LOOK, {
    ...look,
    id: look.id ?? newId(),
    projectId,
    order: keyAfter(last || null),
  });
}

export function setLookField(id: string, path: string, value: unknown): void {
  setField(LOOK, id, path, value);
}

export function previewLookField(
  id: string,
  path: string,
  value: unknown
): void {
  previewField(LOOK, id, path, value);
}

export function patchLook(id: string, patch: Partial<LookDoc>): void {
  patchDoc(LOOK, id, patch);
}

export function removeLook(id: string): Promise<boolean> {
  return removeDoc(LOOK, id);
}

/** A variable declaration's value on its level (a look's or theme's
 *  `vars.<key>.default`). */
export function declValuePath(key: string): string {
  return `vars.${key}.default`;
}

export type { Look, Theme, VarDecl, VarValue };

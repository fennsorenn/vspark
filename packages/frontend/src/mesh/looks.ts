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
  themeIdOf,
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
import { parentOf } from './tree';
import { useProjectStore } from '../store/projectStore';
import { actionLabel, watch } from './writeFeedback';

/** A stored look; its parent is its theme. */
export type LookDoc = Look;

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
    () => sortThemes(docs.filter((t) => parentOf(t)?.id === projectId)),
    [docs, projectId]
  );
}

/** The looks in any of `themes`. */
function looksOf(looks: LookDoc[], themes: readonly Theme[]): LookDoc[] {
  const ids = new Set(themes.map((t) => t.id));
  return looks.filter((l) => ids.has(themeIdOf(l) ?? ''));
}

/** The open project's looks (every theme's). */
export function useLooks(): LookDoc[] {
  const docs = useMeshSelector(useCollection<LookDoc>(LOOK), '**', (c) =>
    c.all()
  );
  const themes = useThemes();
  return useMemo(() => looksOf(docs, themes), [docs, themes]);
}

export function themesNow(): Theme[] {
  const projectId = useProjectStore.getState().projectId;
  return sortThemes(
    collectionOf<Theme>(THEME)
      .all()
      .filter((t) => parentOf(t)?.id === projectId)
  );
}

export function looksNow(): LookDoc[] {
  return looksOf(collectionOf<LookDoc>(LOOK).all(), themesNow());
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
  return createDoc<Theme>(
    THEME,
    {
      id: newId(),
      name,
      sourceId: '',
      version: '',
      own: false,
      vars: {},
      defaults: {},
      ...fields,
      order: keyBefore(top?.order || null),
    },
    { rtype: 'project', id: projectId }
  );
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

/** Add a look to a theme, after the ones it has. */
export async function createLook(
  themeId: string,
  look: Omit<LookDoc, 'id' | 'order'> & { id?: string }
): Promise<LookDoc> {
  const last = looksNow()
    .filter((l) => themeIdOf(l) === themeId)
    .map((l) => l.order ?? '')
    .sort()
    .pop();
  return createDoc<LookDoc>(
    LOOK,
    { ...look, id: look.id ?? newId(), order: keyAfter(last || null) },
    { rtype: 'theme', id: themeId }
  );
}

export function setLookField(id: string, path: string, value: unknown): void {
  setField(LOOK, id, path, value);
}

/** Move a look to another theme. */
export function moveLook(id: string, themeId: string): void {
  const look = collectionOf<LookDoc>(LOOK).get(id);
  if (!look || themeIdOf(look) === themeId) return;
  const parent = { rtype: 'theme', id: themeId };
  watch(
    collectionOf<LookDoc>(LOOK).move(id, { parent }).ack,
    actionLabel(LOOK)
  );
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

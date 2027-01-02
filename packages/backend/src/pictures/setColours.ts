/**
 * A project's default colour set, resolved on the backend (user decision
 * 2026-12-22): what the `colour_set_colour` graph node reads, so lights can
 * follow a theme's colours. Colour sets stay a 2D concept — 3D nodes get
 * them through graphs, never by choosing a set.
 *
 * The same shared code resolves them as in the editor (`resolveColourSet`:
 * modes, harmonies, fallbacks). A dynamic set following a plugin's picture
 * source reads the picture the source names from the project's feed fields
 * (global, then the project's); one following "the element's picture" has
 * none here, so it falls back like an element without a picture.
 */
import { projectIdOf } from '../mesh/stored.js';
import { parentOf } from '@fennsorenn/mesh';
import {
  COLOURS_DEFAULT,
  ELEMENT_PICTURE,
  colourSetSettings,
  resolveColourSet,
  sortThemes,
  themeColourSetId,
  type Look,
  type PictureColor,
  type Theme,
} from '@vspark/shared/looks';
import {
  PICTURE_SOURCES,
  onPictureSourcesChange,
} from '@vspark/shared/composites';
import { getMeshCollection } from '../mesh/index.js';
import { dataFieldCollection } from '../mesh/runtime.js';
import { knownPictureColours, pictureColoursOf } from './colours.js';

const projectScope = (projectId: string): string => `project:${projectId}`;

/** What a feed of `projectId` sees: the global fields, then the project's. */
export function projectFeedFields(projectId: string): Record<string, unknown> {
  const docs = dataFieldCollection()?.all() ?? [];
  const out: Record<string, unknown> = {};
  for (const d of docs) if (d.scope === '') out[d.field] = d.value;
  const mine = projectScope(projectId);
  for (const d of docs) if (d.scope === mine) out[d.field] = d.value;
  return out;
}

/** The picture source `id` names now for `projectId`; null when none. */
function sourcePicture(id: string, projectId: string): string | null {
  const def = PICTURE_SOURCES[id];
  if (!def) return null;
  try {
    const v = def.picture(projectFeedFields(projectId));
    return typeof v === 'string' && v ? v : null;
  } catch {
    return null; // a plugin's function failing means no picture
  }
}

const loaded = new Set<() => void>();
/** Colours of the last picture each source showed (`${project}:${source}`),
 *  kept while the next one loads so a song change doesn't flash the
 *  fallback. */
const lastColours = new Map<string, PictureColor[] | null>();

/** The colours of the picture a source names now: known ones at once; else
 *  the last ones while the new picture loads (listeners hear when it has). */
function sourceColours(
  source: string,
  projectId: string
): PictureColor[] | null {
  const key = `${projectId}:${source}`;
  const url = sourcePicture(source, projectId);
  if (!url) {
    lastColours.delete(key);
    return null;
  }
  const c = knownPictureColours(url);
  if (c !== undefined) {
    lastColours.set(key, c);
    return c;
  }
  void pictureColoursOf(url).then(() => {
    for (const fn of [...loaded]) fn();
  });
  return lastColours.get(key) ?? null;
}

/** The colours of `projectId`'s default colour set now (name → `#rrggbb` or
 *  `#rrggbbaa`); empty when the project has no themes with one. */
export function defaultSetColours(projectId: string): Record<string, string> {
  const looks = (
    (getMeshCollection('look')?.all() ?? []) as unknown as Look[]
  ).filter((l) => projectIdOf(l.id) === projectId);
  const themes = sortThemes(
    ((getMeshCollection('theme')?.all() ?? []) as unknown as Theme[]).filter(
      (t) => parentOf(t)?.id === projectId
    )
  );
  const id = themeColourSetId(themes, COLOURS_DEFAULT);
  if (!id) return {};
  return resolveColourSet(id, undefined, {
    looks,
    themes,
    picture: (set) => {
      const src = colourSetSettings(set.vars).source;
      return src === ELEMENT_PICTURE ? null : sourceColours(src, projectId);
    },
  }).colours;
}

/** Calls `fn` whenever a default set's colours may have changed: a look or
 *  theme changed, a feed field changed (a source's picture), a picture
 *  finished loading, picture sources came or went. Returns an unsubscribe. */
export function onSetColoursChange(fn: () => void): () => void {
  const offs: (() => void)[] = [];
  for (const col of [
    getMeshCollection('look'),
    getMeshCollection('theme'),
    dataFieldCollection(),
  ])
    if (col) offs.push(col.observe('**', () => fn()));
  offs.push(onPictureSourcesChange(fn));
  loaded.add(fn);
  offs.push(() => loaded.delete(fn));
  return () => {
    for (const off of offs) off();
  };
}

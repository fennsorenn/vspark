/**
 * Colour sets in the render tree (plan dev-notes/plans/colour-sets.md, user
 * decisions 2026-12-21). Which set a look uses: the element's choice, the
 * look's own, the nearest group's or the scene's, the theme's default —
 * nearest first. The set's colours (from its colours, its harmony, or its
 * source's picture, falling back while there is none) become the colour
 * values the look's `ref`s read. A change of colours blends over about a
 * second.
 *
 * `ColourChainContext` carries the chain: scenes and groups add an inherited
 * choice for what is inside them, an element its own choice and picture.
 */
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  colourSetSettings,
  computeColor,
  lookColourSetId,
  resolveColourSet,
  themesWithSetColours,
  type Look,
  type LookRef,
  type PictureColor,
  type Theme,
  type VarValue,
} from '@vspark/shared/looks';
import type { ComposeLayerRecord } from '../../api/client';
import { compositeOf } from '../../mesh/composites';
import { knownPictureColors, loadPictureColors } from '../../lib/imageColors';

/** A colour-set choice (`config.colours` of an element, group or scene):
 *  a set (`id`, '' / null: none) and single colours of it (`vars`). */
export type ColourChoice = Pick<LookRef, 'id' | 'vars'>;

/** An element's (group's, scene's) choice, if it makes one. */
export function colourChoiceOf(
  config: Record<string, unknown> | undefined
): ColourChoice | null {
  const c = config?.colours as Partial<ColourChoice> | undefined;
  if (!c || typeof c !== 'object') return null;
  const id = typeof c.id === 'string' && c.id ? c.id : null;
  const vars =
    c.vars && typeof c.vars === 'object'
      ? (c.vars as Record<string, VarValue>)
      : undefined;
  return id || (vars && Object.keys(vars).length) ? { id, vars } : null;
}

interface ColourChain {
  /** From the scene and groups around: applies where a look names none. */
  inherited: ColourChoice | null;
  /** The element's own: wins over the look's. */
  element: ColourChoice | null;
  /** The element's picture (a source `picture` set samples it). */
  picture: string | null;
}

const ColourChainContext = createContext<ColourChain>({
  inherited: null,
  element: null,
  picture: null,
});

const merge = (
  a: ColourChoice | null,
  b: ColourChoice | null
): ColourChoice | null =>
  !b
    ? a
    : !a
      ? b
      : { id: b.id || a.id, vars: { ...(a.vars ?? {}), ...(b.vars ?? {}) } };

/** A scene's or group's choice, for everything inside it (user decision
 *  2026-12-21: it replaces the default set; a look's own set and an
 *  element's choice still win). */
export function InheritColours({
  choice,
  children,
}: {
  choice: ColourChoice | null;
  children: ReactNode;
}) {
  const parent = useContext(ColourChainContext);
  const value = useMemo(
    () => ({
      inherited: merge(parent.inherited, choice),
      element: null,
      picture: null,
    }),
    [parent.inherited, choice]
  );
  if (!choice) return <>{children}</>;
  return (
    <ColourChainContext.Provider value={value}>
      {children}
    </ColourChainContext.Provider>
  );
}

/** An element's choice and picture, for its frame and content. Always the
 *  same element tree, so changing the choice never remounts the content. */
export function ElementColours({
  choice,
  children,
}: {
  choice: ColourChoice | null;
  children: ReactNode;
}) {
  const parent = useContext(ColourChainContext);
  const [picture, setPicture] = useState<string | null>(null);
  const value = useMemo(
    () => ({ inherited: parent.inherited, element: choice, picture }),
    [parent.inherited, choice, picture]
  );
  return (
    <ElementPictureContext.Provider value={setPicture}>
      <ColourChainContext.Provider value={value}>
        {children}
      </ColourChainContext.Provider>
    </ElementPictureContext.Provider>
  );
}

/** How long colours take to blend into new ones. */
export const BLEND_MS = 1000;
const STEP_MS = 40;

/** The colours of the picture at `src` (null while unknown or none); the
 *  last ones stay while a new picture loads. */
function usePicture(src: string | null): PictureColor[] | null {
  const [pic, setPic] = useState<PictureColor[] | null>(() =>
    src ? (knownPictureColors(src) ?? null) : null
  );
  useEffect(() => {
    if (!src) {
      setPic(null);
      return;
    }
    const known = knownPictureColors(src);
    if (known !== undefined) {
      setPic(known);
      return;
    }
    let live = true;
    void loadPictureColors(src).then((c) => {
      if (live) setPic(c);
    });
    return () => {
      live = false;
    };
  }, [src]);
  return pic;
}

const mix = (a: string, b: string, t: number): string => {
  if (a === b || t >= 1) return b;
  const r = computeColor(
    `color-mix(in oklab, ${a}, ${b} ${(t * 100).toFixed(1)}%)`
  );
  return 'value' in r ? r.value : b;
};

/** `from` blended `t` (0–1) of the way to `to`. A colour only `to` has
 *  comes at once. */
export function blendColors(
  from: Record<string, string>,
  to: Record<string, string>,
  t: number
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(to))
    out[k] = from[k] ? mix(from[k]!, v, t) : v;
  return out;
}

/** `target` reached over `BLEND_MS` from what was shown before (at once the
 *  first time). */
function useBlend(target: Record<string, string>): Record<string, string> {
  const key = JSON.stringify(target);
  const stable = useRef({ key, target });
  if (stable.current.key !== key) stable.current = { key, target };
  const goal = stable.current.target;
  const [shown, setShown] = useState(goal);
  const shownRef = useRef(shown);
  shownRef.current = shown;
  useLayoutEffect(() => {
    const from = shownRef.current;
    if (from === goal) return;
    const start = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const step = () => {
      const t = Math.min(1, (Date.now() - start) / BLEND_MS);
      if (t >= 1) {
        setShown(goal);
        return;
      }
      setShown(blendColors(from, goal, t));
      timer = setTimeout(step, STEP_MS);
    };
    step();
    return () => clearTimeout(timer);
  }, [goal]);
  return shown;
}

/** The colours `look` uses here (its set through the chain, a picture,
 *  fallbacks), blended. */
export function useLookColours(
  look: Pick<Look, 'themeId' | 'colours'> | undefined,
  looks: readonly Look[],
  themes: readonly Theme[]
): Record<string, string> {
  const chain = useContext(ColourChainContext);
  const pic = usePicture(chain.picture);
  const target = useMemo(() => {
    const id = lookColourSetId(
      look ?? { themeId: null },
      { element: chain.element?.id, inherited: chain.inherited?.id },
      themes
    );
    const own = {
      ...(chain.inherited?.vars ?? {}),
      ...(chain.element?.vars ?? {}),
    };
    return resolveColourSet(id, own, {
      looks,
      themes,
      picture: (set) =>
        colourSetSettings(set.vars, own).source === 'picture' ? pic : null,
    }).colours;
  }, [look, looks, themes, chain, pic]);
  return useBlend(target);
}

/** `themes` with the colours `look` uses here as their colour values. */
export function useColourThemes(
  look: Pick<Look, 'themeId' | 'colours'> | undefined,
  looks: readonly Look[],
  themes: readonly Theme[]
): Theme[] {
  const colours = useLookColours(look, looks, themes);
  return useMemo(
    () => themesWithSetColours(themes, colours),
    [themes, colours]
  );
}

// ── An element's own picture ────────────────────────────────────────────────

/** Where an element's content reports the picture it shows (a widget's
 *  `picture`, an image layer's image). */
export const ElementPictureContext = createContext<
  ((src: string | null) => void) | null
>(null);

/** Reports `src` as the element's picture while mounted. */
export function useReportPicture(src: string | null | undefined): void {
  const sink = useContext(ElementPictureContext);
  useEffect(() => {
    if (!sink) return;
    sink(src || null);
  }, [sink, src]);
  useEffect(() => () => sink?.(null), [sink]);
}

export function ReportPicture({ src }: { src: string | null }) {
  useReportPicture(src);
  return null;
}

/** Whether an element has a picture a set can sample: a widget whose type
 *  names one, or an image layer. */
export function hasPicture(layer: ComposeLayerRecord): boolean {
  if (layer.kind === 'image') return true;
  return (
    layer.kind === 'feed' && !!compositeOf('compose_layer', layer)?.def.picture
  );
}

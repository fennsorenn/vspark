/**
 * Colour sources (colour-sources plan step 4, user decision 2026-12-21): the
 * theme's colours follow a picture — the project's colour source (an element
 * picked in the Looks dock), or an element's own picture. Looks need no
 * change: they follow theme values by `ref`, and the themes they resolve
 * against get the picture's colours in their colour slots
 * (`themesWithColors`). A change of colours blends over about a second.
 *
 * The colours reach the looks through `ThemeColorsContext`: every look drawn
 * below a provider (an element's frame and content alike) resolves with them.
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
import { useCollection, useMeshDoc } from '@vspark/mesh-react';
import {
  COLOR_SLOTS,
  computeColor,
  defaultLookSettings,
  lookSettingsId,
  PICTURE_THEME_ID,
  themeColor,
  themePictureColors,
  themesWithColors,
  type ColorScheme,
  type ColourFollow,
  type LookSettingsDoc,
  type PictureColor,
  type Theme,
} from '@vspark/shared/looks';
import type { ComposeLayerRecord } from '../../api/client';
import { useThemes } from '../../mesh/looks';
import { useComposeLayers } from '../../mesh/compose';
import { useAssets } from '../../mesh/assets';
import { compositeOf, useFeedDemo } from '../../mesh/composites';
import { useFeedFields } from '../../mesh/runtime';
import { useEditorStore } from '../../store/editorStore';
import { knownPictureColors, loadPictureColors } from '../../lib/imageColors';

/** Theme id → colour slot → colour; null: the themes' own colours. */
export type ThemeColors = ReadonlyMap<string, Record<string, string>>;

export const ThemeColorsContext = createContext<ThemeColors | null>(null);

/** `themes` with the picture colours in effect here. */
export function useThemesWithColors(themes: Theme[]): Theme[] {
  const colors = useContext(ThemeColorsContext);
  return useMemo(
    () => (colors ? themesWithColors(themes, colors) : themes),
    [themes, colors]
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

/** Every theme's slots (and the stand-in's) in `pic`'s colours. */
function colorsOf(
  themes: readonly Theme[],
  pic: PictureColor[] | null,
  scheme: ColorScheme
): ThemeColors | null {
  if (!pic) return null;
  const out = new Map<string, Record<string, string>>();
  for (const t of themes) out.set(t.id, themePictureColors(t, pic, scheme));
  out.set(PICTURE_THEME_ID, themePictureColors({ vars: {} }, pic, scheme));
  return out;
}

/** The themes' own slot colours, to blend from or back to. */
function ownColors(themes: readonly Theme[]): ThemeColors {
  const out = new Map<string, Record<string, string>>();
  for (const t of themes) {
    const c: Record<string, string> = {};
    for (const s of COLOR_SLOTS) {
      const d = t.vars[s.key];
      if (d && d.type !== 'color') continue;
      const v = themeColor(t, s.key).value;
      if (typeof v === 'string') c[s.key] = v;
    }
    out.set(t.id, c);
  }
  return out;
}

const mix = (a: string, b: string, t: number): string => {
  if (a === b || t >= 1) return b;
  const r = computeColor(
    `color-mix(in oklab, ${a}, ${b} ${(t * 100).toFixed(1)}%)`
  );
  return 'value' in r ? r.value : b;
};

/** `from` blended `t` (0–1) of the way to `to`. A slot only one side has
 *  takes `to`'s at once. */
export function blendColors(
  from: ThemeColors,
  to: ThemeColors,
  t: number
): ThemeColors {
  const out = new Map<string, Record<string, string>>();
  for (const [id, b] of to) {
    const a = from.get(id) ?? {};
    const c: Record<string, string> = {};
    for (const [k, v] of Object.entries(b)) c[k] = a[k] ? mix(a[k]!, v, t) : v;
    out.set(id, c);
  }
  return out;
}

/** `target` reached over `BLEND_MS` from what was shown before (the
 *  themes' own colours when there was nothing, or when there is nothing
 *  now). */
function useBlend(
  target: ThemeColors | null,
  themes: readonly Theme[]
): ThemeColors | null {
  const [shown, setShown] = useState<ThemeColors | null>(target);
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const themesRef = useRef(themes);
  themesRef.current = themes;
  // The same colours worked out again (a theme saved unchanged) are no new
  // target.
  const key = target ? JSON.stringify([...target]) : '';
  const stable = useRef({ key, target });
  if (stable.current.key !== key) stable.current = { key, target };
  target = stable.current.target;
  useLayoutEffect(() => {
    const from = shownRef.current ?? ownColors(themesRef.current);
    const to = target ?? ownColors(themesRef.current);
    if (shownRef.current === target) return;
    const start = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const step = () => {
      const t = Math.min(1, (Date.now() - start) / BLEND_MS);
      if (t >= 1) {
        setShown(target);
        return;
      }
      setShown(blendColors(from, to, t));
      timer = setTimeout(step, STEP_MS);
    };
    step();
    return () => clearTimeout(timer);
  }, [target]);
  return shown;
}

/** The colours of `src` by `scheme`, blended, for the looks below. */
function usePictureThemeColors(
  src: string | null,
  scheme: ColorScheme
): ThemeColors | null {
  const themes = useThemes();
  const pic = usePicture(src);
  const target = useMemo(
    () => colorsOf(themes, pic, scheme),
    [themes, pic, scheme]
  );
  return useBlend(target, themes);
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

/** An element's colours by its setting (`config.colours`): the project's
 *  (inherited), the theme's own, or its own picture's. Always the same
 *  element tree, so changing the setting never remounts the content. */
export function ElementColors({
  follow,
  scheme,
  children,
}: {
  follow: ColourFollow;
  scheme: ColorScheme;
  children: ReactNode;
}) {
  const inherited = useContext(ThemeColorsContext);
  const [own, setOwn] = useState<string | null>(null);
  const mine = usePictureThemeColors(follow === 'own' ? own : null, scheme);
  const value =
    follow === 'project' ? inherited : follow === 'theme' ? null : mine;
  return (
    <ElementPictureContext.Provider value={setOwn}>
      <ThemeColorsContext.Provider value={value}>
        {children}
      </ThemeColorsContext.Provider>
    </ElementPictureContext.Provider>
  );
}

// ── The project's colour source ─────────────────────────────────────────────

/** The open project's look settings. */
export function useLookSettings(): LookSettingsDoc {
  const projectId = useEditorStore((s) => s.projectId) ?? '';
  const saved = useMeshDoc(
    useCollection<LookSettingsDoc>('look_settings'),
    lookSettingsId(projectId)
  );
  return saved ?? defaultLookSettings(projectId);
}

/** Whether an element can be a colour source: a widget whose type names a
 *  picture, or an image layer. */
export function hasPicture(layer: ComposeLayerRecord): boolean {
  if (layer.kind === 'image') return true;
  return (
    layer.kind === 'feed' && !!compositeOf('compose_layer', layer)?.def.picture
  );
}

/** The picture an element shows now (null: none). */
export function useLayerPicture(
  layer: ComposeLayerRecord | undefined,
  editor: boolean
): string | null {
  const assets = useAssets();
  const fields = useFeedDemo(
    'compose_layer',
    layer,
    useFeedFields(layer?.projectId, layer?.id ?? '\u0000none'),
    editor
  );
  const pictureOf = layer
    ? compositeOf('compose_layer', layer)?.def.picture
    : undefined;
  return useMemo(() => {
    if (!layer) return null;
    if (layer.kind === 'image')
      return assets.find((a) => a.id === layer.assetId)?.url ?? null;
    if (!pictureOf) return null;
    try {
      return pictureOf(fields) || null;
    } catch {
      return null;
    }
  }, [layer, assets, pictureOf, fields]);
}

/** The project's colour source over everything below (a compose scene's
 *  stack): the theme's colours follow the picked element's picture. */
export function ProjectColors({
  editor,
  children,
}: {
  editor: boolean;
  children: ReactNode;
}) {
  const settings = useLookSettings();
  const layers = useComposeLayers();
  const source = settings.colourSource
    ? layers.find((l) => l.id === settings.colourSource)
    : undefined;
  const src = useLayerPicture(source, editor);
  const colors = usePictureThemeColors(src, settings.colourScheme);
  return (
    <ThemeColorsContext.Provider value={colors}>
      {children}
    </ThemeColorsContext.Provider>
  );
}

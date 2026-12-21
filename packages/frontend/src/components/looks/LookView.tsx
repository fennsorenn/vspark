/**
 * Draws an element through its look (@vspark/shared/looks): a root that fills
 * the element, carrying the look's variables as custom properties (and
 * toggles as `data-*` attributes), the look's CSS scoped to that root
 * (`:scope` is the root), and the look's template — or, without one, the
 * element's content straight inside the root.
 *
 * The template sees `vars` (the resolved values), `name` (the element's) and
 * `Content` (the element's content: `<${Content} />`).
 */
import {
  createContext,
  useContext,
  useId,
  useMemo,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  cssForResolved,
  findLook,
  lookDecls,
  lookRootProps,
  resolveLookVars,
  type Look,
  type LookRef,
  type ResolvedVar,
  type Theme,
} from '@vspark/shared/looks';
import {
  compileTemplate,
  FeedContent,
  FeedErrorBoundary,
} from '../../lib/feedTemplate';
import { useLooks, useThemes } from '../../mesh/looks';
import { useAssets } from '../../mesh/assets';
import { useColourThemes } from './colourSets';

// The element's content for the template's `<${Content} />`. One stable
// component reading it from context, so a re-render never remounts the content
// (a framed video would restart).
const ContentCtx = createContext<ReactNode>(null);
function Content() {
  return <>{useContext(ContentCtx)}</>;
}

/** The code and variables an element is drawn with: its look's, or (Custom)
 *  its own. */
export interface EffectiveLook {
  look: Look | undefined;
  template: string;
  css: string;
  resolved: ResolvedVar[];
}

/** What `ref` resolves to for an element named `name` whose own code is
 *  `own` (used when the look is Custom or gone). */
export function effectiveLook(
  ref: LookRef | undefined,
  own: { template?: string; css?: string },
  looks: readonly Look[],
  themes: readonly Theme[],
  name: string,
  /** The look to draw with in place of `ref.id`'s (a frame carrying the
   *  values its element's look names for it). */
  override?: Look
): EffectiveLook {
  // A theme's look and own code (Custom) also get the variables their code
  // uses (themes plan phase 5); the code's declarations of variables with a
  // value are dropped so the value reaches it.
  const look =
    override && override.id === ref?.id ? override : findLook(ref?.id, looks);
  if (look) {
    const resolved = resolveLookVars(
      { ...look, vars: lookDecls(look) },
      ref?.vars,
      themes,
      { name }
    );
    return {
      look,
      template: look.template,
      css: cssForResolved(look.css, resolved),
      resolved,
    };
  }
  const code = { template: own.template ?? '', css: own.css ?? '' };
  const resolved = resolveLookVars(
    {
      themeId: null,
      vars: lookDecls({ themeId: null, vars: ref?.decls ?? {}, ...code }),
    },
    ref?.vars,
    themes,
    { name }
  );
  return {
    look: undefined,
    template: code.template,
    css: cssForResolved(code.css, resolved),
    resolved,
  };
}

/** The element's look, resolved against the open project's themes. */
export function useEffectiveLook(
  ref: LookRef | undefined,
  own: { template?: string; css?: string },
  name: string,
  override?: Look
): EffectiveLook {
  const looks = useLooks();
  // The colours of the set the look uses here (colour sets).
  const look =
    override && override.id === ref?.id ? override : findLook(ref?.id, looks);
  const themes = useColourThemes(look, looks, useThemes());
  return useMemo(
    () => effectiveLook(ref, own, looks, themes, name, override),
    // `own` is usually a fresh object; its fields are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ref, own.template, own.css, looks, themes, name, override]
  );
}

/** Asset id → URL over the project's assets (image variables). */
function useAssetUrlOf(): (id: string) => string | null {
  const assets = useAssets();
  return useMemo(() => {
    const byId = new Map(assets.map((a) => [a.id, a.url]));
    return (id: string) => byId.get(id) ?? null;
  }, [assets]);
}

/** What an element whose code renders itself (a widget's feed) needs from
 *  its look: the code, the root's custom properties / data attributes, and
 *  `vars` for the template. Without a look (`ref` undefined) the element's
 *  own code and no variables. */
export function useLookCode(
  ref: LookRef | undefined,
  own: { template?: string; css?: string },
  name: string
): {
  template: string;
  css: string;
  style: CSSProperties;
  data: Record<string, string>;
  vars: Record<string, unknown>;
} {
  const eff = useEffectiveLook(ref, own, name);
  const urlOf = useAssetUrlOf();
  const root = useMemo(
    () => lookRootProps(eff.resolved, urlOf),
    [eff.resolved, urlOf]
  );
  return {
    template: eff.template,
    css: eff.css,
    style: root.style as CSSProperties,
    data: root.data,
    vars: root.vars,
  };
}

export function LookView({
  lookRef,
  own = {},
  name,
  children,
  style,
  lookOverride,
  rootData,
}: {
  lookRef: LookRef | undefined;
  own?: { template?: string; css?: string };
  name: string;
  children?: ReactNode;
  style?: CSSProperties;
  /** Draw with this look in place of `lookRef.id`'s (effectiveLook). */
  lookOverride?: Look;
  /** More `data-*` attributes on the root (`data-idle`). */
  rootData?: Record<string, string>;
}) {
  const eff = useEffectiveLook(lookRef, own, name, lookOverride);
  const urlOf = useAssetUrlOf();
  const root = useMemo(
    () => lookRootProps(eff.resolved, urlOf),
    [eff.resolved, urlOf]
  );
  const compiled = useMemo(
    () => (eff.template ? compileTemplate(eff.template) : null),
    [eff.template]
  );
  const rawId = useId();
  const scopeId = `look-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const scopedCss = eff.css
    ? `@scope ([data-look-scope="${scopeId}"]) {\n${eff.css}\n}`
    : '';
  const channels = useMemo(
    () => ({ vars: root.vars, name, Content }),
    [root.vars, name]
  );
  return (
    <div
      data-look-scope={scopeId}
      {...root.data}
      {...rootData}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        ...(root.style as CSSProperties),
        ...style,
      }}
    >
      {scopedCss && <style>{scopedCss}</style>}
      {compiled?.render ? (
        <ContentCtx.Provider value={children}>
          <FeedErrorBoundary key={eff.template}>
            <FeedContent render={compiled.render} channels={channels} />
          </FeedErrorBoundary>
        </ContentCtx.Provider>
      ) : (
        children
      )}
    </div>
  );
}

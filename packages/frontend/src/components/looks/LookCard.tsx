/**
 * A look in the Looks dock as a card: a small live preview of a sample
 * element wearing the look, and its name (user decision 2026-12-21).
 *
 * - A frame look frames a sample picture; an image look draws a sample
 *   image; a text look sample text.
 * - A widget look draws its widget with the type's demo data, inside the
 *   frame the look names (`Look.frame`).
 *
 * Previews are drawn at a fixed stage size and scaled down, so a look's
 * pixel sizes keep their proportions. Only cards that have scrolled into
 * view draw; until hovered, a card stands still (animations paused, the
 * time helpers not ticking).
 */
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { COMPOSITE_TYPES } from '@vspark/shared/composites';
import { COLOUR_SET_KIND, lookFrameOf, type Look } from '@vspark/shared/looks';
import {
  compileTemplate,
  FeedClockContext,
  FeedContent,
  FeedErrorBoundary,
} from '../../lib/feedTemplate';
import { useLooks } from '../../mesh/looks';
import { LookView, useLookCode } from './LookView';
import { PALETTE } from './ColourSetEditor';
import { useSetThumbnailColours } from './colourSets';

/** The stage a preview is drawn on, before scaling. */
const STAGE_W = 560;
const STAGE_H = 315;
/** The card's preview width (its height keeps the stage's ratio). */
export const CARD_W = 168;

export const SAMPLE_IMAGE = `data:image/svg+xml,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M12 2l3 6.5 7 .8-5.2 4.8 1.4 7L12 17.6 5.8 21.1l1.4-7L2 9.3l7-.8z' fill='#f5b342'/><circle cx='12' cy='12' r='3' fill='#e0533d'/></svg>"
)}`;

const SAMPLE_PICTURE: CSSProperties = {
  width: '100%',
  height: '100%',
  background: 'linear-gradient(135deg, #3a6ea5, #8e44ad)',
};

/** Pauses every animation inside a still card. */
const STILL_CSS =
  '.vs-look-card-stage[data-still] * { animation-play-state: paused !important; }';

/** Whether `ref`'s element has been on screen (stays true after). */
function useSeen(ref: React.RefObject<HTMLElement | null>): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (seen || !el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setSeen(true);
      },
      { rootMargin: '200px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, seen]);
  return seen;
}

/** A widget look drawn with its type's demo data, the way a widget's feed
 *  layer draws it (ComposeLayerStack's FeedLayer). */
function WidgetSample({ look }: { look: Look }) {
  const def = COMPOSITE_TYPES[look.kind];
  const code = useLookCode({ id: look.id }, {}, look.name);
  // Once per card: a demo timer keeps its end time.
  const demo = useMemo(() => def?.demo?.({}) ?? {}, [def]);
  const channels = useMemo(
    () => ({ ...demo, vars: code.vars }),
    [demo, code.vars]
  );
  const compiled = useMemo(
    () => compileTemplate(code.template),
    [code.template]
  );
  const rawId = useId();
  const scopeId = `card-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  if (!compiled.render) return null;
  return (
    <div
      data-feed-scope={scopeId}
      {...code.data}
      style={{ width: '100%', height: '100%', ...code.style }}
    >
      {code.css && (
        <style>{`@scope ([data-feed-scope="${scopeId}"]) {\n${code.css}\n}`}</style>
      )}
      <FeedErrorBoundary key={code.template}>
        <FeedContent render={compiled.render} channels={channels} />
      </FeedErrorBoundary>
    </div>
  );
}

/** A colour set: its colours as a palette (fixed, ignoring any source). */
function SetSample({ look }: { look: Look }) {
  const { t } = useTranslation('looks');
  const { colours, dynamic } = useSetThumbnailColours(look);
  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        display: 'grid',
        gridTemplateColumns: 'repeat(4, 1fr)',
        background: colours.backdrop,
      }}
    >
      {PALETTE.map((k) => (
        <div key={k} style={{ background: colours[k] }} />
      ))}
      {dynamic && (
        // Tells dynamic sets apart (user decision 2026-12-22); drawn at the
        // stage's size, so it reads at card size.
        <span
          style={{
            position: 'absolute',
            left: 16,
            top: 16,
            padding: '6px 18px',
            borderRadius: 999,
            background: 'rgba(0, 0, 0, 0.72)',
            color: '#fff',
            font: '600 40px/1.1 system-ui, sans-serif',
            letterSpacing: 0.5,
            boxShadow: '0 2px 8px rgba(0,0,0,0.4)',
          }}
        >
          {t('colourSet.modes.dynamic')}
        </span>
      )}
    </div>
  );
}

/** The sample element wearing `look`. */
function Sample({ look }: { look: Look }) {
  const { t } = useTranslation('looks');
  const looks = useLooks();
  const name = t('editor.previewName');
  if (look.kind === COLOUR_SET_KIND) return <SetSample look={look} />;
  if (look.kind === 'frame')
    return (
      <LookView lookRef={{ id: look.id }} name={name}>
        <div style={SAMPLE_PICTURE} />
      </LookView>
    );
  if (look.kind === 'image')
    return (
      <LookView
        lookRef={{ id: look.id }}
        name={name}
        style={
          {
            '--image': `url("${SAMPLE_IMAGE}")`,
            '--image-size': 'contain',
          } as CSSProperties
        }
      >
        <img
          src={SAMPLE_IMAGE}
          alt=""
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            display: 'block',
          }}
        />
      </LookView>
    );
  if (look.kind === 'text')
    return (
      <LookView lookRef={{ id: look.id }} name={name}>
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 64,
          }}
        >
          {t('dock.sampleText')}
        </div>
      </LookView>
    );
  if (!COMPOSITE_TYPES[look.kind]) return null;
  // A widget look in the frame it names.
  const frame = lookFrameOf(look, looks);
  const widget = <WidgetSample look={look} />;
  return frame ? (
    <LookView lookRef={{ id: frame.id }} lookOverride={frame} name={name}>
      {widget}
    </LookView>
  ) : (
    widget
  );
}

/** The preview area of a look card. */
export function LookPreview({
  look,
  width = CARD_W,
}: {
  look: Look;
  /** The preview's width (its height keeps the stage's ratio). */
  width?: number;
}) {
  const scale = width / STAGE_W;
  const ref = useRef<HTMLDivElement>(null);
  const seen = useSeen(ref);
  const [live, setLive] = useState(false);
  return (
    <div
      ref={ref}
      aria-hidden
      onMouseEnter={() => setLive(true)}
      onMouseLeave={() => setLive(false)}
      style={{
        width,
        height: STAGE_H * scale,
        overflow: 'hidden',
        borderRadius: 4,
        background:
          'repeating-conic-gradient(#2a2a2a 0 25%, #222 0 50%) 0 0 / 12px 12px',
        position: 'relative',
        pointerEvents: 'none',
      }}
    >
      {seen && (
        <div
          className="vs-look-card-stage"
          data-still={live ? undefined : ''}
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: STAGE_W,
            height: STAGE_H,
            padding: 24,
            boxSizing: 'border-box',
            transform: `scale(${scale})`,
            transformOrigin: '0 0',
            color: '#fff',
            fontFamily: 'system-ui, sans-serif',
          }}
        >
          <style>{STILL_CSS}</style>
          <FeedClockContext.Provider value={live}>
            <Sample look={look} />
          </FeedClockContext.Provider>
        </div>
      )}
    </div>
  );
}

/** A look card: preview and name. Clicks, the context menu and dragging
 *  work as on the dock's look chips before. */
export function LookCard({
  look,
  name,
  selected,
  title,
  onPick,
  onMenu,
  onDragStart,
  badge,
}: {
  look: Look;
  name: string;
  selected: boolean;
  title: string;
  onPick: (e: React.MouseEvent) => void;
  onMenu: (e: React.MouseEvent) => void;
  onDragStart: (e: React.DragEvent) => void;
  badge?: ReactNode;
}) {
  return (
    <button
      type="button"
      className="vs-looks-look"
      aria-selected={selected}
      title={title}
      draggable
      onDragStart={onDragStart}
      onClick={onPick}
      onContextMenu={onMenu}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
        padding: 4,
        width: CARD_W + 10,
        background: selected ? '#1a3a5a' : '#202020',
        border: `1px solid ${selected ? '#3a6a9a' : '#2e2e2e'}`,
        borderRadius: 6,
        color: selected ? '#cfe6ff' : '#ccc',
        cursor: 'pointer',
        textAlign: 'left',
        fontSize: 12,
      }}
    >
      <LookPreview look={look} />
      <span
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          minWidth: 0,
          padding: '0 2px',
        }}
      >
        <span
          style={{
            flex: 1,
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {name}
        </span>
        {badge}
      </span>
    </button>
  );
}

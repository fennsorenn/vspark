import {
  Component,
  createContext,
  createElement,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import DOMPurify from 'dompurify';
import htm from 'htm';
import { TEXT_SANITIZE_OPTS } from './textSanitize';
import {
  imageColorVars,
  knownImageColors,
  loadImageColors,
  type ImageColorSet,
} from './imageColors';

/**
 * Shared data-channel feed template engine. Used by both surfaces that render a
 * data channel through a user-authored JSX-ish (htm) template:
 *   - the 2D `feed` compose layer (`ComposeLayerStack.FeedLayer`)
 *   - the 3D `feed` scene node (`Viewport.FeedCanvasNode`, rasterised to a
 *     CanvasTexture)
 * See dev-notes/modules/data-channels.md.
 */

/** htm bound to React.createElement — JSX-ish templates with no build step. */
export const html = htm.bind(createElement);

/** Whether the time helpers (`Countdown`, `Progress`) keep ticking: a
 *  still preview (a look card not hovered) draws them once. */
export const FeedClockContext = createContext(true);

/** Host-provided component for feed templates: renders a per-field HTML blob
 *  (e.g. the chat `html` field with emote <img>s) safely. Templates inject raw
 *  HTML only through this; everything else is authored as JSX-ish markup and
 *  produced as real React elements. */
export function Emote({ html: raw }: { html?: string }) {
  return (
    <span
      dangerouslySetInnerHTML={{
        __html: DOMPurify.sanitize(raw ?? '', TEXT_SANITIZE_OPTS),
      }}
    />
  );
}

/** Seconds as a clock: `auto` → `M:SS` under an hour, else `H:MM:SS` (hours
 *  keep counting past 24); `hh:mm:ss` / `mm:ss` force the layout (`mm:ss`
 *  counts minutes past 59). */
export function formatCountdown(seconds: number, format = 'auto'): string {
  const total = Math.max(0, Math.ceil(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const p2 = (n: number) => String(n).padStart(2, '0');
  if (format === 'mm:ss') return `${p2(Math.floor(total / 60))}:${p2(s)}`;
  if (format === 'hh:mm:ss') return `${p2(h)}:${p2(m)}:${p2(s)}`;
  return h > 0 ? `${h}:${p2(m)}:${p2(s)}` : `${m}:${p2(s)}`;
}

/** What a timer looks like when published: the Deadline node's `state`. */
export interface CountdownState {
  /** Epoch seconds it ends at while running. */
  endsAt?: number | null;
  /** Seconds left while paused / not started. */
  remaining?: number;
  running?: boolean;
  /** The publisher's clock (epoch seconds) when it published — corrects for
   *  a viewer whose clock differs. */
  now?: number;
}

/**
 * Host-provided component for feed templates: a clock that counts down on the
 * page, so the graph only publishes when the end time changes (start, pause,
 * time added) — never once per second. Pass the Deadline node's `state` as
 * `state`, or `to` (epoch seconds) for a plain count down to a moment.
 *
 *   <${Countdown} state=${timer} format="auto" />
 */
export function Countdown({
  state,
  to,
  format = 'auto',
  className,
  children,
}: {
  state?: CountdownState | null;
  to?: number | null;
  format?: string;
  className?: string;
  /** A function child gets the time left and draws whatever it likes:
   *  `<${Countdown} state=${timer}>${(c) => html`…`}<//>`. */
  children?: unknown;
}) {
  const running = to != null ? true : state?.running === true;
  const endsAt = to ?? state?.endsAt ?? null;
  const frozen = state?.remaining ?? 0;
  // The publisher's clock minus ours, taken when a new state arrives.
  const skew = useMemo(
    () => (typeof state?.now === 'number' ? state.now - Date.now() / 1000 : 0),
    [state?.now]
  );
  const left = () =>
    running && typeof endsAt === 'number'
      ? endsAt - (Date.now() / 1000 + skew)
      : frozen;
  const [, setTick] = useState(0);
  const ticking = useContext(FeedClockContext);
  useEffect(() => {
    if (!ticking || !running || typeof endsAt !== 'number') return;
    const id = setInterval(() => setTick((n) => n + 1), 250);
    return () => clearInterval(id);
  }, [ticking, running, endsAt]);
  if (typeof children === 'function') {
    const seconds = Math.max(0, left());
    const info: CountdownInfo = {
      seconds,
      text: formatCountdown(seconds, format),
      running: running && typeof endsAt === 'number',
    };
    return (children as (c: CountdownInfo) => ReactNode)(info) ?? null;
  }
  return <span className={className}>{formatCountdown(left(), format)}</span>;
}

/** What a function child of `Countdown` gets. */
export interface CountdownInfo {
  /** Seconds left (not below 0). */
  seconds: number;
  /** The time left as a clock, in the helper's `format`. */
  text: string;
  /** Counting down right now. */
  running: boolean;
}

/** What a playing item looks like when published (e.g. a plugin's now-playing
 *  field): when it started at its current position, how long it is, whether
 *  it is playing. */
export interface ProgressState {
  /** Epoch ms at which the item would have started at its current position. */
  startedAt?: number | null;
  durationMs?: number | null;
  isPlaying?: boolean;
  /** Position while paused (ms). */
  progressMs?: number | null;
}

/** The fraction (0–1) of `state` done at `nowMs`. */
export function progressFraction(
  state: ProgressState | null | undefined,
  nowMs: number
): number {
  const d = state?.durationMs ?? 0;
  if (!state || d <= 0) return 0;
  const pos =
    state.isPlaying && typeof state.startedAt === 'number'
      ? nowMs - state.startedAt
      : (state.progressMs ?? 0);
  return Math.max(0, Math.min(1, pos / d));
}

/** What a function child of `Progress` gets. */
export interface ProgressInfo {
  /** Share done, 0–1. */
  fraction: number;
  elapsedMs: number;
  remainingMs: number;
  durationMs: number;
  playing: boolean;
  /** Elapsed and remaining time as clocks (`1:27`). */
  elapsed: string;
  remaining: string;
}

/** The position of `state` at `nowMs`, for a function child of `Progress`. */
export function progressInfo(
  state: ProgressState | null | undefined,
  nowMs: number
): ProgressInfo {
  const fraction = progressFraction(state, nowMs);
  const durationMs = Math.max(0, state?.durationMs ?? 0);
  const elapsedMs = fraction * durationMs;
  const remainingMs = durationMs - elapsedMs;
  return {
    fraction,
    elapsedMs,
    remainingMs,
    durationMs,
    playing: state?.isPlaying === true,
    // Elapsed rounds down and remaining up, so the two always add up to the length.
    elapsed: formatCountdown(Math.floor(elapsedMs / 1000)),
    remaining: formatCountdown(remainingMs / 1000),
  };
}

/**
 * Host-provided component for feed templates: a progress bar that advances on
 * the page, so the publisher only sends when the item or its position changes
 * (no per-second updates — the same rule as `Countdown`). Renders an outer
 * element (`className`) holding one inner element whose width is the
 * progress; style both from the template's CSS (`.bar > *`).
 *
 *   <${Progress} state=${spotifyNowPlaying} className="bar" />
 *
 * With a function child it draws nothing of its own and calls the function
 * with a `ProgressInfo` four times a second instead (keep only the moving
 * part inside it):
 *
 *   <${Progress} state=${spotifyNowPlaying}>${(p) => html`<b>${p.remaining}</b>`}<//>
 */
export function Progress({
  state,
  className,
  children,
}: {
  state?: ProgressState | null;
  className?: string;
  /** A function child gets the position and draws whatever it likes:
   *  `<${Progress} state=${song}>${(p) => html`…`}<//>`. Without one, the
   *  helper draws the bar. */
  children?: unknown;
}) {
  const [, setTick] = useState(0);
  const playing = state?.isPlaying === true;
  const ticking = useContext(FeedClockContext);
  useEffect(() => {
    if (!ticking || !playing) return;
    const id = setInterval(() => setTick((n) => n + 1), 250);
    return () => clearInterval(id);
  }, [ticking, playing, state?.startedAt]);
  if (typeof children === 'function')
    return (
      (children as (p: ProgressInfo) => ReactNode)(
        progressInfo(state, Date.now())
      ) ?? null
    );
  const pct = progressFraction(state, Date.now()) * 100;
  return (
    <div className={className}>
      <div style={{ width: `${pct}%`, height: '100%' }} />
    </div>
  );
}

/** Where the element's content reports its state: a template's `State`
 *  (the look's say) and the widget type's `states` (the default, used only
 *  while no `State` reports that part — `fallback`). The element shows it
 *  on its whole box, frame included (elementVisibility). */
export interface ElementStateSink {
  /** `owner` says the content is idle or not; `null` withdraws. */
  setIdle(owner: object, idle: boolean | null, fallback?: boolean): void;
  /** `owner` watches for changes (true) or stops (false). */
  watchChanges(owner: object, on: boolean, fallback?: boolean): void;
  /** `owner` saw a change. */
  changed(owner: object): void;
}

export const ElementStateContext = createContext<ElementStateSink | null>(null);

/** What an element's content says right now. */
export type ElementState = 'idle' | 'changed' | 'normal';

/**
 * An element's state from its reports: idle while any report says so (the
 * look's reports, else the type's); "changed" for `holdSeconds` after a
 * change; idle wins over a change (user decision 2026-12-21).
 */
export function useElementState(holdSeconds: number): {
  state: ElementState;
  /** A change is being shown (also while idle hides it), for `data-changed`. */
  recent: boolean;
  sink: ElementStateSink;
} {
  const [, bump] = useState(0);
  const reg = useRef({
    idle: new Map<object, { idle: boolean; fallback: boolean }>(),
    watchers: new Map<object, boolean>(),
    until: 0,
  }).current;
  const hold = useRef(holdSeconds);
  hold.current = holdSeconds;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );
  const sink = useMemo<ElementStateSink>(
    () => ({
      setIdle(owner, idle, fallback = false) {
        if (idle === null) reg.idle.delete(owner);
        else reg.idle.set(owner, { idle, fallback });
        bump((n) => n + 1);
      },
      watchChanges(owner, on, fallback = false) {
        if (on) reg.watchers.set(owner, fallback);
        else reg.watchers.delete(owner);
      },
      changed(owner) {
        const fallback = reg.watchers.get(owner);
        if (fallback === undefined) return;
        // The type's changes count only while no look watches for its own.
        if (fallback && [...reg.watchers.values()].some((f) => !f)) return;
        const ms = Math.max(0, hold.current) * 1000;
        reg.until = Date.now() + ms;
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => bump((n) => n + 1), ms + 20);
        bump((n) => n + 1);
      },
    }),
    [reg]
  );
  const reports = [...reg.idle.values()];
  const own = reports.filter((r) => !r.fallback);
  const idle = (own.length ? own : reports).some((r) => r.idle);
  const recent = Date.now() < reg.until;
  return {
    state: idle ? 'idle' : recent ? 'changed' : 'normal',
    recent,
    sink,
  };
}

/** Compares a change key by value (a fresh object each render is no
 *  change). */
const keyOf = (v: unknown): string => {
  try {
    return JSON.stringify(v ?? null);
  } catch {
    return String(v);
  }
};

/**
 * Tells the element what state its content is in, drawing nothing:
 *
 *   <${State} idle=${!spotifyNowPlaying.isPlaying} changed=${spotifyNowPlaying.title} />
 *
 * `idle`: the content is idle. `changed`: a value whose change is a change
 * (the first value is not). The element fades to its Visibility levels and
 * carries `data-idle` / `data-changed`, frame included (user decision
 * 2026-12-21: the content says what state it is in, the element decides how
 * that looks). Either one replaces what the widget type would say.
 */
export function State(props: { idle?: unknown; changed?: unknown }) {
  const sink = useContext(ElementStateContext);
  const owner = useRef({}).current;
  const hasIdle = 'idle' in props;
  const hasChanged = 'changed' in props;
  const idle = !!props.idle;
  const key = keyOf(props.changed);
  const prev = useRef<string | null>(null);
  useLayoutEffect(() => {
    sink?.setIdle(owner, hasIdle ? idle : null);
  }, [sink, owner, hasIdle, idle]);
  useLayoutEffect(() => {
    sink?.watchChanges(owner, hasChanged);
    if (!hasChanged) prev.current = null;
  }, [sink, owner, hasChanged]);
  useLayoutEffect(() => {
    if (!hasChanged) return;
    if (prev.current !== null && prev.current !== key) sink?.changed(owner);
    prev.current = key;
  }, [sink, owner, hasChanged, key]);
  useLayoutEffect(
    () => () => {
      sink?.setIdle(owner, null);
      sink?.watchChanges(owner, false);
    },
    [sink, owner]
  );
  return null;
}

/**
 * The colours of an image — an album cover, an avatar — for a look:
 *
 *   <${ImageColors} src=${spotifyNowPlaying.coverUrl} className="np">…<//>
 *
 * draws a `div` (with `className`) that carries `--img-background`,
 * `--img-accent`, `--img-text` and `--img-accent-text` once the colours are
 * known, and `data-dark` on a dark image; the look's CSS uses them with its own
 * fallback: `background: var(--img-background, var(--sp-bg))`. Given a
 * function child instead it calls it with the colours (`null` until known) and
 * draws nothing of its own. While a new image is read the previous colours
 * stay, so a CSS `transition` blends one song into the next. User decision
 * 2026-12-21: a general look helper, not a field of one widget.
 */
export function ImageColors({
  src,
  className,
  style,
  children,
}: {
  src?: string | null;
  className?: string;
  style?: Record<string, unknown>;
  children?: ReactNode | ((c: ImageColorSet | null) => ReactNode);
}) {
  const [colors, setColors] = useState<ImageColorSet | null>(() =>
    src ? (knownImageColors(src) ?? null) : null
  );
  useEffect(() => {
    if (!src) {
      setColors(null);
      return;
    }
    const hit = knownImageColors(src);
    if (hit !== undefined) {
      setColors(hit);
      return;
    }
    let live = true;
    void loadImageColors(src).then((c) => {
      if (live) setColors(c);
    });
    return () => {
      live = false;
    };
  }, [src]);
  if (typeof children === 'function') return <>{children(colors) ?? null}</>;
  return (
    <div
      className={className}
      style={{ ...style, ...imageColorVars(colors) }}
      data-dark={colors?.dark ? '' : undefined}
    >
      {children}
    </div>
  );
}

export type FeedRender = (
  html: unknown,
  Emote: unknown,
  channels: Record<string, unknown>,
  Countdown: unknown,
  Progress: unknown,
  State: unknown,
  ImageColors: unknown
) => ReactNode;

export interface CompiledTemplate {
  render: FeedRender | null;
  error: string | null;
}

// Compiled templates are cached by source string — `new Function` (the htm
// "compile") runs once per distinct template, then re-renders are cheap.
const _templateCache = new Map<string, CompiledTemplate>();

/**
 * Compile a feed template (JSX-ish htm body) into a render function. The body is
 * interpolated into an htm tagged-template literal and evaluated as JS via
 * `new Function` — htm has no build step. The published fields visible to this
 * consumer are exposed as BARE NAMES via `with(channels)` (so a field labeled
 * `chat` is referenced as `${chat.map(...)}`); the `Emote`, `Countdown`, `Progress`
 * `State` and `ImageColors` helpers are also in scope. Field names must be valid JS identifiers to be referenced bare.
 *
 * NOTE: templates execute as code. This is acceptable under vspark's local /
 * single-user model — no worse than the `browser` compose layer, which already
 * runs arbitrary web content. Revisit before any multi-user / untrusted-import
 * story (see dev-notes/modules/data-channels.md).
 */
export function compileTemplate(src: string): CompiledTemplate {
  const hit = _templateCache.get(src);
  if (hit) return hit;
  let result: CompiledTemplate;
  try {
    // `with` is sloppy-mode only; a `new Function` body is sloppy by default, so
    // it's allowed here and gives bare-name field access without knowing the
    // field set at compile time.
    const fn = new Function(
      'html',
      'Emote',
      'channels',
      'Countdown',
      'Progress',
      'State',
      'ImageColors',
      `with (channels) { return html\`${src}\`; }`
    ) as FeedRender;
    result = { render: fn, error: null };
  } catch (e) {
    result = {
      render: null,
      error: e instanceof Error ? e.message : String(e),
    };
  }
  _templateCache.set(src, result);
  return result;
}

/** Renders the compiled template. The htm tagged-template builds its React
 *  element tree synchronously, so a throw here (a bare field referenced before
 *  its producer has published, or a typo) is caught and rendered as nothing —
 *  and retried on the next data update, rather than latching like an error
 *  boundary would. Real syntax errors are caught at compile time. */
export function FeedContent({
  render,
  channels,
}: {
  render: FeedRender;
  channels: Record<string, unknown>;
}) {
  try {
    return (
      <>
        {render(html, Emote, channels, Countdown, Progress, State, ImageColors)}
      </>
    );
  } catch {
    return null;
  }
}

/** Backstop for any throw that escapes FeedContent's synchronous try/catch
 *  (e.g. a deferred render-phase throw) so a bad template can't white-screen the
 *  host. Reset by remounting (parent keys it on the template source). */
export class FeedErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed) return null;
    return this.props.children;
  }
}

// Default JSX-ish (htm) template + CSS for a new `feed` surface — a chat overlay
// expecting a `set_data` node that publishes a field labeled `chat`. `\${`/`\``
// are escaped so the stored string carries literal `${`/backticks for htm.
export const FEED_DEFAULT_TEMPLATE = `<div className="chat">
  \${(chat || []).map((m) => html\`
    <div className="msg" key=\${m.id}>
      <span className="name" style=\${{ color: m.color || '#fff' }}>\${m.displayName}</span>: <\${Emote} html=\${m.html} />
    </div>
  \`)}
</div>`;

export const FEED_DEFAULT_CSS = `.chat { display:flex; flex-direction:column; justify-content:flex-end; height:100%; gap:6px; padding:12px; box-sizing:border-box; overflow:hidden; font-family:system-ui,sans-serif; }
.msg { background:rgba(0,0,0,.55); border-radius:8px; padding:6px 10px; color:#fff; line-height:1.35; animation:pop .25s ease-out; }
.msg .name { font-weight:700; }
.msg img { height:1.3em; vertical-align:-.25em; }
@keyframes pop { from { opacity:0; transform:translateY(6px); } to { opacity:1; transform:none; } }`;

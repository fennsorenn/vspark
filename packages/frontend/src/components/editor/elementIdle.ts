/**
 * An element's idle state (user decision 2026-12-21): its content says when
 * it is idle — a template's `<${State} idle=${…} />`, e.g. a paused song —
 * and the element decides how that looks. While idle, the element's box
 * (frame included) carries `data-idle` and fades to its "When idle"
 * opacity. Stored at `config.idle`.
 */

export interface ElementIdle {
  /** The element's opacity while idle (0–1; multiplies its own). */
  opacity: number;
  /** The fade in and out, in seconds. */
  fade: number;
}

/** What an element without its own setting does while idle. */
export const DEFAULT_IDLE: ElementIdle = { opacity: 0.4, fade: 0.4 };

/** The element's "When idle" setting, the defaults where unset. */
export function idleOf(
  config: Record<string, unknown> | undefined
): ElementIdle {
  const c = config?.idle;
  const o = c && typeof c === 'object' ? (c as Partial<ElementIdle>) : {};
  const num = (v: unknown, d: number, max: number) =>
    typeof v === 'number' && Number.isFinite(v)
      ? Math.min(max, Math.max(0, v))
      : d;
  return {
    opacity: num(o.opacity, DEFAULT_IDLE.opacity, 1),
    fade: num(o.fade, DEFAULT_IDLE.fade, 10),
  };
}

/** Whether a layer of `kind` can report idle (its content is a template). */
export function reportsIdle(kind: string): boolean {
  return kind === 'feed';
}

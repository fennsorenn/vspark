/**
 * An element's Visibility (user decisions 2026-12-21): its content says what
 * state it is in — idle (no song playing), just changed (a new song, a new
 * follower) or normal — through a look's `<${State} …/>` or its widget
 * type's `states`, and the element decides how visible it is in each. Idle
 * wins over a change. Stored at `config.visibility`; the levels multiply the
 * element's own opacity.
 */
import type { ElementState } from '../../lib/feedTemplate';

export interface ElementVisibility {
  /** Opacity while idle (0–1). */
  idle: number;
  /** Opacity otherwise (0–1). */
  normal: number;
  /** Opacity for `hold` seconds after a change; null: changes show nothing
   *  of their own. */
  changed: number | null;
  /** How long a change shows, in seconds. */
  hold: number;
  /** Fade towards a higher opacity, in seconds. */
  fadeIn: number;
  /** Fade towards a lower opacity, in seconds. */
  fadeOut: number;
}

export const DEFAULT_VISIBILITY: ElementVisibility = {
  idle: 0.4,
  normal: 1,
  changed: null,
  hold: 8,
  fadeIn: 0.3,
  fadeOut: 0.6,
};

/** The opacity "Just changed" starts at when switched on. */
export const DEFAULT_CHANGED_OPACITY = 1;

/** In the editor, a selected element stays at least this visible. */
export const EDITOR_MIN_OPACITY = 0.25;

const num = (v: unknown, d: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v)
    ? Math.min(max, Math.max(0, v))
    : d;

/** The element's Visibility, the defaults where unset. */
export function visibilityOf(
  config: Record<string, unknown> | undefined
): ElementVisibility {
  const c = config?.visibility;
  const o = c && typeof c === 'object' ? (c as Partial<ElementVisibility>) : {};
  const d = DEFAULT_VISIBILITY;
  return {
    idle: num(o.idle, d.idle, 1),
    normal: num(o.normal, d.normal, 1),
    changed:
      o.changed === null || o.changed === undefined
        ? null
        : num(o.changed, 1, 1),
    hold: num(o.hold, d.hold, 600),
    fadeIn: num(o.fadeIn, d.fadeIn, 10),
    fadeOut: num(o.fadeOut, d.fadeOut, 10),
  };
}

/** How visible the element is in `state`. */
export function opacityFor(v: ElementVisibility, state: ElementState): number {
  if (state === 'idle') return v.idle;
  if (state === 'changed' && v.changed !== null) return v.changed;
  return v.normal;
}

/** Whether a layer of `kind` can report a state (its content is a
 *  template). */
export function reportsState(kind: string): boolean {
  return kind === 'feed';
}

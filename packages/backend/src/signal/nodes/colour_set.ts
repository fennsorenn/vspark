import { SignalNode } from '@vspark/shared/signal';
import { Node, type Emitter } from '@vspark/shared/node';
import { eventOut, valueIn, valueOut } from '@vspark/shared/node_decorators';
import {
  defaultSetColours,
  onSetColoursChange,
} from '../../pictures/setColours.js';

/** `#rrggbb` of a set colour (alpha dropped: a light has none). */
const opaque = (hex: string | undefined): string | undefined =>
  hex && /^#[0-9a-f]{8}$/i.test(hex) ? hex.slice(0, 7) : hex;

/**
 * A colour from the project's default colour set — what the topmost theme
 * names as its default, resolved like the editor resolves it (user decision
 * 2026-12-22: 3D nodes get set colours through graphs, colour sets stay a 2D
 * concept). A dynamic set follows its plugin picture source (a song's
 * cover); one following an element's picture uses its fallback here.
 *
 * Boundary node: `changed` fires when the colour changes (a set edited,
 * another song) and once when the graph starts. The project comes from the
 * `_projectId` its graph injects (Logic and behavior graphs).
 */
@SignalNode({
  label: 'Colour Set Colour',
  description:
    'A colour of the project’s default colour set, e.g. accent, accent-2, accent-3, text, surface, backdrop or frame. Fires "changed" when it changes — another song for a set that follows one — and once at start.',
  tags: ['input'],
  color: '#7a5a8a',
})
export class ColourSetColour extends Node {
  static readonly kind = 'colour_set_colour';

  /** The colour's name in the set (`accent`, `accent-2`, `surface`, …). */
  @valueIn('name', 'String') name!: () => unknown;

  @valueOut('colour', 'String') colour = (): string | undefined => this.now();

  @eventOut('changed', 'Trigger') changed!: Emitter<void>;

  private unwatch: (() => void) | null = null;
  private boot: ReturnType<typeof setTimeout> | null = null;
  private last: string | undefined;

  private now(): string | undefined {
    const projectId = this.config?._projectId;
    const name = this.name();
    if (typeof projectId !== 'string' || typeof name !== 'string' || !name)
      return undefined;
    return opaque(defaultSetColours(projectId)[name.trim()]);
  }

  protected override onBind(): void {
    this.boot = setTimeout(() => {
      this.boot = null;
      this.last = this.now();
      this.changed.emit(undefined);
    }, 0);
    this.unwatch = onSetColoursChange(() => {
      const c = this.now();
      if (c === this.last) return;
      this.last = c;
      this.changed.emit(undefined);
    });
  }

  protected override onUnbind(): void {
    if (this.boot !== null) clearTimeout(this.boot);
    this.unwatch?.();
    this.boot = null;
    this.unwatch = null;
  }
}

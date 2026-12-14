import type { CSSProperties } from 'react';

/** How a frame layer draws: CSS borders, or a 9-slice image (`border-image`). */
export type FrameMode = 'css' | 'image';

/** The built-in CSS frame styles; `custom` takes the user's declarations. */
export const FRAME_STYLES = [
  'solid',
  'dashed',
  'double',
  'glow',
  'gradient',
  'custom',
] as const;
export type FrameStyle = (typeof FRAME_STYLES)[number];

export const FRAME_REPEATS = ['stretch', 'repeat', 'round', 'space'] as const;
export type FrameRepeat = (typeof FRAME_REPEATS)[number];

/** A frame layer's `config`. Lengths are px. */
export interface FrameConfig {
  mode?: FrameMode;
  style?: FrameStyle;
  color?: string;
  /** Second colour of the gradient style. */
  color2?: string;
  thickness?: number;
  radius?: number;
  /** `custom`: CSS declarations (`border: 4px solid red; border-radius: 8px`). */
  css?: string;
  /** `image`: how many px of the image's top / right / bottom / left edge form
   *  the frame's corners and sides. */
  slice?: [number, number, number, number];
  /** `image`: how wide the frame is drawn, px. */
  width?: number;
  repeat?: FrameRepeat;
  /** `image`: draw the image's middle too. */
  fill?: boolean;
}

/** The config a new frame layer starts with. */
export const FRAME_DEFAULTS: Required<
  Pick<
    FrameConfig,
    'mode' | 'style' | 'color' | 'color2' | 'thickness' | 'radius'
  >
> &
  Pick<FrameConfig, 'slice' | 'width' | 'repeat' | 'fill'> = {
  mode: 'css',
  style: 'solid',
  color: '#ffffff',
  color2: '#9146ff',
  thickness: 8,
  radius: 0,
  slice: [30, 30, 30, 30],
  width: 30,
  repeat: 'stretch',
  fill: false,
};

const num = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : d;
const str = (v: unknown, d: string): string =>
  typeof v === 'string' && v.trim() !== '' ? v : d;

/** CSS declarations (`a-b: c; d: e`) as a React style object: kebab-case
 *  names become camelCase (`-webkit-x` → `WebkitX`), custom properties stay as
 *  they are. Braces and angle brackets are dropped, so the text can't carry
 *  rules or markup. */
export function parseCssDeclarations(css: string): CSSProperties {
  const out: Record<string, string> = {};
  for (const decl of css.replace(/[{}<>]/g, '').split(';')) {
    const i = decl.indexOf(':');
    if (i <= 0) continue;
    const name = decl.slice(0, i).trim();
    const value = decl.slice(i + 1).trim();
    if (!name || !value || !/^-?-?[a-zA-Z][\w-]*$/.test(name)) continue;
    const key = name.startsWith('--')
      ? name
      : name
          .replace(
            /^-(webkit|moz|ms)-/,
            (_, p: string) => `${p[0].toUpperCase()}${p.slice(1)}-`
          )
          .replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
    out[key] = value;
  }
  return out as CSSProperties;
}

/** The style of a frame layer's element (it fills the layer's box). `url` is
 *  the 9-slice image, when the layer has one. */
export function frameStyle(
  config: Record<string, unknown>,
  url: string | null
): CSSProperties {
  const c = config as FrameConfig;
  const base: CSSProperties = {
    width: '100%',
    height: '100%',
    boxSizing: 'border-box',
    pointerEvents: 'none',
  };
  if (c.mode === 'image') {
    if (!url) return base;
    const slice = Array.isArray(c.slice)
      ? c.slice.map((v) => num(v, 30))
      : (FRAME_DEFAULTS.slice as number[]);
    const width = num(c.width, FRAME_DEFAULTS.width!);
    const repeat = (FRAME_REPEATS as readonly string[]).includes(c.repeat ?? '')
      ? c.repeat
      : 'stretch';
    return {
      ...base,
      borderStyle: 'solid',
      borderWidth: width,
      borderColor: 'transparent',
      borderImageSource: `url("${url.replace(/["\\]/g, '\\$&')}")`,
      borderImageSlice: `${slice.join(' ')}${c.fill ? ' fill' : ''}`,
      borderImageWidth: `${width}px`,
      borderImageRepeat: repeat,
    };
  }
  const style = (FRAME_STYLES as readonly string[]).includes(c.style ?? '')
    ? (c.style as FrameStyle)
    : 'solid';
  if (style === 'custom')
    return { ...base, ...parseCssDeclarations(c.css ?? '') };
  const color = str(c.color, FRAME_DEFAULTS.color);
  const t = num(c.thickness, FRAME_DEFAULTS.thickness);
  const radius = num(c.radius, 0);
  switch (style) {
    case 'gradient':
      // border-image draws the gradient with a see-through middle; it ignores
      // border-radius, so this style has square corners.
      return {
        ...base,
        borderStyle: 'solid',
        borderWidth: t,
        borderImage: `linear-gradient(135deg, ${color}, ${str(c.color2, FRAME_DEFAULTS.color2)}) 1`,
      };
    case 'glow':
      return {
        ...base,
        border: `${t}px solid ${color}`,
        borderRadius: radius,
        boxShadow: `0 0 ${t * 2}px ${color}, inset 0 0 ${t * 2}px ${color}`,
      };
    case 'double':
      // A double border needs at least 3 px to show both lines.
      return {
        ...base,
        border: `${Math.max(3, t)}px double ${color}`,
        borderRadius: radius,
      };
    default:
      return {
        ...base,
        border: `${t}px ${style} ${color}`,
        borderRadius: radius,
      };
  }
}

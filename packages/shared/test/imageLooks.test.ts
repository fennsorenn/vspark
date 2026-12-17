/**
 * Image looks: built-in image looks, the mask colour following the theme, an
 * image element's look and fit, and the look a new image layer starts with.
 */
import { describe, it, expect } from 'vitest';
import {
  BUILTIN_LOOKS,
  DEFAULT_SLOTS,
  IMAGE_LOOK_IDS,
  LOOK_KINDS,
  imageFitSize,
  imageLookRef,
  initialImageLook,
  lookRootProps,
  resolveLookVars,
  type Theme,
} from '../src/looks.js';

const theme = (defaults: Record<string, string | null>, vars = {}): Theme => ({
  id: 't',
  projectId: 'p',
  name: 'T',
  sourceId: '',
  version: '',
  order: 'a',
  own: false,
  vars,
  defaults,
});

describe('image looks', () => {
  it('are built in, a look kind and a default slot', () => {
    const image = BUILTIN_LOOKS.filter((l) => l.kind === 'image');
    expect(image.map((l) => l.id)).toEqual(Object.values(IMAGE_LOOK_IDS));
    expect(LOOK_KINDS).toContain('image');
    expect(DEFAULT_SLOTS).toContainEqual({ key: 'image', lookKind: 'image' });
  });

  it('the mask uses the image and fills it with the theme’s accent', () => {
    const mask = BUILTIN_LOOKS.find((l) => l.id === IMAGE_LOOK_IDS.mask)!;
    expect(mask.css).toContain('var(--image)');
    expect(mask.css).toContain('var(--image-size)');
    const themed = lookRootProps(
      resolveLookVars(mask, {}, [
        theme({}, { accent: { type: 'color', default: '#5e825e' } }),
      ]),
      () => null
    );
    expect(themed.style['--color']).toBe('#5e825e');
    // The element's own colour wins over the theme.
    const own = lookRootProps(
      resolveLookVars(mask, { color: '#ff0000' }, [
        theme({}, { accent: { type: 'color', default: '#5e825e' } }),
      ]),
      () => null
    );
    expect(own.style['--color']).toBe('#ff0000');
  });

  it('an element’s look and fit', () => {
    expect(imageLookRef({ objectFit: 'cover' })).toBeUndefined();
    expect(imageLookRef({ look: null })).toBeUndefined();
    expect(
      imageLookRef({
        look: { id: IMAGE_LOOK_IDS.mask, vars: { color: '#fff' } },
      })
    ).toEqual({ id: IMAGE_LOOK_IDS.mask, vars: { color: '#fff' } });
    expect(imageFitSize('contain')).toBe('contain');
    expect(imageFitSize('fill')).toBe('100% 100%');
    expect(imageFitSize('cover')).toBe('cover');
    expect(imageFitSize(undefined)).toBe('cover');
  });

  it('a new image layer: the theme’s default, else none', () => {
    expect(initialImageLook([])).toBeNull();
    expect(initialImageLook([theme({ image: IMAGE_LOOK_IDS.mask })])).toEqual({
      id: IMAGE_LOOK_IDS.mask,
      vars: {},
    });
    expect(initialImageLook([theme({ image: '' })])).toBeNull();
    expect(initialImageLook([theme({ image: null })])).toBeNull();
  });
});

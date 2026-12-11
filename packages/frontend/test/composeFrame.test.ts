/**
 * Frame layers draw only a frame: a built-in CSS style, custom CSS
 * declarations, or a 9-slice image through border-image.
 */
import { describe, it, expect } from 'vitest';
import {
  frameStyle,
  parseCssDeclarations,
} from '../src/components/editor/composeFrame';

describe('frameStyle — CSS styles', () => {
  it('a solid frame by default', () => {
    const s = frameStyle({}, null);
    expect(s.border).toBe('8px solid #ffffff');
    expect(s.boxSizing).toBe('border-box');
    expect(s.pointerEvents).toBe('none');
  });

  it('dashed with colour, thickness and corners', () => {
    const s = frameStyle(
      { style: 'dashed', color: '#ff0000', thickness: 4, radius: 12 },
      null
    );
    expect(s.border).toBe('4px dashed #ff0000');
    expect(s.borderRadius).toBe(12);
  });

  it('double keeps at least 3 px so both lines show', () => {
    expect(frameStyle({ style: 'double', thickness: 1 }, null).border).toBe(
      '3px double #ffffff'
    );
  });

  it('glow adds an inner and outer shadow in the frame colour', () => {
    const s = frameStyle(
      { style: 'glow', color: '#00ff00', thickness: 5 },
      null
    );
    expect(s.boxShadow).toBe('0 0 10px #00ff00, inset 0 0 10px #00ff00');
  });

  it('gradient draws through border-image with both colours', () => {
    const s = frameStyle(
      { style: 'gradient', color: '#111111', color2: '#222222', thickness: 6 },
      null
    );
    expect(s.borderWidth).toBe(6);
    expect(s.borderImage).toBe('linear-gradient(135deg, #111111, #222222) 1');
  });

  it('an unknown style or negative size falls back safely', () => {
    const s = frameStyle({ style: 'nope', thickness: -3 }, null);
    expect(s.border).toBe('0px solid #ffffff');
  });

  it('custom applies the declarations', () => {
    const s = frameStyle(
      { style: 'custom', css: 'border: 2px solid red; border-radius: 9px' },
      null
    );
    expect(s.border).toBe('2px solid red');
    expect(s.borderRadius).toBe('9px');
  });
});

describe('frameStyle — 9-slice image', () => {
  it('uses border-image with the slices, width and repeat', () => {
    const s = frameStyle(
      {
        mode: 'image',
        slice: [10, 20, 30, 40],
        width: 24,
        repeat: 'round',
        fill: true,
      },
      '/uploads/frame.png'
    );
    expect(s.borderImageSource).toBe('url("/uploads/frame.png")');
    expect(s.borderImageSlice).toBe('10 20 30 40 fill');
    expect(s.borderImageWidth).toBe('24px');
    expect(s.borderWidth).toBe(24);
    expect(s.borderImageRepeat).toBe('round');
  });

  it('defaults to 30 px slices, stretched', () => {
    const s = frameStyle({ mode: 'image' }, '/f.png');
    expect(s.borderImageSlice).toBe('30 30 30 30');
    expect(s.borderImageRepeat).toBe('stretch');
  });

  it('draws nothing without an image', () => {
    expect(
      frameStyle({ mode: 'image' }, null).borderImageSource
    ).toBeUndefined();
  });

  it('escapes quotes in the url', () => {
    expect(frameStyle({ mode: 'image' }, '/a"b.png').borderImageSource).toBe(
      'url("/a\\"b.png")'
    );
  });
});

describe('parseCssDeclarations', () => {
  it('camel-cases names and keeps custom properties', () => {
    expect(
      parseCssDeclarations(
        'box-shadow: 0 0 4px #fff; --glow: red; -webkit-mask-image: none'
      )
    ).toEqual({
      boxShadow: '0 0 4px #fff',
      '--glow': 'red',
      WebkitMaskImage: 'none',
    });
  });

  it('keeps colons inside values', () => {
    expect(parseCssDeclarations('background: url(http://x/y.png)')).toEqual({
      background: 'url(http://x/y.png)',
    });
  });

  it('drops rules, markup and malformed entries', () => {
    expect(
      parseCssDeclarations(
        '} body { color: red } </style><b>; : x; 9a: y; border:; outline: 1px solid'
      )
    ).toEqual({ outline: '1px solid' });
  });
});

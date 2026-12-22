import { describe, it, expect } from 'vitest';
import {
  getParamPathSpec,
  isParamPathValid,
  listAnimatableParamPaths,
  listAllParamPaths,
  paramPathsFor,
  coerceParamValue,
  paramBaseValue,
  type ParamPathSpec,
} from '../src/paramPaths.js';

describe('getParamPathSpec', () => {
  it('resolves a registered path per target kind', () => {
    expect(getParamPathSpec('scene_node', 'position.x')?.type).toBe('Float');
    expect(getParamPathSpec('compose_layer', 'width')?.defaultValue).toBe(100);
  });

  it('returns undefined for an unregistered path', () => {
    expect(getParamPathSpec('scene_node', 'nope')).toBeUndefined();
    // A compose-layer path is not valid under scene_node.
    expect(getParamPathSpec('scene_node', 'width')).toBeUndefined();
  });

  it('registers `visible` as a non-animatable Bool on both target kinds', () => {
    for (const kind of ['scene_node', 'compose_layer'] as const) {
      const spec = getParamPathSpec(kind, 'visible');
      expect(spec).toMatchObject({
        type: 'Bool',
        defaultValue: true,
        animatable: false,
      });
    }
    // Boolean coercion works for graph-driven show/hide values.
    const spec = getParamPathSpec('scene_node', 'visible')!;
    expect(coerceParamValue(spec, false)).toBe(false);
    expect(coerceParamValue(spec, 'true')).toBe(true);
    // Non-animatable → excluded from clip-lane targeting.
    expect(
      listAnimatableParamPaths('scene_node').some((p) => p.path === 'visible')
    ).toBe(false);
  });
});

describe('isParamPathValid', () => {
  it('is true for a registered path with no kind restriction', () => {
    expect(isParamPathValid('scene_node', 'position.x')).toBe(true);
  });

  it('is false for an unregistered path', () => {
    expect(isParamPathValid('scene_node', 'bogus')).toBe(false);
  });

  it('enforces the kinds restriction only when an entityKind is given', () => {
    // text.content is restricted to text_troika / text_canvas.
    expect(isParamPathValid('scene_node', 'text.content', 'text_troika')).toBe(
      true
    );
    expect(isParamPathValid('scene_node', 'text.content', 'mesh')).toBe(false);
    // Without an entityKind the restriction is not applied.
    expect(isParamPathValid('scene_node', 'text.content')).toBe(true);
  });
});

describe('listAnimatableParamPaths', () => {
  it('returns only Float + animatable paths', () => {
    const paths = listAnimatableParamPaths('scene_node');
    expect(paths.length).toBeGreaterThan(0);
    expect(paths.every((p) => p.type === 'Float' && p.animatable)).toBe(true);
    // text.content (String, non-animatable) is excluded.
    expect(paths.some((p) => p.path === 'text.content')).toBe(false);
  });
});

describe('listAllParamPaths', () => {
  it('returns every registered path including non-animatable', () => {
    const all = listAllParamPaths('scene_node');
    expect(all.some((p) => p.path === 'text.content')).toBe(true);
    expect(all.length).toBeGreaterThan(
      listAnimatableParamPaths('scene_node').length
    );
  });
});

describe('coerceParamValue', () => {
  const floatSpec: ParamPathSpec = {
    path: 'x',
    type: 'Float',
    defaultValue: 0,
    animatable: true,
  };
  const strSpec: ParamPathSpec = {
    path: 's',
    type: 'String',
    defaultValue: '',
    animatable: false,
  };
  const boolSpec: ParamPathSpec = {
    path: 'b',
    type: 'Bool',
    defaultValue: false,
    animatable: false,
  };

  it('Float: clamps into the spec range', () => {
    const ranged: ParamPathSpec = {
      path: 'o',
      docPath: 'o',
      type: 'Float',
      defaultValue: 1,
      min: 0,
      max: 1,
      animatable: true,
    };
    expect(coerceParamValue(ranged, -0.5)).toBe(0);
    expect(coerceParamValue(ranged, '3')).toBe(1);
    expect(coerceParamValue(ranged, 0.25)).toBe(0.25);
  });

  it('registers renderer ranges for intensity and opacity', () => {
    expect(getParamPathSpec('scene_node', 'light.intensity')?.min).toBe(0);
    expect(getParamPathSpec('scene_node', 'opacity')).toMatchObject({
      min: 0,
      max: 1,
    });
    expect(getParamPathSpec('compose_layer', 'opacity')).toMatchObject({
      min: 0,
      max: 1,
    });
  });

  it('Float: numbers, numeric strings, booleans → number; else null', () => {
    expect(coerceParamValue(floatSpec, 3.5)).toBe(3.5);
    expect(coerceParamValue(floatSpec, '2.5')).toBe(2.5);
    expect(coerceParamValue(floatSpec, true)).toBe(1);
    expect(coerceParamValue(floatSpec, false)).toBe(0);
    expect(coerceParamValue(floatSpec, 'abc')).toBeNull();
    expect(coerceParamValue(floatSpec, NaN)).toBeNull();
    expect(coerceParamValue(floatSpec, Infinity)).toBeNull();
    expect(coerceParamValue(floatSpec, {})).toBeNull();
  });

  it('String: strings pass; numbers/booleans stringify; else null', () => {
    expect(coerceParamValue(strSpec, 'hi')).toBe('hi');
    expect(coerceParamValue(strSpec, 42)).toBe('42');
    expect(coerceParamValue(strSpec, true)).toBe('true');
    expect(coerceParamValue(strSpec, null)).toBeNull();
    expect(coerceParamValue(strSpec, {})).toBeNull();
  });

  it('Bool: booleans pass; numbers by nonzero; strings by token; else null', () => {
    expect(coerceParamValue(boolSpec, true)).toBe(true);
    expect(coerceParamValue(boolSpec, 0)).toBe(false);
    expect(coerceParamValue(boolSpec, 2)).toBe(true);
    expect(coerceParamValue(boolSpec, 'true')).toBe(true);
    expect(coerceParamValue(boolSpec, '1')).toBe(true);
    expect(coerceParamValue(boolSpec, 'yes')).toBe(true);
    expect(coerceParamValue(boolSpec, 'false')).toBe(false);
    expect(coerceParamValue(boolSpec, 'nope')).toBe(false);
    expect(coerceParamValue(boolSpec, {})).toBeNull();
  });
});

describe('paramPathsFor', () => {
  it('every path of a target kind, or only those of an entity kind', () => {
    const all = paramPathsFor('scene_node').map((s) => s.path);
    expect(all).toContain('text.content');
    expect(all).toContain('light.color');
    const light = paramPathsFor('scene_node', 'light').map((s) => s.path);
    expect(light).toContain('light.intensity');
    expect(light).toContain('opacity');
    expect(light).not.toContain('text.content');
  });
});

describe('paramBaseValue', () => {
  it('reads the saved field behind the path', () => {
    const node = { components: { transform: { sx: 2.5, ry: 0.3 } } };
    expect(paramBaseValue('scene_node', 'scale.x', node)).toBe(2.5);
    expect(paramBaseValue('scene_node', 'rotation.y', node)).toBe(0.3);
    const layer = { x: 40, width: 320, config: { opacity: 0.4 } };
    expect(paramBaseValue('compose_layer', 'x', layer)).toBe(40);
    expect(paramBaseValue('compose_layer', 'width', layer)).toBe(320);
    expect(paramBaseValue('compose_layer', 'opacity', layer)).toBe(0.4);
  });

  it("falls back to the spec's default when the field or entity is missing", () => {
    expect(paramBaseValue('scene_node', 'scale.y', { components: {} })).toBe(1);
    expect(paramBaseValue('scene_node', 'opacity')).toBe(1);
    expect(paramBaseValue('scene_node', 'position.x', null)).toBe(0);
    expect(paramBaseValue('compose_layer', 'height', { height: 'x' })).toBe(
      100
    );
    expect(paramBaseValue('compose_layer', 'opacity', { config: null })).toBe(
      1
    );
  });

  it('is 0 for an unknown path, kind, or non-numeric default', () => {
    expect(paramBaseValue('scene_node', 'nope', {})).toBe(0);
    expect(paramBaseValue('bogus' as 'scene_node', 'position.x', {})).toBe(0);
    // Object.prototype keys are unknown kinds too, not a crash.
    for (const k of ['constructor', 'toString', '__proto__'])
      expect(paramBaseValue(k as 'scene_node', 'position.x', {})).toBe(0);
    expect(
      paramBaseValue('scene_node', 'text.content', {
        components: { text: { content: 'hi' } },
      })
    ).toBe(0);
  });
});

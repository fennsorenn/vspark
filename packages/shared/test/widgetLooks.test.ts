/**
 * Widget looks (themes plan phase 4): a widget type's Template presets as
 * built-in looks — code without the look properties' declarations, one
 * variable per look setting, defaults from the preset, theme values from the
 * shared vocabulary — and a widget's old code read as its look.
 */
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_LOOKS,
  DEFAULT_SLOTS,
  defaultWidgetFrameFor,
  LOOK_KINDS,
  presetLook,
  registerWidgetLooks,
  stripCssVars,
  unregisterWidgetLooks,
  widgetLookFromCode,
  widgetLookSite,
  widgetVarDecls,
} from '../src/looks';
import {
  CHAT_OVERLAY_COMPOSITE,
  CHAT_OVERLAY_3D_COMPOSITE,
  GOAL_COMPOSITE,
  RECENT_EVENTS_COMPOSITE,
  ALERT_COMPOSITE,
  writeCssVar,
  registerCompositeType,
  unregisterCompositeContributions,
  type CompositeTypeDef,
} from '../src/composites';
import { chatLooks, GOAL_LOOKS } from '../src/compositeLooks';

describe('built-in widget looks', () => {
  it('every widget type with presets has its looks, kind and default slot', () => {
    for (const type of [
      'chat_overlay',
      'chat_overlay_3d',
      'goal',
      'countdown',
      'subathon',
      'recent_events',
      'top_supporters',
      'latest_event',
      'top_supporter',
      'ad_break',
    ]) {
      expect(BUILTIN_LOOKS.some((l) => l.kind === type)).toBe(true);
      expect(LOOK_KINDS).toContain(type);
      expect(DEFAULT_SLOTS.some((s) => s.key === type)).toBe(true);
      // A frame slot for each compose widget; 3D widgets have no frame.
      expect(DEFAULT_SLOTS.some((s) => s.key === `${type}_frame`)).toBe(
        type !== 'chat_overlay_3d'
      );
    }
    expect(BUILTIN_LOOKS.some((l) => l.kind === 'alert')).toBe(false);
    expect(widgetLookSite(ALERT_COMPOSITE)).toBeUndefined();
  });

  it('the 3D chat keeps its look under components.feed', () => {
    expect(widgetLookSite(CHAT_OVERLAY_3D_COMPOSITE)?.lookPath).toBe(
      'components.feed.look'
    );
    expect(widgetLookSite(CHAT_OVERLAY_COMPOSITE)?.lookPath).toBe(
      'config.look'
    );
  });

  it('a look has the code without the declarations and the values as defaults', () => {
    const look = presetLook(CHAT_OVERLAY_COMPOSITE, chatLooks('16px')[0]);
    expect(look.id).toBe('builtin:chat_overlay.bubbles');
    expect(look.nameKey).toBe('composites:option.template.bubbles');
    expect(look.css).not.toMatch(/--chat-font\s*:/);
    expect(look.css).toContain('var(--chat-font)');
    expect(look.vars['chat-size']).toMatchObject({
      type: 'length',
      default: '16px',
    });
    expect(look.vars['chat-font']).toMatchObject({
      type: 'font',
      ref: 'font',
      labelKey: 'composites:setting.fontFamily',
    });
    expect(look.vars['chat-bubble']).toMatchObject({
      type: 'color',
      ref: 'surface',
    });
  });

  it('every widget look also has the text and panel extras', () => {
    const look = presetLook(GOAL_COMPOSITE, GOAL_LOOKS[0]);
    expect(look.vars.panel).toMatchObject({ type: 'color', group: 'panel' });
    expect(look.vars.uppercase).toMatchObject({
      type: 'toggle',
      default: false,
    });
    expect(look.vars.border).toMatchObject({ ref: 'border' });
    expect(look.css).toContain('var(--panel-pad)');
    expect(look.css).toContain(':scope[data-uppercase]');
  });

  it('list looks carry the row values; the weight is a choice', () => {
    const d = widgetVarDecls(RECENT_EVENTS_COMPOSITE);
    expect(d['w-weight']).toMatchObject({ type: 'enum' });
    expect(d['w-pad']).toMatchObject({ type: 'length', ref: 'padding' });
  });

  it('strips only the named declarations', () => {
    expect(stripCssVars('.a { --x: 1; --y: 2; color: red; }', ['x'])).toBe(
      '.a { --y: 2; color: red; }'
    );
  });
});

describe('a widget’s code read as its look', () => {
  it('a built-in look keeps only the changed values', () => {
    const p = GOAL_LOOKS[0];
    const css = writeCssVar(p.css, '--w-accent', '#123456');
    expect(
      widgetLookFromCode(GOAL_COMPOSITE, { template: p.template, css })
    ).toEqual({
      look: { id: `builtin:goal.${p.id}`, vars: { 'w-accent': '#123456' } },
    });
  });

  it('custom code keeps its code and its values as its own', () => {
    const r = widgetLookFromCode(GOAL_COMPOSITE, {
      template: '<div className="g">${current}</div>',
      css: '.g { --w-color: #ff0000; color: var(--w-color); }',
    });
    expect(r.look).toEqual({
      id: null,
      vars: { 'w-color': '#ff0000' },
      decls: { 'w-color': expect.objectContaining({ type: 'color' }) },
    });
    expect(r.css).toBe('.g { color: var(--w-color); }');
    expect(r.look.decls?.['w-color']?.ref).toBeUndefined();
  });
});

describe('plugin widget looks', () => {
  const def: CompositeTypeDef = {
    type: 'acme_card',
    rootRtype: 'compose_layer',
    parts: { panel: 'compose_layer' },
    plugin: 'acme',
    settings: [
      {
        key: 'template',
        control: 'template',
        group: 'look',
        presets: [{ id: 'one', template: '', css: '.c { --a-bg: #000; }' }],
        links: [
          { part: 'panel', path: 'config.template' },
          { part: 'panel', path: 'config.css' },
        ],
      },
      {
        key: 'bg',
        control: 'color',
        group: 'look',
        links: [
          {
            part: 'panel',
            path: 'config.css',
            cssVar: '--a-bg',
            themeVar: 'surface',
          },
        ],
      },
    ],
  };
  it('follows the plugin registry', () => {
    registerCompositeType('acme', def);
    expect(BUILTIN_LOOKS.some((l) => l.id === 'builtin:acme_card.one')).toBe(
      true
    );
    unregisterCompositeContributions('acme');
    expect(BUILTIN_LOOKS.some((l) => l.kind === 'acme_card')).toBe(false);
  });
  it('registers and unregisters', () => {
    registerWidgetLooks(def);
    const look = BUILTIN_LOOKS.find((l) => l.id === 'builtin:acme_card.one');
    expect(look?.vars['a-bg']).toMatchObject({
      ref: 'surface',
      labelKey: 'plugin-acme:setting.bg',
      default: '#000',
    });
    expect(look?.nameKey).toBe('plugin-acme:option.template.one');
    unregisterWidgetLooks('acme_card');
    expect(BUILTIN_LOOKS.some((l) => l.kind === 'acme_card')).toBe(false);
    expect(LOOK_KINDS).not.toContain('acme_card');
  });
  it('a compose widget gets a frame slot; it goes with the type', () => {
    registerWidgetLooks(def);
    expect(DEFAULT_SLOTS).toContainEqual({
      key: 'acme_card_frame',
      lookKind: 'frame',
      widget: 'acme_card',
    });
    unregisterWidgetLooks('acme_card');
    expect(DEFAULT_SLOTS.some((s) => s.widget === 'acme_card')).toBe(false);
  });
});

describe("a widget type's default frame", () => {
  const theme = (defaults: Record<string, string | null>) =>
    ({
      id: 't',
      projectId: 'p',
      name: 'T',
      sourceId: '',
      version: '',
      order: 'a0',
      own: false,
      vars: {},
      defaults,
    }) as Parameters<typeof defaultWidgetFrameFor>[1][number];
  it('comes from `<type>_frame`, not from `feed_frame`', () => {
    expect(defaultWidgetFrameFor('goal', [theme({ goal_frame: 'w' })])).toEqual(
      { id: 'w', vars: {} }
    );
    expect(defaultWidgetFrameFor('goal', [theme({ feed_frame: 'w' })])).toEqual(
      { id: null, fromLook: true, vars: {} }
    );
    expect(
      defaultWidgetFrameFor('chat_overlay_3d', [
        theme({ chat_overlay_3d_frame: 'w' }),
      ])
    ).toBeNull();
    expect(
      defaultWidgetFrameFor('nope', [theme({ nope_frame: 'w' })])
    ).toBeNull();
  });
});

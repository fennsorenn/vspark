/**
 * Colour set colours in graphs (user decision 2026-12-22): the
 * `colour_set_colour` node resolves the project's default colour set on the
 * backend — modes, fallbacks and plugin picture sources included — and the
 * `smooth` node eases numbers and colours. Lights take them through the
 * `light.color` / `light.intensity` override paths.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { makeTestApp } from './helpers/testApp.js';
import { buildGraph, pullValue } from './helpers/nodeHarness.js';
import { getMeshCollection } from '../src/mesh/index.js';
import { dataChannelManager } from '../src/data_channels/manager.js';
import {
  pictureColoursOf,
  resetPictureColours,
} from '../src/pictures/colours.js';
import { defaultSetColours } from '../src/pictures/setColours.js';
import {
  registerPictureSource,
  unregisterCompositeContributions,
} from '@vspark/shared/composites';
import { getParamPathSpec } from '@vspark/shared/paramPaths';
import { mkEvent } from '@vspark/shared/signal';
import { putDoc } from './helpers/mesh.js';

const svgUrl = (fill: string) =>
  `data:image/svg+xml;base64,${Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="${fill}"/></svg>`
  ).toString('base64')}`;

/** Whether `hex` is mostly blue. */
const bluish = (hex: unknown) => {
  const h = String(hex);
  const [r, , b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  return b! > r! + 40;
};

describe('colour_set_colour', () => {
  let projectId: string;
  beforeEach(async () => {
    const { app } = await makeTestApp({ mesh: true });
    projectId = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data.id as string;
    putDoc(getMeshCollection('theme')!, {
      id: 't1',
      projectId,
      name: 'Sets',
      sourceId: 'sets',
      version: '1.0.0',
      order: 'a0',
      own: true,
      vars: {},
      defaults: { colours: 'song', colours_fallback: 'red' },
      assets: {},
    });
    const set = (id: string, vars: Record<string, unknown>) =>
      putDoc(getMeshCollection('look')!, {
        id,
        projectId,
        themeId: 't1',
        kind: 'colours',
        name: id,
        template: '',
        css: '',
        vars,
        order: 'a0',
      });
    set('red', {
      mode: { type: 'enum', default: 'explicit' },
      accent: { type: 'color', default: '#cc0000' },
    });
    set('song', {
      mode: { type: 'enum', default: 'dynamic' },
      source: { type: 'text', default: 'demo_song' },
      harmony: { type: 'enum', default: 'mono' },
    });
    registerPictureSource('demo', {
      id: 'demo_song',
      name: 'song',
      picture: (f) => (f.cover as string | undefined) ?? null,
    });
  });
  afterEach(() => {
    unregisterCompositeContributions('demo');
    dataChannelManager.clearAll();
    resetPictureColours();
  });

  it('without a picture the default set falls back', () => {
    expect(
      pullValue('colour_set_colour', 'colour', {
        _projectId: projectId,
        name: 'accent',
      })
    ).toBe('#cc0000');
  });

  it('follows the plugin source’s picture, and says when it changed', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { graph } = buildGraph(
      [
        { id: 'c', kind: 'colour_set_colour' },
        { id: 'sink', kind: 'log' },
      ],
      [
        {
          fromNodeId: 'c',
          fromPort: 'changed',
          toNodeId: 'sink',
          toPort: 'trigger',
        },
        {
          fromNodeId: 'c',
          fromPort: 'colour',
          toNodeId: 'sink',
          toPort: 'inputs',
        },
      ],
      { c: { _projectId: projectId, name: 'accent' } }
    );
    try {
      // Once at start: the fallback's red.
      await new Promise((r) => setTimeout(r, 5));
      expect(log.mock.calls.at(-1)?.at(-1)).toBe('#cc0000');
      // A song with a blue cover: once its picture is read, blue.
      const url = svgUrl('#1030d0');
      dataChannelManager.set('', { cover: url });
      await pictureColoursOf(url);
      await new Promise((r) => setTimeout(r, 5));
      expect(bluish(log.mock.calls.at(-1)?.at(-1))).toBe(true);
      expect(bluish(defaultSetColours(projectId).accent)).toBe(true);
    } finally {
      graph.dispose();
      log.mockRestore();
    }
  });

  it('no project or no name: no colour', () => {
    expect(pullValue('colour_set_colour', 'colour', { name: 'accent' })).toBe(
      undefined
    );
    expect(
      pullValue('colour_set_colour', 'colour', { _projectId: projectId })
    ).toBe(undefined);
  });
});

describe('smooth', () => {
  /** A smooth node pulled on demand, at times we choose. */
  function smoothAt(config: Record<string, unknown>) {
    let t = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => t);
    const { graph } = buildGraph(
      [
        { id: 's', kind: 'smooth' },
        { id: 'trg', kind: 'component_trigger' },
        { id: 'sink', kind: 'log' },
      ],
      [
        {
          fromNodeId: 's',
          fromPort: 'value',
          toNodeId: 'sink',
          toPort: 'inputs',
        },
        {
          fromNodeId: 'trg',
          fromPort: 'trigger',
          toNodeId: 'sink',
          toPort: 'trigger',
        },
      ],
      { s: config }
    );
    vi.spyOn(console, 'log').mockImplementation(() => {});
    return (at: number) => {
      t = at;
      graph.fire('trg', 'trigger', mkEvent(undefined));
      return (graph.peekInput('sink', 'inputs') as unknown[])[0];
    };
  }
  afterEach(() => vi.restoreAllMocks());

  it('eases a number: 95 % of the way after `time`', () => {
    const cfg: Record<string, unknown> = { value: 0, time: 1 };
    const pull = smoothAt(cfg);
    expect(pull(1000)).toBe(0);
    cfg.value = 100;
    expect(pull(2000)).toBeCloseTo(95, 0);
  });

  it('eases a colour through OKLab; time 0 passes through', () => {
    const cfg: Record<string, unknown> = { value: '#ff0000', time: 1 };
    const pull = smoothAt(cfg);
    expect(pull(1000)).toBe('#ff0000');
    cfg.value = '#0000ff';
    const mid = String(pull(1200));
    expect(mid).not.toBe('#ff0000');
    expect(mid).not.toBe('#0000ff');
    cfg.time = 0;
    expect(pull(1300)).toBe('#0000ff');
  });
});

describe('light override paths', () => {
  it('a light’s colour and intensity can be set', () => {
    expect(getParamPathSpec('scene_node', 'light.color')?.type).toBe('String');
    expect(getParamPathSpec('scene_node', 'light.intensity')?.type).toBe(
      'Float'
    );
  });
});

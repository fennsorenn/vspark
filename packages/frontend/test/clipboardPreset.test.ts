/**
 * One clipboard format for node / layer presets: Ctrl+C, the preset library
 * and the tree menus all write a wrapped `scene-node` / `compose-layer` item,
 * every paste reads one through `clipboardPreset`, and a bare preset JSON
 * (older versions, preset files) still pastes. Ctrl+V and the library route
 * the preset by its rootKind (`instantiatePresetAtSelection`).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const api = vi.hoisted(() => ({
  instantiatePreset: vi.fn(async () => ({
    rootId: 'new',
    idMap: {},
    missingAssets: [],
  })),
}));
vi.mock('../src/api/client', async (orig) => ({
  ...(await orig<object>()),
  instantiatePreset: api.instantiatePreset,
}));
vi.mock('../src/mesh/compose', async (orig) => ({
  ...(await orig<object>()),
  composeLayersNow: () => [
    { id: 'L1', rootComposeSceneId: 'CS1' },
    { id: 'L2', rootComposeSceneId: 'CS2' },
  ],
}));

import {
  clipboardOf,
  clipboardPreset,
  hasOwnClipboardKeys,
  OWN_CLIPBOARD_KEYS_CLASS,
  parseClipboardJson,
  pasteLatestFromClipboard,
  presetClipboardItem,
  writeClipboard,
  type ClipboardPayload,
} from '../src/clipboard';
import { instantiatePresetAtSelection } from '../src/pastePreset';
import { useProjectStore } from '../src/store/projectStore';
import { useSelectionStore } from '../src/store/selectionStore';
import { useComposeViewStore } from '../src/store/composeViewStore';

const scenePreset = {
  format: 'vspark.preset.v2',
  rootKind: 'scene_node',
  entities: [],
};
const layerPreset = {
  format: 'vspark.preset.v2',
  rootKind: 'compose_layer',
  entities: [],
};

describe('preset clipboard items', () => {
  it('a copied preset becomes a scene-node or compose-layer item', () => {
    expect(presetClipboardItem(scenePreset).kind).toBe('scene-node');
    expect(presetClipboardItem(layerPreset).kind).toBe('compose-layer');
  });

  it('what Ctrl+C writes is what the tree paste reads, and back', async () => {
    // Ctrl+C / the library write through writeClipboard.
    const json = await writeClipboard(presetClipboardItem(layerPreset));
    const parsed = parseClipboardJson(json);
    // The tree's paste checks the item kind.
    expect(parsed?.kind).toBe('compose-layer');
    // Ctrl+V reads the preset back out.
    expect(clipboardPreset(parsed)).toEqual(layerPreset);
  });

  it('a bare preset JSON on the OS clipboard still pastes', () => {
    const parsed = parseClipboardJson(JSON.stringify(scenePreset));
    expect(parsed).toEqual({ kind: 'scene-node', preset: scenePreset });
    expect(clipboardPreset(parsed)).toEqual(scenePreset);
  });

  it('other formats and other items give no preset', () => {
    expect(
      parseClipboardJson(JSON.stringify({ format: 'something.else' }))
    ).toBeNull();
    const effect = {
      kind: 'camera-effect',
      effect: {},
    } as unknown as ClipboardPayload;
    expect(clipboardPreset(effect)).toBeNull();
    expect(clipboardPreset(null)).toBeNull();
    expect(
      clipboardPreset(clipboardOf([effect, presetClipboardItem(scenePreset)]))
    ).toEqual(scenePreset);
  });
});

describe('instantiatePresetAtSelection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useProjectStore.setState({ projectId: 'P', activeSceneId: 'S' });
    useSelectionStore.setState({
      selectedNodeId: 'N',
      selectedComposeLayerId: null,
    });
    useComposeViewStore.setState({ activeComposeSceneId: 'CS1' });
  });

  it('puts a scene preset under the selected node of the active scene', async () => {
    await instantiatePresetAtSelection(scenePreset);
    expect(api.instantiatePreset).toHaveBeenCalledWith(
      scenePreset,
      'P',
      'S',
      null,
      'N'
    );
  });

  it('puts a layer preset into the active compose scene', async () => {
    useSelectionStore.setState({ selectedComposeLayerId: 'L1' });
    await instantiatePresetAtSelection(layerPreset);
    expect(api.instantiatePreset).toHaveBeenCalledWith(
      layerPreset,
      'P',
      '',
      'CS1',
      'L1'
    );
  });

  it('does not nest a layer under a selected layer of another scene', async () => {
    useSelectionStore.setState({ selectedComposeLayerId: 'L2' });
    await instantiatePresetAtSelection(layerPreset);
    expect(api.instantiatePreset).toHaveBeenCalledWith(
      layerPreset,
      'P',
      '',
      'CS1',
      null
    );
  });

  it('ignores a payload that is not a preset', async () => {
    expect(await instantiatePresetAtSelection({ format: 'x' })).toBeNull();
    expect(await instantiatePresetAtSelection(null)).toBeNull();
    expect(api.instantiatePreset).not.toHaveBeenCalled();
  });
});

describe('pasteLatestFromClipboard', () => {
  let osText = '';
  let readFails = false;
  let writeFails = false;
  beforeEach(() => {
    osText = '';
    readFails = false;
    writeFails = false;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (t: string) => {
          if (writeFails) throw new Error('denied');
          osText = t;
        },
        readText: async () => {
          if (readFails) throw new Error('denied');
          return osText;
        },
      },
    });
  });

  it('a copy made elsewhere wins over a stale item in this tab', async () => {
    const stale = presetClipboardItem(scenePreset);
    await writeClipboard(stale);
    // Another tab, or a preset file's text, replaces the OS clipboard.
    osText = JSON.stringify(layerPreset);
    expect(clipboardPreset(await pasteLatestFromClipboard(stale))).toEqual(
      layerPreset
    );
  });

  it('foreign OS clipboard text pastes nothing, not the stale item', async () => {
    const stale = presetClipboardItem(scenePreset);
    await writeClipboard(stale);
    osText = 'some text';
    expect(await pasteLatestFromClipboard(stale)).toBeNull();
  });

  it('falls back to the in-memory item when the OS clipboard is unusable', async () => {
    const mem = presetClipboardItem(scenePreset);
    readFails = true;
    expect(await pasteLatestFromClipboard(mem)).toBe(mem);
    readFails = false;
    writeFails = true;
    osText = JSON.stringify(layerPreset);
    await writeClipboard(mem);
    expect(await pasteLatestFromClipboard(mem)).toBe(mem);
  });
});

describe('hasOwnClipboardKeys', () => {
  it('is true inside the signal-graph canvas only', () => {
    const canvas = document.createElement('div');
    canvas.className = OWN_CLIPBOARD_KEYS_CLASS;
    const inner = document.createElement('div');
    canvas.appendChild(inner);
    document.body.appendChild(canvas);
    expect(hasOwnClipboardKeys(canvas)).toBe(true);
    expect(hasOwnClipboardKeys(inner)).toBe(true);
    expect(hasOwnClipboardKeys(document.body)).toBe(false);
    expect(hasOwnClipboardKeys(null)).toBe(false);
    canvas.remove();
  });
});

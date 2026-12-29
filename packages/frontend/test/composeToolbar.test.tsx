/**
 * The compose canvas toolbar (COMP-1…4): Scene settings and Add to OBS open
 * popovers (decision 33) while the layer selection stays, the resolution opens
 * the settings too, Snap and Attach to bone are labelled toggles, the zoom
 * buttons call the view, and ↗ Viewer links to the scene's viewer.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  act,
  renderWithProviders,
  screen,
  fireEvent,
  i18n,
} from './helpers/render';
import { seedEditor, testPeer } from './helpers/mesh';
import { useSelectionStore } from '../src/store/selectionStore';
import { useComposeViewStore } from '../src/store/composeViewStore';
import type { ComposeLayerRecord } from '../src/api/client';
import { ComposeToolbar } from '../src/components/editor/ComposeToolbar';

const tc = (key: string, opts?: Record<string, unknown>) =>
  i18n.t(key, { ns: 'compose', ...opts });

const scene = {
  id: 'cs1',
  projectId: 'p1',
  rootComposeSceneId: null,
  cameraNodeId: null,
  parentId: null,
  name: 'Main Output',
  kind: 'compose_scene',
  assetId: null,
  config: {},
  x: 0,
  y: 0,
  width: 1920,
  height: 1080,
  rotation: 0,
  anchorH: 'left',
  anchorV: 'top',
  visible: true,
} as unknown as ComposeLayerRecord;

const q = (sel: string) => document.querySelector(sel) as HTMLElement | null;

function renderToolbar(scale = 0.4) {
  const calls = {
    onZoomOut: vi.fn(),
    onZoomIn: vi.fn(),
    onZoom100: vi.fn(),
    onFit: vi.fn(),
  };
  renderWithProviders(
    <ComposeToolbar
      scene={scene}
      canonW={1920}
      canonH={1080}
      layerCount={4}
      scale={scale}
      {...calls}
    />
  );
  return calls;
}

describe('ComposeToolbar', () => {
  beforeEach(() => {
    seedEditor({ projectId: 'p1', composeScenes: [scene], assets: [] });
    useSelectionStore.setState({ selectedComposeLayerId: 'l1' });
    useComposeViewStore.setState({
      composeSnapEnabled: true,
      composeAttachEnabled: false,
    });
  });

  it('shows the scene name, resolution and layer count', () => {
    renderToolbar();
    expect(screen.getByText('Main Output')).toBeTruthy();
    expect(q('.vs-compose-resolution-button')?.textContent).toBe('1920 × 1080');
    expect(screen.getByText(tc('view.layerCount', { count: 4 }))).toBeTruthy();
  });

  it('Snap and Attach to bone are labelled toggles with aria-pressed', () => {
    renderToolbar();
    const snap = q('.vs-compose-snap-toggle')!;
    const attach = q('.vs-compose-attach-toggle')!;
    expect(snap.textContent).toBe(tc('view.snap'));
    expect(attach.textContent).toBe(tc('view.attach'));
    expect(snap.getAttribute('aria-pressed')).toBe('true');
    expect(attach.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(snap);
    fireEvent.click(attach);
    expect(useComposeViewStore.getState().composeSnapEnabled).toBe(false);
    expect(useComposeViewStore.getState().composeAttachEnabled).toBe(true);
    expect(snap.getAttribute('aria-pressed')).toBe('false');
    expect(attach.getAttribute('aria-pressed')).toBe('true');
  });

  it('zoom buttons drive the view and the label shows the real scale', () => {
    const calls = renderToolbar(0.4166);
    expect(q('.vs-compose-zoom-reset')?.textContent).toBe('42%');
    fireEvent.click(q('.vs-compose-zoom-in')!);
    fireEvent.click(q('.vs-compose-zoom-out')!);
    fireEvent.click(q('.vs-compose-zoom-reset')!);
    fireEvent.click(q('.vs-compose-zoom-fit')!);
    expect(calls.onZoomIn).toHaveBeenCalledTimes(1);
    expect(calls.onZoomOut).toHaveBeenCalledTimes(1);
    expect(calls.onZoom100).toHaveBeenCalledTimes(1);
    expect(calls.onFit).toHaveBeenCalledTimes(1);
  });

  it('Scene settings opens the scene settings in a popover and keeps the selection', () => {
    renderToolbar();
    expect(q('.vs-compose-scene-settings-popover')).toBeNull();
    fireEvent.click(q('.vs-compose-scene-settings')!);
    const pop = q('.vs-compose-scene-settings-popover')!;
    expect(pop).not.toBeNull();
    expect(pop.querySelector('.vs-compose-resolution')).not.toBeNull();
    expect(pop.querySelector('.vs-compose-add-to-obs')).not.toBeNull();
    expect(useSelectionStore.getState().selectedComposeLayerId).toBe('l1');
    // A second click closes it.
    fireEvent.click(q('.vs-compose-scene-settings')!);
    expect(q('.vs-compose-scene-settings-popover')).toBeNull();
  });

  it('the resolution opens the scene settings too; Escape and an outside press close it', () => {
    renderToolbar();
    fireEvent.click(q('.vs-compose-resolution-button')!);
    expect(q('.vs-compose-scene-settings-popover')).not.toBeNull();
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(q('.vs-compose-scene-settings-popover')).toBeNull();
    fireEvent.click(q('.vs-compose-resolution-button')!);
    fireEvent.pointerDown(document.body);
    expect(q('.vs-compose-scene-settings-popover')).toBeNull();
  });

  it('a press on the canvas closes it even though the canvas cancels its pointerdown', () => {
    renderToolbar();
    // Like ComposeEventCapture / the pan handler: preventDefault on pointerdown,
    // so the browser sends no mousedown.
    const canvas = document.createElement('div');
    canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    document.body.appendChild(canvas);
    fireEvent.click(q('.vs-compose-scene-settings')!);
    expect(q('.vs-compose-scene-settings-popover')).not.toBeNull();
    fireEvent.pointerDown(canvas);
    expect(q('.vs-compose-scene-settings-popover')).toBeNull();
    canvas.remove();
  });

  it('a press inside the popover leaves it open', () => {
    renderToolbar();
    fireEvent.click(q('.vs-compose-scene-settings')!);
    fireEvent.pointerDown(q('.vs-compose-scene-name')!);
    expect(q('.vs-compose-scene-settings-popover')).not.toBeNull();
  });

  /** The committed name (not a preview). */
  const name = () =>
    testPeer().store().get<ComposeLayerRecord>('compose_layer', 'cs1')?.name;

  /** Open the settings, type a new name and leave the field focused. */
  const typeName = (value: string) => {
    fireEvent.click(q('.vs-compose-scene-settings')!);
    const input = q('.vs-compose-scene-name') as HTMLInputElement;
    input.focus();
    fireEvent.change(input, { target: { value } });
    expect(document.activeElement).toBe(input);
    // Typing only previews.
    expect(name()).toBe('Main Output');
  };

  it('closing with an outside press commits the name being typed', () => {
    renderToolbar();
    typeName('Renamed');
    fireEvent.pointerDown(document.body);
    expect(q('.vs-compose-scene-settings-popover')).toBeNull();
    expect(name()).toBe('Renamed');
  });

  it('closing with Escape commits the name being typed', () => {
    renderToolbar();
    typeName('Renamed by Escape');
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(q('.vs-compose-scene-settings-popover')).toBeNull();
    expect(name()).toBe('Renamed by Escape');
  });

  it('closing with a second click of the button commits the name being typed', () => {
    renderToolbar();
    typeName('Renamed by toggle');
    fireEvent.click(q('.vs-compose-scene-settings')!);
    expect(q('.vs-compose-scene-settings-popover')).toBeNull();
    expect(name()).toBe('Renamed by toggle');
  });

  it('Add to OBS opens the Add to OBS section in a popover', () => {
    renderToolbar();
    fireEvent.click(q('.vs-compose-toolbar-add-to-obs')!);
    const pop = q('.vs-compose-add-to-obs-popover')!;
    expect(pop).not.toBeNull();
    expect(pop.querySelector('.vs-compose-add-to-obs-target')).not.toBeNull();
    // OBS isn't connected: the set-up link is offered.
    expect(pop.querySelector('.vs-compose-add-to-obs-setup')).not.toBeNull();
  });

  it('↗ Viewer links to the scene viewer in a new tab', () => {
    renderToolbar();
    const a = q('.vs-compose-open-viewer') as HTMLAnchorElement;
    expect(a.getAttribute('href')).toBe('/viewer/p1/compose/cs1');
    expect(a.getAttribute('target')).toBe('_blank');
  });
});

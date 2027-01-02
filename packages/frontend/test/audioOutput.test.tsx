/**
 * Project audio output, page side: what a page plays under the project's
 * audio route, what the audio page plays, and the Audio tab of Settings
 * (workstream I, dev-notes/plans/setup-session-fixes.md).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { act, screen } from '@testing-library/react';
import { renderWithProviders, userEvent } from './helpers/render';
import { testPeer, hold } from './helpers/mesh';
import { useProjectStore } from '../src/store/projectStore';
import { outputFor } from '../src/audio/output';
import { audioEntities } from '../src/pages/AudioPage';
import { AudioPanel, deviceLabels } from '../src/components/editor/AudioPanel';
import type {
  AudioRouteDoc,
  ViewerPresenceDoc,
} from '@vspark/shared/audioOutput';
import { typedCollection, RUNTIME } from '@vspark/shared/models';
import { putDoc } from './helpers/mesh';
import { asDoc } from '../../shared/test/helpers/docs';
import { parentIdOf } from '../src/mesh/tree';

const route = (r: Partial<AudioRouteDoc>): AudioRouteDoc => ({
  id: 'ar:P',
  projectId: 'P',
  media: [],
  cues: null,
  scenes: [],
  device: null,
  note: null,
  ...r,
});

describe('outputFor', () => {
  it('plays everything without a route (a server that does not route)', () => {
    expect(outputFor(undefined, 'vp:me', 'obs', [])).toEqual({
      media: true,
      cues: true,
      sinkId: null,
    });
  });

  it('plays only what the route gives this page', () => {
    const r = route({ media: ['vp:me', 'vp:other'], cues: 'vp:other' });
    expect(outputFor(r, 'vp:me', 'obs', [])).toMatchObject({
      media: true,
      cues: false,
    });
    expect(outputFor(r, 'vp:x', 'obs', [])).toMatchObject({
      media: false,
      cues: false,
    });
  });

  it('an output window finds the chosen device by its label', () => {
    const r = route({ media: ['vp:me'], device: 'Cable' });
    const devices = [{ id: 'dev-7', label: 'Cable' }];
    expect(outputFor(r, 'vp:me', 'window', devices).sinkId).toBe('dev-7');
    // Only output windows choose a device; a gone device = default.
    expect(outputFor(r, 'vp:me', 'obs', devices).sinkId).toBeNull();
    expect(outputFor(r, 'vp:me', 'window', []).sinkId).toBeNull();
  });
});

describe('audioEntities', () => {
  const layer = (
    id: string,
    kind: string,
    scene: string,
    extra: Record<string, unknown> = {}
  ) =>
    asDoc('compose_layer', {
      id,
      kind,
      rootComposeSceneId: scene,
      assetId: 'a1',
      cameraNodeId: null,
      config: {},
      ...extra,
    });
  const assets = [{ id: 'a1', url: '/a1.webm' }] as never;

  it('collects media of the scenes, their includes and their 3D cameras, once each', () => {
    const layers = [
      layer('v', 'video', 'S1'),
      layer('img', 'image', 'S1'),
      layer('inc', 'scene_include', 'S1', {
        config: { includeSceneId: 'S2' },
      }),
      layer('a', 'audio', 'S2', { config: { loop: true } }),
      layer('cam', 'camera_view', 'S1', { cameraNodeId: 'C' }),
      layer('cam2', 'camera_view', 'S2', { cameraNodeId: 'C' }),
      layer('other', 'video', 'S9'),
    ];
    const nodes = [
      { id: 'C', rootSceneNodeId: 'R', components: {} },
      {
        id: 'n-audio',
        rootSceneNodeId: 'R',
        components: { audio: { sourceUrl: '/s.mp3', volume: 0.5 } },
      },
      {
        id: 'n-video',
        rootSceneNodeId: 'R',
        components: { video: { sourceUrl: '/v.mp4', muted: false } },
      },
    ].map((n) => asDoc('scene_node', n));
    const out = audioEntities(['S1'], layers, nodes, assets);
    expect(out.map((e) => e.targetId).sort()).toEqual([
      'a',
      'n-audio',
      'n-video',
      'v',
    ]);
    expect(out.find((e) => e.targetId === 'v')).toMatchObject({
      kind: 'video',
      muted: true,
      loop: true,
    });
    expect(out.find((e) => e.targetId === 'a')).toMatchObject({
      kind: 'audio',
      muted: false,
      loop: true,
    });
    expect(out.find((e) => e.targetId === 'n-video')?.muted).toBe(false);
  });
});

describe('Audio tab', () => {
  beforeEach(() => {
    act(() => useProjectStore.setState({ projectId: 'P' }));
  });

  const presence = (p: Partial<ViewerPresenceDoc>) =>
    putDoc(
      typedCollection<ViewerPresenceDoc>(testPeer(), 'viewer_presence'),
      {
        projectId: 'P',
        page: 'compose',
        sceneId: null,
        source: 'browser',
        obsActive: null,
        ...p,
      } as ViewerPresenceDoc,
      { channel: RUNTIME }
    );

  it('lists output devices of output windows only', () => {
    expect(
      deviceLabels([
        { source: 'window', devices: [{ id: '1', label: 'B' }] },
        { source: 'obs', devices: [{ id: '2', label: 'X' }] },
        { source: 'window', devices: [{ id: '3', label: 'A' }] },
      ] as never)
    ).toEqual(['A', 'B']);
  });

  it('saves the mode and the device, and shows what plays', async () => {
    hold('project', 'P');
    presence({
      id: 'vp:w',
      source: 'window',
      page: 'audio',
      devices: [{ id: 'd1', label: 'Virtual Cable' }],
    });
    putDoc(
      typedCollection<AudioRouteDoc>(testPeer(), 'audio_route'),
      route({ media: ['vp:w'], cues: 'vp:w' }),
      {
        channel: RUNTIME,
      }
    );
    const { container } = renderWithProviders(<AudioPanel />);
    await userEvent.click(
      container.querySelector('.vs-audio-mode-app') as HTMLElement
    );
    const settings = () =>
      testPeer().collection('audio_settings').get('as:P') as
        | Record<string, unknown>
        | undefined;
    expect(settings()).toMatchObject({ mode: 'app' });
    expect(parentIdOf(settings())).toBe('P');
    await userEvent.selectOptions(
      container.querySelector('.vs-audio-device') as HTMLSelectElement,
      'Virtual Cable'
    );
    expect(settings()?.device).toBe('Virtual Cable');
    expect(screen.getByText('Audio page (output window)')).toBeTruthy();
  });

  it('warns when several scenes are picked by hand', async () => {
    putDoc(testPeer().collection('compose_layer'), {
      id: 'S1',
      projectId: 'P',
      kind: 'compose_scene',
      name: 'Main',
      rootComposeSceneId: null,
      parentId: null,
      config: {},
    });
    putDoc(testPeer().collection('compose_layer'), {
      id: 'S2',
      projectId: 'P',
      kind: 'compose_scene',
      name: 'Break',
      rootComposeSceneId: null,
      parentId: null,
      config: {},
    });
    const { container } = renderWithProviders(<AudioPanel />);
    await userEvent.click(
      container.querySelector('.vs-audio-mode-manual') as HTMLElement
    );
    const boxes = container.querySelectorAll('.vs-audio-scene');
    expect(boxes).toHaveLength(2);
    await userEvent.click(boxes[0] as HTMLElement);
    expect(screen.queryByRole('note')).toBeNull();
    await userEvent.click(boxes[1] as HTMLElement);
    expect(screen.getByRole('note').textContent).toMatch(/heard twice/);
  });
});

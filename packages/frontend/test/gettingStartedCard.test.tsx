/**
 * The Getting started card (UX B22, MAIN-15): shown over the 3D view of a new
 * project, ticks its steps off from the mesh documents, remembers Hide (and
 * finishing) per project in this browser, and lets clicks through to the
 * viewport outside its buttons.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  i18n,
  renderWithProviders,
  screen,
} from './helpers/render';
import { seedEditor, testPeer } from './helpers/mesh';

vi.mock('../src/lib/uiHighlight', () => ({
  highlightControl: vi.fn(() => true),
}));

import { highlightControl } from '../src/lib/uiHighlight';
import {
  GettingStartedCard,
  gettingStartedDone,
  isNewProject,
} from '../src/components/editor/GettingStartedCard';
import { useLayoutStore } from '../src/store/layoutStore';
import { useHelpStore } from '../src/help/helpStore';
import type { ProjectDoc } from '../src/mesh/projects';
import { typedCollection, RUNTIME } from '@vspark/shared/models';
import { putDoc } from './helpers/mesh';
import { asDoc } from '../../shared/test/helpers/docs';

const te = (key: string) => i18n.t(key, { ns: 'editor' });

const project = (createdAt: string) =>
  act(() => {
    putDoc(typedCollection<ProjectDoc>(testPeer(), 'project'), {
      id: 'p1',
      name: 'Fresh',
      description: '',
      active: true,
      createdAt,
    } as ProjectDoc);
  });

const node = (id: string, kind: string, filePath: string | null = null) => ({
  id,
  name: id,
  kind,
  filePath,
  parentId: 'sc1',
  rootSceneNodeId: 'sc1',
  components: {},
  properties: {},
});

const obsConnected = () =>
  act(() => {
    putDoc(
      testPeer().collection('server_status'),
      {
        id: 'obs_connection:c1',
        kind: 'obs_connection',
        key: 'c1',
        projectId: 'p1',
        status: 'connected',
        message: null,
      },
      { channel: RUNTIME }
    );
  });

const on = (nodeId: string, kind: string, enabled: boolean) =>
  asDoc('behavior', { id: `${kind}:${nodeId}`, nodeId, kind, enabled });

const card = () => document.querySelector('.vs-getting-started');
const doneSteps = () =>
  [...document.querySelectorAll('.vs-getting-started li[data-done]')].length;

describe('gettingStartedDone', () => {
  it('derives each step from nodes, behaviors and OBS', () => {
    expect(gettingStartedDone([], [], false)).toEqual({
      avatar: false,
      model: false,
      tracking: false,
      obs: false,
    });
    const nodes = [
      { id: 'a', kind: 'avatar', filePath: '/a.vrm' },
      { id: 'cam', kind: 'camera' },
    ];
    expect(
      gettingStartedDone(nodes, [on('a', 'mediapipe_tracker', true)], true)
    ).toEqual({ avatar: true, model: true, tracking: true, obs: true });
  });

  it('ignores peers’ projected nodes, non-tracking and disabled behaviors', () => {
    const d = gettingStartedDone(
      [
        { id: 'r', kind: 'avatar', filePath: '/r.vrm', remote: true },
        { id: 'a', kind: 'avatar', filePath: null },
        { id: 'cam', kind: 'camera' },
      ],
      [
        on('a', 'breathing', true),
        on('a', 'vmc_receiver', false),
        on('cam', 'vmc_receiver', true),
        on('r', 'vmc_receiver', true),
      ],
      false
    );
    expect(d).toEqual({
      avatar: true,
      model: false,
      tracking: false,
      obs: false,
    });
  });

  it('counts a Live2D avatar', () => {
    expect(
      gettingStartedDone(
        [{ id: 'l', kind: 'live2d', filePath: '/m.json' }],
        [],
        false
      ).model
    ).toBe(true);
  });
});

describe('isNewProject', () => {
  it('is true from the day the card shipped on, in either date format', () => {
    expect(isNewProject('2026-12-28 09:00:00')).toBe(true);
    expect(isNewProject('2027-03-01T10:00:00.000Z')).toBe(true);
    expect(isNewProject('2026-11-02 09:00:00')).toBe(false);
    expect(isNewProject(undefined)).toBe(false);
  });
});

describe('GettingStartedCard', () => {
  beforeEach(() => {
    localStorage.removeItem('vspark.gettingStarted.p1');
    useHelpStore.setState({ open: false, topic: null, anchor: null });
    seedEditor({
      projectId: 'p1',
      leftTab: 'scene',
      scenes: [{ id: 'sc1', name: 'Stage' }],
      nodes: [node('cam1', 'camera')],
    });
  });

  it('does not show in a project made before the card existed', () => {
    project('2026-06-01 12:00:00');
    renderWithProviders(<GettingStartedCard projectId="p1" />);
    expect(card()).toBeNull();
  });

  it('ticks steps off live from the documents', () => {
    project('2026-12-28 12:00:00');
    renderWithProviders(<GettingStartedCard projectId="p1" />);
    expect(card()).toBeTruthy();
    expect(screen.getByText(te('gettingStarted.title'))).toBeTruthy();
    expect(doneSteps()).toBe(0);
    expect(
      document.querySelectorAll('[class*="vs-getting-started-show-"]')
    ).toHaveLength(4);
    act(() =>
      seedEditor({
        nodes: [node('cam1', 'camera'), node('av1', 'avatar', '/av.vrm')],
      })
    );
    expect(doneSteps()).toBe(2);
    expect(
      document.querySelector('.vs-getting-started-show-avatar')
    ).toBeNull();
    act(() =>
      seedEditor({
        behaviors: [
          {
            id: 'b1',
            nodeId: 'av1',
            kind: 'vmc_receiver',
            enabled: true,
            config: {},
          },
        ],
      })
    );
    expect(doneSteps()).toBe(3);
  });

  it('lets clicks through outside its buttons', () => {
    project('2026-12-28 12:00:00');
    renderWithProviders(<GettingStartedCard projectId="p1" />);
    expect((card() as HTMLElement).style.pointerEvents).toBe('none');
    const hide = document.querySelector(
      '.vs-getting-started-hide'
    ) as HTMLElement;
    expect(hide.style.pointerEvents).toBe('auto');
  });

  it('Hide is remembered per project in this browser', () => {
    project('2026-12-28 12:00:00');
    const { unmount } = renderWithProviders(
      <GettingStartedCard projectId="p1" />
    );
    fireEvent.click(
      document.querySelector('.vs-getting-started-hide') as HTMLElement
    );
    expect(card()).toBeNull();
    expect(localStorage.getItem('vspark.gettingStarted.p1')).toBe('hidden');
    unmount();
    renderWithProviders(<GettingStartedCard projectId="p1" />);
    expect(card()).toBeNull();
  });

  it('goes for good once every step is done', () => {
    project('2026-12-28 12:00:00');
    seedEditor({
      nodes: [node('av1', 'avatar', '/av.vrm')],
      behaviors: [
        {
          id: 'b1',
          nodeId: 'av1',
          kind: 'mediapipe_tracker',
          enabled: true,
          config: {},
        },
      ],
    });
    renderWithProviders(<GettingStartedCard projectId="p1" />);
    expect(card()).toBeTruthy();
    obsConnected();
    expect(card()).toBeNull();
    expect(localStorage.getItem('vspark.gettingStarted.p1')).toBe('done');
  });

  it('Show me opens the dock tab and the help section for the step', () => {
    vi.useFakeTimers();
    try {
      project('2026-12-28 12:00:00');
      useLayoutStore.setState({ leftTab: 'compose', bottomTab: 'create' });
      renderWithProviders(<GettingStartedCard projectId="p1" />);
      fireEvent.click(
        document.querySelector('.vs-getting-started-show-model') as HTMLElement
      );
      const s = useLayoutStore.getState();
      expect(s.leftTab).toBe('scene');
      expect(s.bottomTab).toBe('models');
      expect(useHelpStore.getState()).toMatchObject({
        open: true,
        topic: 'avatar',
        anchor: 'loading',
      });
      fireEvent.click(
        document.querySelector('.vs-getting-started-show-obs') as HTMLElement
      );
      expect(useHelpStore.getState()).toMatchObject({
        topic: 'obs',
        anchor: 'output-button',
      });
      vi.runAllTimers();
      expect(vi.mocked(highlightControl).mock.calls.map((c) => c[0])).toEqual([
        'vs-upload',
        'vs-topbar-output',
      ]);
    } finally {
      vi.useRealTimers();
    }
  });
});

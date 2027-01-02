/**
 * components.panels.test.tsx — Phase 7 frontend component tests for main editor panels.
 *
 * Covers: SceneGraph, AssetManager.
 *
 * PropertiesPanel NOTE: PropertiesPanel cannot be mounted in this test
 * environment because it directly imports `@vspark/shared/arkit` (a runtime
 * named import of ARKIT_TO_FCL / ARKIT_TO_VRM / ARKIT_SHAPES).  The
 * vitest.config.ts does not inherit the vite.config.ts `resolve.alias` list
 * that maps `@vspark/shared/*` to the monorepo source, so Vite's
 * import-analysis plugin fails with "Failed to resolve import" before
 * vi.mock() can intercept.  Fix: add the `@vspark/shared/*` aliases to
 * vitest.config.ts (requires modifying that file, which is out of scope for
 * this task per the constraints).
 *
 * Note on duplicate-element queries: @testing-library/react + React 18 can
 * render effects twice in jsdom (React's double-invoke in dev mode). We use
 * `queryAllByText` / `getAllByText` with `.length > 0` checks rather than
 * `getByText` (which throws on duplicates) where needed, or scope queries to
 * the rendered container.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  renderWithProviders,
  screen,
  waitFor,
  userEvent,
  fireEvent,
  render,
  i18n,
} from './helpers/render';
import { useProjectStore } from '../src/store/projectStore';
import { useSelectionStore } from '../src/store/selectionStore';
import { useLayoutStore } from '../src/store/layoutStore';
import { useViewportStore } from '../src/store/viewportStore';
import type {
  SceneItem,
  StageObject,
  Behavior,
} from '../src/store/editorTypes';

// ── Mocks (hoisted before panel imports) ─────────────────────────────────────

// SceneGraph child panels
vi.mock('../src/components/editor/ComposeTree', () => ({
  ComposeTree: () => <div data-testid="mock-compose-tree" />,
}));
vi.mock('../src/components/editor/ClipsSection', () => ({
  ClipsSection: () => <div data-testid="mock-clips-section" />,
}));
vi.mock('../src/components/editor/LogicSection', () => ({
  LogicSection: () => <div data-testid="mock-logic-section" />,
}));

// Connections store — SceneGraph calls getCollabScenes on mount
vi.mock('../src/store/connectionsStore', () => ({
  useConnectionsStore: (selector: (s: unknown) => unknown) => {
    const state = {
      connectedIds: [] as string[],
      nameById: {} as Record<string, string>,
      sharingScenes: {} as Record<string, string[]>,
      setSharingScenes: vi.fn(),
    };
    return typeof selector === 'function' ? selector(state) : state;
  },
}));

// API client — panels call api.* on interactions
vi.mock('../src/api/client', () => ({
  api: {
    getCollabScenes: vi.fn().mockResolvedValue([]),
    getObjectGrantees: vi.fn().mockResolvedValue([]),
    createScene: vi
      .fn()
      .mockResolvedValue({ id: 'new-scene', name: 'New Scene' }),
    getScenes: vi.fn().mockResolvedValue({ scenes: [], nodes: [] }),
    deleteScene: vi.fn().mockResolvedValue(undefined),
    createNode: vi.fn().mockResolvedValue({
      id: 'new-node',
      name: 'New',
      kind: 'avatar',
      rootSceneNodeId: 'scene-1',
      projectId: 'proj-1',
      parentId: null,
      components: {},
    }),
    deleteNode: vi.fn().mockResolvedValue(undefined),
    updateNode: vi.fn().mockResolvedValue(undefined),
    uploadAsset: vi.fn().mockResolvedValue({
      id: 'a1',
      name: 'model.vrm',
      kind: 'model',
      url: '/assets/model.vrm',
    }),
    serializePreset: vi.fn().mockResolvedValue({}),
    instantiatePreset: vi.fn().mockResolvedValue(undefined),
    createNodeLogic: vi.fn().mockResolvedValue({ id: 'logic-1' }),
    updateLogic: vi.fn().mockResolvedValue(undefined),
    getNodes: vi.fn().mockResolvedValue([]),
  },
  // Top-level named exports used directly by SceneGraph
  fireSignalEvent: vi.fn().mockResolvedValue(undefined),
  updateScene: vi.fn().mockResolvedValue(undefined),
  ApiError: class ApiError extends Error {},
  getObjectGrantees: vi.fn().mockResolvedValue([]),
  shareObject: vi.fn().mockResolvedValue(undefined),
  shareCollabScene: vi.fn().mockResolvedValue(undefined),
  getCollabScenes: vi.fn().mockResolvedValue([]),
}));

// Sync / remote helper
vi.mock('../src/sync/remoteEdit', () => ({
  isWritableRemoteNode: () => false,
  createRemoteChild: vi.fn(),
}));

// Clipboard helpers
vi.mock('../src/clipboard', async (importOriginal) => ({
  // The pure helpers (clipboardItems, clipboardOf) stay real.
  ...(await importOriginal<typeof import('../src/clipboard')>()),
  copyToClipboard: vi.fn().mockResolvedValue(undefined),
  pasteFromClipboard: vi.fn().mockResolvedValue(null),
}));

// createKinds — defines NODE_KIND_DEFS; avoids PARTICLE_DEFAULTS / feedTemplate deps
vi.mock('../src/components/editor/createKinds', () => ({
  NODE_KIND_DEFS: [
    {
      kind: 'avatar',
      label: 'Avatar',
      icon: '🧍',
      description: '',
      defaultName: 'Avatar',
    },
    {
      kind: 'light',
      label: 'Light',
      icon: '💡',
      description: '',
      defaultName: 'Light',
    },
  ],
  createSceneNode: vi.fn().mockResolvedValue({
    id: 'new-node',
    name: 'Avatar',
    kind: 'avatar',
    rootSceneNodeId: 'scene-1',
    projectId: 'proj-1',
    parentId: null,
    components: {},
  }),
  nextNodeName: vi.fn().mockReturnValue('Avatar'),
  behaviorCompatibleWith: vi.fn().mockReturnValue(true),
  createLayer: vi.fn().mockResolvedValue({ id: 'layer-1', kind: 'image' }),
}));

// dnd helpers
vi.mock('../src/components/editor/dnd', () => ({
  handleSceneNodeDrop: vi.fn().mockResolvedValue(false),
  DND_ASSET: 'application/vspark-asset',
  DND_CREATE_NODE: 'application/vspark-create-node',
  DND_CREATE_LAYER: 'application/vspark-create-layer',
}));

// DialogProvider hooks — SceneGraph calls useConfirm / usePrompt / useChoose
const confirmMock = vi.hoisted(() => vi.fn().mockResolvedValue(false));
const promptMock = vi.hoisted(() => vi.fn());
vi.mock('../src/components/DialogProvider', () => ({
  useConfirm: () => confirmMock,
  usePrompt: () => promptMock,
  useChoose: () => vi.fn().mockResolvedValue(null),
  DialogProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

// HelpButton — tiny presentational
vi.mock('../src/help/HelpButton', () => ({
  HelpButton: () => <span data-testid="mock-help-button" />,
}));

// ContextMenu — top-level items only, as plain rows with their handles.
vi.mock('../src/components/editor/ContextMenu', () => ({
  ContextMenu: ({
    items,
  }: {
    items: { kind: string; className?: string; onClick?: () => void }[];
  }) => (
    <div>
      {items.map((it, i) =>
        it.kind === 'item' ? (
          <div key={i} className={it.className} onClick={it.onClick} />
        ) : null
      )}
    </div>
  ),
}));

// ── AssetManager child mocks ──────────────────────────────────────────────────

// TrackClipTimeline — heavy timeline component
vi.mock('../src/components/editor/TrackClipTimeline', () => ({
  TrackClipTimeline: () => <div data-testid="mock-track-clip-timeline" />,
}));

// PresetLibrary
vi.mock('../src/components/editor/PresetLibrary', () => ({
  PresetLibrary: () => <div data-testid="mock-preset-library" />,
}));

// CreatePalette
vi.mock('../src/components/editor/CreatePalette', () => ({
  CreatePalette: () => <div data-testid="mock-create-palette" />,
}));

// AssetThumb — imports three.js / modelThumb / animPreview
vi.mock('../src/components/editor/AssetThumb', () => ({
  AssetThumb: ({ asset }: { asset: { name: string } }) => (
    <div data-testid="asset-thumb">{asset.name}</div>
  ),
}));

// ── Panel imports (after all mocks) ──────────────────────────────────────────
import { SceneGraph } from '../src/components/editor/SceneGraph';
import { AssetManager } from '../src/components/editor/AssetManager';
import { docsOf, seedEditor, testPeer, hold } from './helpers/mesh';
import { typedCollection } from '@vspark/shared/models';
import { loadDoc } from './helpers/mesh';

// ── Shared state factories ────────────────────────────────────────────────────

const INITIAL_STATE = {
  projectId: 'proj-1' as string | null, // the project the fixtures belong to
  projectName: '',
  scenes: [] as SceneItem[],
  activeSceneId: null as string | null,
  nodes: [] as StageObject[],
  selectedNodeId: null as string | null,
  sceneSelected: false,
  selectedBehaviorId: null as string | null,
  assets: [] as import('../src/api/client').AssetFile[],
  behaviors: [] as Behavior[],
  vmcStatus: {} as Record<string, boolean>,
  vmcTracking: {} as Record<string, boolean>,
  scheduledAnimations: {},
  animationClips: {},
  vrmBonesByNode: {} as Record<string, string[]>,
  vrmExpressionsByNode: {},
  vrmMorphTargetsByNode: {},
  hoveredBoneName: null as string | null,
  hoveredBoneNodeId: null as string | null,
  behaviorKinds: [],
  overliveAccounts: [],
  activeLogicWritable: false,
  activeLogicId: null as string | null,
  selectedSignalNodeId: null as string | null,
  bodyMapNodeId: null as string | null,
  fbxDebugVisible: {},
  cameraEffects: [],
  previewEffectsCamera: null as string | null,
  selectedEffect: null,
  composeScenes: [],
  activeComposeSceneId: null as string | null,
  composeLayers: [],
  leftTab: 'scene' as const,
  bottomTab: 'models' as const,
  bottomTabFlash: 0,
  focusNameNonce: 0,
  bottomDockHeight: 200,
  editorAudioPreviewEnabled: false,
  clipboardPayload: null,
  selectedComposeLayerId: null as string | null,
  trackClips: [],
  selectedTrackClipId: null as string | null,
  trackClipPlayback: {},
  nodeTransformOverrides: {},
  composeLayerOverrides: {},
  runtimeNodeOverrides: {},
  runtimeLayerOverrides: {},
  dataChannels: {},
  suppressedOverrides: new Set<string>(),
  presets: [],
  updateAvailable: false,
  updateInfo: null,
  pendingReload: false,
};

function makeScene(overrides: Partial<SceneItem> = {}): SceneItem {
  return {
    id: 'scene-1',
    name: 'Scene One',
    runtimeSettings: {},
    ...overrides,
  };
}

function makeNode(overrides: Partial<StageObject> = {}): StageObject {
  return {
    id: 'node-1',
    rootSceneNodeId: 'scene-1',
    projectId: 'proj-1',
    parentId: null,
    name: 'My Avatar',
    kind: 'avatar',
    components: {},
    ...overrides,
  };
}

beforeEach(() => {
  promptMock.mockReset().mockResolvedValue('');
  seedEditor(INITIAL_STATE);
});

// ── SceneGraph ────────────────────────────────────────────────────────────────

describe('SceneGraph', () => {
  it('renders Stage / Compose / Logic tabs', () => {
    const { container } = renderWithProviders(<SceneGraph />);
    // Query within rendered container to avoid cross-test contamination
    const buttons = container.querySelectorAll('button');
    const labels = Array.from(buttons).map((b) => b.textContent?.trim());
    expect(labels).toContain('Stage');
    expect(labels).toContain('Compose');
    expect(labels).toContain('Logic');
  });

  it('shows the empty-scenes placeholder when no scenes exist', () => {
    const { container } = renderWithProviders(<SceneGraph />);
    // sceneGraph.json scenes.empty = "No scenes yet. Click + Scene"
    expect(container.textContent).toMatch(/No scenes yet/i);
  });

  it('renders the Scenes header and + Scene button', () => {
    const { container } = renderWithProviders(<SceneGraph />);
    expect(container.textContent).toContain('Scenes');
    expect(container.textContent).toContain('+ Scene');
  });

  it('renders seeded scene name in the scene list', () => {
    seedEditor({
      scenes: [makeScene({ id: 'scene-1', name: 'Main Scene' })],
      activeSceneId: 'scene-1',
    });
    const { container } = renderWithProviders(<SceneGraph />);
    expect(container.textContent).toContain('Main Scene');
  });

  it('renames a scene in its row from the right-click menu', async () => {
    seedEditor({
      scenes: [makeScene({ id: 'scene-1', name: 'New Scene' })],
      activeSceneId: 'scene-1',
    });
    renderWithProviders(<SceneGraph />);
    fireEvent.contextMenu(screen.getByText('New Scene'));
    fireEvent.click(document.querySelector('.vs-scene-rename')!);
    const field = screen.getByLabelText('Scene name') as HTMLInputElement;
    expect(field.value).toBe('New Scene');
    fireEvent.change(field, { target: { value: 'Studio' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() =>
      expect(
        docsOf<{ id: string; name: string }>('scene_node').find(
          (d) => d.id === 'scene-1'
        )?.name
      ).toBe('Studio')
    );
  });

  it('a first click on a scene name selects it, a second renames it', () => {
    seedEditor({
      scenes: [makeScene({ id: 'scene-1', name: 'New Scene' })],
      activeSceneId: 'scene-1',
    });
    renderWithProviders(<SceneGraph />);
    fireEvent.click(screen.getByText('New Scene'), { detail: 1 });
    expect(screen.queryByLabelText('Scene name')).toBeNull();
    expect(useSelectionStore.getState().sceneSelected).toBe(true);
    fireEvent.click(screen.getByText('New Scene'), { detail: 1 });
    expect(screen.getByLabelText('Scene name')).toBeTruthy();
  });

  it('renames a node in its row: menu entry, and a click on the selected name', async () => {
    seedEditor({
      scenes: [makeScene({ id: 'scene-1', name: 'Main Scene' })],
      activeSceneId: 'scene-1',
      nodes: [makeNode({ id: 'node-1', name: 'My Avatar' })],
    });
    renderWithProviders(<SceneGraph />);
    const nameOf = () =>
      docsOf<{ id: string; name: string }>('scene_node').find(
        (d) => d.id === 'node-1'
      )?.name;
    // Menu entry.
    fireEvent.contextMenu(screen.getByText('My Avatar'));
    fireEvent.click(document.querySelector('.vs-node-ctx-rename')!);
    let field = screen.getByLabelText('Node name') as HTMLInputElement;
    expect(field.value).toBe('My Avatar');
    fireEvent.change(field, { target: { value: 'Hero' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(nameOf()).toBe('Hero'));
    // A click on the name of the selected row (the menu selected it).
    expect(useSelectionStore.getState().selectedNodeId).toBe('node-1');
    fireEvent.click(screen.getByText('Hero'), { detail: 1 });
    field = screen.getByLabelText('Node name') as HTMLInputElement;
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(screen.queryByLabelText('Node name')).toBeNull();
    expect(nameOf()).toBe('Hero');
  });

  it('a click on the name of an unselected node only selects it', () => {
    seedEditor({
      scenes: [makeScene({ id: 'scene-1', name: 'Main Scene' })],
      activeSceneId: 'scene-1',
      nodes: [makeNode({ id: 'node-1', name: 'My Avatar' })],
    });
    renderWithProviders(<SceneGraph />);
    fireEvent.click(screen.getByText('My Avatar'), { detail: 1 });
    expect(screen.queryByLabelText('Node name')).toBeNull();
    expect(useSelectionStore.getState().selectedNodeId).toBe('node-1');
  });

  it('marks a node with clips or logic by an icon that opens its section', () => {
    seedEditor({
      scenes: [makeScene({ id: 'scene-1', name: 'Main Scene' })],
      activeSceneId: 'scene-1',
      nodes: [
        makeNode({ id: 'node-1', name: 'My Avatar' }),
        makeNode({ id: 'node-2', name: 'Plain' }),
      ],
    });
    loadDoc(
      typedCollection<{ id: string }>(testPeer(), 'logic'),
      {
        id: 'g1',
        ownerKind: 'scene_node',
        ownerId: 'node-1',
        name: 'g1',
        enabled: true,
        descriptor: {
          id: 'g1',
          label: 'g1',
          readonly: false,
          nodes: {},
          edges: {},
        },
      } as { id: string },
      { v: { t: 1, c: 0, n: 'seed' } }
    );
    const { container } = renderWithProviders(<SceneGraph />);
    const row = (id: string) =>
      container.querySelector<HTMLElement>(
        `.vs-node-row[data-attach-id="${id}"]`
      )!;
    const badge = row('node-1').querySelector<HTMLElement>(
      '.vs-row-logic-badge'
    )!;
    expect(badge.title).toBe('1 logic graph');
    expect(row('node-1').querySelector('.vs-row-clips-badge')).toBeNull();
    expect(row('node-2').querySelector('.sg-badges')).toBeNull();
    fireEvent.click(badge);
    expect(useSelectionStore.getState().selectedNodeId).toBe('node-1');
    expect(
      row('node-1')
        .querySelector('.vs-node-components-toggle')!
        .getAttribute('aria-pressed')
    ).toBe('true');
    // Selected, the row spells the counts out on a line of its own.
    expect(row('node-1').querySelector('.sg-badges')).toBeNull();
    expect(container.querySelector('.vs-node-logic-link')!.textContent).toBe(
      '1 logic graph'
    );
    expect(container.querySelector('.vs-node-clips-link')!.textContent).toBe(
      'no clips'
    );
  });

  it('locks a node from its row and keeps the lock in view', () => {
    seedEditor({
      scenes: [makeScene({ id: 'scene-1', name: 'Main Scene' })],
      activeSceneId: 'scene-1',
      nodes: [makeNode({ id: 'node-1', name: 'My Avatar' })],
    });
    const { container } = renderWithProviders(<SceneGraph />);
    const btn = () =>
      container.querySelector<HTMLButtonElement>('.vs-node-lock')!;
    expect(btn().getAttribute('aria-pressed')).toBe('false');
    expect(btn().className).not.toContain('sg-on');
    fireEvent.click(btn());
    const doc = docsOf<{ id: string; properties?: { locked?: boolean } }>(
      'scene_node'
    ).find((d) => d.id === 'node-1');
    expect(doc?.properties?.locked).toBe(true);
    expect(btn().getAttribute('aria-pressed')).toBe('true');
    expect(btn().className).toContain('sg-on');
    // Selecting it in the tree still works.
    fireEvent.click(screen.getByText('My Avatar'), { detail: 1 });
    expect(useSelectionStore.getState().selectedNodeId).toBe('node-1');
  });

  it('renders multiple seeded scenes', () => {
    seedEditor({
      scenes: [
        makeScene({ id: 's1', name: 'Alpha Scene' }),
        makeScene({ id: 's2', name: 'Beta Scene' }),
      ],
      activeSceneId: 's1',
    });
    const { container } = renderWithProviders(<SceneGraph />);
    expect(container.textContent).toContain('Alpha Scene');
    expect(container.textContent).toContain('Beta Scene');
  });

  it('renders seeded node name under the active scene', () => {
    const scene = makeScene({ id: 'scene-1', name: 'Main Scene' });
    const node = makeNode({
      id: 'node-1',
      name: 'My Avatar',
      rootSceneNodeId: 'scene-1',
      parentId: null,
    });
    seedEditor({ scenes: [scene], activeSceneId: 'scene-1', nodes: [node] });
    const { container } = renderWithProviders(<SceneGraph />);
    expect(container.textContent).toContain('My Avatar');
  });

  it('does not list a spawned copy of a node', () => {
    const scene = makeScene({ id: 'scene-1', name: 'Main Scene' });
    const node = makeNode({ id: 'node-1', name: 'Spawn Template' });
    seedEditor({ scenes: [scene], activeSceneId: 'scene-1', nodes: [node] });
    loadDoc(
      testPeer().collection('spawn'),
      {
        id: '__spawn:x',
        kind: 'scene_node',
        source: 'node-1',
        clip: 'c1',
        sceneId: 'scene-1',
        overrides: { hidden: false },
        startedAt: Date.now(),
        endsAt: null,
      },
      { v: { t: 1, c: 0, n: 'seed' } }
    );
    const { container } = renderWithProviders(<SceneGraph />);
    expect(container.textContent?.split('Spawn Template')).toHaveLength(2);
  });

  it('renders multiple seeded nodes', () => {
    const scene = makeScene({ id: 'scene-1', name: 'Stage' });
    seedEditor({
      scenes: [scene],
      activeSceneId: 'scene-1',
      nodes: [
        makeNode({
          id: 'n1',
          name: 'Alpha',
          rootSceneNodeId: 'scene-1',
          parentId: null,
        }),
        makeNode({
          id: 'n2',
          name: 'Beta',
          rootSceneNodeId: 'scene-1',
          parentId: null,
        }),
      ],
    });
    const { container } = renderWithProviders(<SceneGraph />);
    expect(container.textContent).toContain('Alpha');
    expect(container.textContent).toContain('Beta');
  });

  it('clicking a node row sets selectedNodeId in the store', async () => {
    const user = userEvent.setup();
    const scene = makeScene({ id: 'scene-1', name: 'Stage' });
    const node = makeNode({
      id: 'node-1',
      name: 'My Avatar',
      rootSceneNodeId: 'scene-1',
      parentId: null,
    });
    seedEditor({
      scenes: [scene],
      activeSceneId: 'scene-1',
      nodes: [node],
      selectedNodeId: null,
    });
    const { container } = renderWithProviders(<SceneGraph />);

    // Find the clickable node row div (has cursor:pointer and contains the node name)
    const rowDivs = Array.from(
      container.querySelectorAll<HTMLDivElement>(
        'div[style*="cursor: pointer"]'
      )
    );
    const nodeRow = rowDivs.find(
      (d) =>
        d.textContent?.includes('My Avatar') &&
        !d.textContent?.includes('Stage')
    );
    expect(nodeRow).toBeTruthy();
    await user.click(nodeRow!);

    await waitFor(() => {
      expect(useSelectionStore.getState().selectedNodeId).toBe('node-1');
    });
  });

  it('clicking a scene row sets it active and marks sceneSelected', async () => {
    const user = userEvent.setup();
    seedEditor({
      scenes: [
        makeScene({ id: 'scene-1', name: 'First Scene' }),
        makeScene({ id: 'scene-2', name: 'Second Scene' }),
      ],
      activeSceneId: 'scene-1',
    });
    const { container } = renderWithProviders(<SceneGraph />);

    // Find the "Second Scene" text and click its parent row div
    const spans = Array.from(container.querySelectorAll('span'));
    const secondSceneSpan = spans.find(
      (s) => s.textContent?.trim() === 'Second Scene'
    );
    expect(secondSceneSpan).toBeTruthy();
    // Click the parent div row
    await user.click(
      secondSceneSpan!.closest('div[style*="cursor: pointer"]')!
    );

    await waitFor(() => {
      const state = useProjectStore.getState();
      const stateSel = useSelectionStore.getState();
      expect(state.activeSceneId).toBe('scene-2');
      expect(stateSel.sceneSelected).toBe(true);
    });
  });

  it('clicking the visibility toggle calls toggleNodeHidden', async () => {
    const user = userEvent.setup();
    const scene = makeScene({ id: 'scene-1', name: 'Stage' });
    const node = makeNode({
      id: 'node-1',
      name: 'Avatar',
      rootSceneNodeId: 'scene-1',
      parentId: null,
      hidden: false,
    });
    seedEditor({ scenes: [scene], activeSceneId: 'scene-1', nodes: [node] });
    const { container } = renderWithProviders(<SceneGraph />);

    // Visibility button has title "Hide" when node is visible (sceneGraph.json visibility.hide)
    const visBtn = container.querySelector(
      'button[title="Hide"]'
    ) as HTMLButtonElement | null;
    expect(visBtn).toBeTruthy();
    await user.click(visBtn!);

    await waitFor(() => {
      const updatedNode = docsOf<StageObject>('scene_node').find(
        (n) => n.id === 'node-1'
      );
      expect(updatedNode?.hidden).toBe(true);
    });
  });

  describe('stage rows (B7)', () => {
    const scene = makeScene({ id: 'scene-1', name: 'Stage' });

    it('floats only lock, eye and ⋯ over the row; ⋯ opens the row menu', () => {
      seedEditor({
        scenes: [scene],
        activeSceneId: 'scene-1',
        nodes: [makeNode({ id: 'node-1', name: 'Avatar', hidden: true })],
      });
      const { container } = renderWithProviders(<SceneGraph />);
      const row = container.querySelector('.vs-node-row')!;
      expect(row.classList.contains('sg-row')).toBe(true);
      const bar = row.querySelector('.sg-actions')!;
      expect(
        [...bar.querySelectorAll('button')].map((b) => b.classList[0])
      ).toEqual(['vs-node-lock', 'vs-node-visibility', 'vs-node-more']);
      // A hidden node keeps its crossed eye in view when idle.
      expect(
        row.querySelector('.vs-node-visibility')!.classList.contains('sg-on')
      ).toBe(true);
      expect(
        row.querySelector('.vs-node-more')!.classList.contains('sg-reveal')
      ).toBe(true);
      // Delete moved into the menu ⋯ opens.
      expect(row.querySelector('.vs-node-delete')).toBeNull();
      fireEvent.click(row.querySelector('.vs-node-more')!);
      expect(document.querySelector('.vs-node-ctx-delete')).toBeTruthy();
      expect(document.querySelector('.vs-node-ctx-components')).toBeTruthy();
      expect(useSelectionStore.getState().selectedNodeId).toBe('node-1');
    });

    it('a camera row’s actions are in its menu', () => {
      seedEditor({
        scenes: [scene],
        activeSceneId: 'scene-1',
        nodes: [makeNode({ id: 'cam-1', name: 'Cam', kind: 'camera' })],
      });
      const { container } = renderWithProviders(<SceneGraph />);
      const row = container.querySelector('.vs-node-row')!;
      expect(row.querySelector('a[href*="/viewer/"]')).toBeNull();
      fireEvent.click(row.querySelector('.vs-node-more')!);
      expect(document.querySelector('.vs-node-ctx-open-viewer')).toBeTruthy();
      fireEvent.click(document.querySelector('.vs-node-ctx-preview-effects')!);
      expect(useViewportStore.getState().previewEffectsCamera).toBe('cam-1');
      // While on, the lit preview stays in the row's flow, not in the bar.
      const lit = row.querySelector('.vs-node-preview-effects')!;
      expect(lit.closest('.sg-flow')).toBeTruthy();
      // The components entry opens the section under the row.
      fireEvent.click(row.querySelector('.vs-node-more')!);
      fireEvent.click(document.querySelector('.vs-node-ctx-components')!);
      expect(
        row
          .querySelector('.vs-node-components-toggle')!
          .getAttribute('aria-pressed')
      ).toBe('true');
    });

    it('the ⚙ pill counts behaviors and effects and toggles the section', () => {
      const cam = makeNode({ id: 'cam-1', name: 'Cam', kind: 'camera' });
      seedEditor({
        scenes: [scene],
        activeSceneId: 'scene-1',
        nodes: [cam],
        behaviors: [
          { id: 'b1', nodeId: 'cam-1', kind: 'breathing', enabled: true },
        ] as Behavior[],
        cameraEffects: [
          {
            id: 'fx1',
            nodeId: 'cam-1',
            kind: 'fx_bloom',
            enabled: true,
            config: {},
          },
        ],
      });
      const { container } = renderWithProviders(<SceneGraph />);
      const pill = container.querySelector(
        '.vs-node-components-toggle'
      ) as HTMLButtonElement;
      expect(pill.textContent).toBe('2');
      expect(pill.classList.contains('sg-reveal')).toBe(false);
      expect(pill.getAttribute('aria-pressed')).toBe('false');
      fireEvent.click(pill);
      expect(pill.getAttribute('aria-pressed')).toBe('true');
      expect(container.querySelector('.vs-behavior-enable')).toBeTruthy();
      expect(container.querySelector('.vs-effect-enable')).toBeTruthy();
    });

    it('lists bone-attached children with an "on <bone>" note, no bone rows', () => {
      seedEditor({
        scenes: [scene],
        activeSceneId: 'scene-1',
        nodes: [
          makeNode({ id: 'node-1', name: 'Avatar' }),
          makeNode({
            id: 'ears',
            name: 'Cat Ears',
            kind: 'prop',
            parentId: 'node-1',
            boneAttachment: 'head',
          }),
          makeNode({
            id: 'free',
            name: 'Free Child',
            kind: 'prop',
            parentId: 'node-1',
          }),
        ],
        vrmBonesByNode: { 'node-1': ['hips', 'head'] },
      });
      const { container } = renderWithProviders(<SceneGraph />);
      const rows = Array.from(container.querySelectorAll('.vs-node-row'));
      expect(rows.map((r) => r.getAttribute('data-attach-name'))).toEqual([
        'Avatar',
        'Cat Ears',
        'Free Child',
      ]);
      expect(rows[1]!.querySelector('.sg-bone-note')?.textContent).toBe(
        'on Head'
      );
      expect(rows[2]!.querySelector('.sg-bone-note')).toBeNull();
      // The bones toggle and its ? left the avatar row (the ? sits in the
      // body map now).
      expect(rows[0]!.querySelector('[data-testid="mock-help-button"]')).toBe(
        null
      );
      expect(container.textContent).not.toContain('Expand all bones');
    });

    it('"Paste onto bone…" opens the body map and pastes onto the picked bone', async () => {
      const { pasteFromClipboard } = await import('../src/clipboard');
      const payload = { kind: 'scene-node', preset: { p: 1 } };
      vi.mocked(pasteFromClipboard).mockResolvedValueOnce(payload as never);
      const { api } = await import('../src/api/client');
      vi.mocked(api.instantiatePreset).mockClear();
      seedEditor({
        scenes: [scene],
        activeSceneId: 'scene-1',
        nodes: [makeNode({ id: 'node-1', name: 'Avatar' })],
        vrmBonesByNode: { 'node-1': ['hips', 'head', 'leftHand'] },
        clipboardPayload: payload as never,
      });
      // Under the editor route, so the tree knows its project.
      const { MemoryRouter, Routes, Route } = await import('react-router-dom');
      const { MeshProvider } = await import('@fennsorenn/mesh-react');
      const { I18nextProvider } = await import('react-i18next');
      const { container } = render(
        <MeshProvider peer={testPeer()}>
          <I18nextProvider i18n={i18n}>
            <MemoryRouter initialEntries={['/editor/proj-1']}>
              <Routes>
                <Route path="/editor/:projectId" element={<SceneGraph />} />
              </Routes>
            </MemoryRouter>
          </I18nextProvider>
        </MeshProvider>
      );
      fireEvent.contextMenu(container.querySelector('.vs-node-row')!);
      fireEvent.click(container.querySelector('.vs-node-ctx-paste-bone')!);
      const map = container.querySelector('.vs-bone-map')!;
      expect(map).toBeTruthy();
      // One dot per bone the avatar has.
      expect(map.querySelectorAll('.vs-bone-dot')).toHaveLength(3);
      fireEvent.click(map.querySelector('button[aria-label="Head"]')!);
      await waitFor(() =>
        expect(api.instantiatePreset).toHaveBeenCalledWith(
          payload.preset,
          'proj-1',
          'scene-1',
          null,
          'node-1',
          'head'
        )
      );
      expect(container.querySelector('.vs-bone-map')).toBeNull();
    });

    it('offers no "Paste onto bone…" on a node without bones', () => {
      seedEditor({
        scenes: [scene],
        activeSceneId: 'scene-1',
        nodes: [makeNode({ id: 'g1', name: 'Group', kind: 'group' })],
        clipboardPayload: { kind: 'scene-node', preset: {} } as never,
      });
      const { container } = renderWithProviders(<SceneGraph />);
      fireEvent.contextMenu(container.querySelector('.vs-node-row')!);
      expect(container.querySelector('.vs-node-ctx-paste-bone')).toBeNull();
    });

    it('an empty section has no ⚙ pill; the ⋯ menu opens it', () => {
      seedEditor({
        scenes: [scene],
        activeSceneId: 'scene-1',
        nodes: [makeNode({ id: 'g1', name: 'Group', kind: 'group' })],
      });
      const { container } = renderWithProviders(<SceneGraph />);
      expect(container.querySelector('.vs-node-components-toggle')).toBeNull();
      fireEvent.click(container.querySelector('.vs-node-more')!);
      fireEvent.click(document.querySelector('.vs-node-ctx-components')!);
      // Open, the pill shows (in the row's flow, not the floating bar).
      const pill = container.querySelector('.vs-node-components-toggle')!;
      expect(pill.textContent).toBe('0');
      expect(pill.closest('.sg-actions')).toBeNull();
      expect(pill.closest('.sg-flow')).toBeTruthy();
    });

    it('the behavior switch turns the behavior off', async () => {
      seedEditor({
        scenes: [scene],
        activeSceneId: 'scene-1',
        nodes: [makeNode({ id: 'node-1', name: 'Avatar' })],
        behaviors: [
          { id: 'b1', nodeId: 'node-1', kind: 'breathing', enabled: true },
        ] as Behavior[],
      });
      const { container } = renderWithProviders(<SceneGraph />);
      fireEvent.click(container.querySelector('.vs-node-components-toggle')!);
      const sw = container.querySelector(
        '.vs-behavior-enable'
      ) as HTMLInputElement;
      expect(sw.getAttribute('role')).toBe('switch');
      expect(sw.checked).toBe(true);
      fireEvent.click(sw);
      await waitFor(() =>
        expect(
          docsOf<Behavior>('behavior').find((b) => b.id === 'b1')?.enabled
        ).toBe(false)
      );
      // Toggling doesn't select the behavior row.
      expect(useSelectionStore.getState().selectedBehaviorId).toBeNull();
    });

    it('the scene ⋯ menu holds Delete scene', () => {
      seedEditor({ scenes: [scene], activeSceneId: 'scene-1' });
      const { container } = renderWithProviders(<SceneGraph />);
      const row = container.querySelector('.vs-scene-row')!;
      // No delete button on the row itself any more.
      expect(row.querySelector('.vs-scene-delete')).toBeNull();
      fireEvent.click(row.querySelector('.vs-scene-more')!);
      const item = document.querySelector('.vs-scene-delete');
      expect(item?.textContent).toContain('Delete scene');
    });
  });

  it('switches to Compose tab and renders the compose tree stub', async () => {
    const user = userEvent.setup();
    const { container } = renderWithProviders(<SceneGraph />);
    const composeBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Compose'
    );
    await user.click(composeBtn!);
    expect(
      container.querySelector('[data-testid="mock-compose-tree"]')
    ).toBeTruthy();
  });

  it('shows "Empty scene" text for a scene with no nodes', () => {
    seedEditor({
      scenes: [makeScene({ id: 'scene-1', name: 'Empty' })],
      activeSceneId: 'scene-1',
      nodes: [],
    });
    const { container } = renderWithProviders(<SceneGraph />);
    // sceneGraph.json scenes.emptyScene = "Empty scene"
    expect(container.textContent).toContain('Empty scene');
  });
});

// ── AssetManager ─────────────────────────────────────────────────────────────

describe('AssetManager', () => {
  it('a failed batch upload names each file with its reason in one toast', async () => {
    const { api } = await import('../src/api/client');
    const { useToastStore } = await import('../src/store/toastStore');
    useToastStore.getState().clear();
    vi.mocked(api.uploadAsset)
      .mockRejectedValueOnce(new Error('disk full'))
      .mockRejectedValueOnce(new Error('bad header'));
    seedEditor({ bottomTab: 'models' });
    const { container } = renderWithProviders(<AssetManager />);
    const input = container.querySelector(
      'input[type="file"][accept*=".vrm"]'
    ) as HTMLInputElement;
    fireEvent.change(input, {
      target: {
        files: [new File(['x'], 'a.vrm'), new File(['y'], 'b.vrm')],
      },
    });
    await waitFor(() =>
      expect(useToastStore.getState().toasts).toHaveLength(1)
    );
    const [toast] = useToastStore.getState().toasts;
    expect(toast.kind).toBe('error');
    expect(toast.message).toContain('a.vrm, b.vrm');
    expect(toast.detail).toBe('a.vrm: disk full\nb.vrm: bad header');
  });

  it('renders the bottom-dock tab bar with all standard tabs', () => {
    const { container } = renderWithProviders(<AssetManager />);
    const buttons = Array.from(container.querySelectorAll('button'));
    const labels = buttons.map((b) => b.textContent?.trim());
    // assets.json tabs.* labels
    expect(labels.some((l) => l === 'Models')).toBe(true);
    expect(labels.some((l) => l === 'Animations')).toBe(true);
    expect(labels.some((l) => l === 'Images')).toBe(true);
    expect(labels.some((l) => l === 'Behaviors')).toBe(true);
    expect(labels.some((l) => l === 'Effects')).toBe(true);
    expect(labels.some((l) => l === 'Create')).toBe(true);
  });

  it('switching to the Create tab renders the Create palette stub', async () => {
    const user = userEvent.setup();
    const { container } = renderWithProviders(<AssetManager />);
    const createBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Create'
    );
    await user.click(createBtn!);
    expect(
      container.querySelector('[data-testid="mock-create-palette"]')
    ).toBeTruthy();
  });

  it('shows seeded model asset names in the Models tab', () => {
    seedEditor({
      bottomTab: 'models',
      assets: [
        { id: 'a1', name: 'Hero.vrm', kind: 'model', url: '/assets/hero.vrm' },
        {
          id: 'a2',
          name: 'Sidekick.vrm',
          kind: 'model',
          url: '/assets/sidekick.vrm',
        },
      ],
    });
    const { container } = renderWithProviders(<AssetManager />);
    // AssetThumb stub renders asset.name
    expect(container.textContent).toContain('Hero.vrm');
    expect(container.textContent).toContain('Sidekick.vrm');
  });

  it('an empty Models tab is a drop area with Upload… and model help (DOCK-9)', async () => {
    const { useHelpStore } = await import('../src/help/helpStore');
    useHelpStore.setState({ open: false, topic: null, anchor: null });
    seedEditor({ bottomTab: 'models', assets: [] });
    const { container } = renderWithProviders(<AssetManager />);
    const area = container.querySelector('.vs-empty-drop')!;
    expect(area.textContent).toContain('No models yet');
    expect(area.textContent).toContain('Drop .vrm, .glb or Live2D files here');
    expect(area.querySelector('.vs-empty-upload')?.textContent).toBe('Upload…');
    fireEvent.click(area.querySelector('.vs-empty-help-link')!);
    const help = useHelpStore.getState();
    expect(help.topic).toBe('avatar');
    expect(help.anchor).toBe('get-a-model');
  });

  it('the empty-tab Upload… opens the same file picker as the main button', () => {
    seedEditor({ bottomTab: 'images', assets: [] });
    const { container } = renderWithProviders(<AssetManager />);
    const picker = container.querySelector<HTMLInputElement>(
      'input[type="file"][accept*=".vrm"]'
    )!;
    const click = vi.spyOn(picker, 'click').mockImplementation(() => {});
    expect(container.textContent).toContain('No images yet');
    // Only Models links to the "get a model" help.
    expect(container.querySelector('.vs-empty-help-link')).toBeNull();
    fireEvent.click(container.querySelector('.vs-empty-upload')!);
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('a search with no hits keeps the plain no-match line', () => {
    seedEditor({
      bottomTab: 'models',
      assets: [
        { id: 'a1', name: 'Hero.vrm', kind: 'model', url: '/assets/hero.vrm' },
      ],
    });
    const { container } = renderWithProviders(<AssetManager />);
    fireEvent.change(container.querySelector('.vs-asset-search')!, {
      target: { value: 'zzz' },
    });
    expect(container.querySelector('.vs-empty-drop')).toBeNull();
    expect(container.textContent).toContain('match');
  });

  it('switching to Animations tab shows animation assets', () => {
    seedEditor({
      bottomTab: 'animations',
      assets: [
        {
          id: 'a1',
          name: 'Walk.fbx',
          kind: 'animation',
          url: '/assets/walk.fbx',
        },
      ],
    });
    const { container } = renderWithProviders(<AssetManager />);
    expect(container.textContent).toContain('Walk.fbx');
  });

  it('clicking a tab updates bottomTab in the store', async () => {
    const user = userEvent.setup();
    seedEditor({ bottomTab: 'models' });
    const { container } = renderWithProviders(<AssetManager />);

    const animBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Animations'
    );
    await user.click(animBtn!);

    await waitFor(() => {
      expect(useLayoutStore.getState().bottomTab).toBe('animations');
    });
  });

  it('renders Timeline stub when Timeline tab is active', async () => {
    const user = userEvent.setup();
    const { container } = renderWithProviders(<AssetManager />);
    const timelineBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Timeline'
    );
    await user.click(timelineBtn!);
    expect(
      container.querySelector('[data-testid="mock-track-clip-timeline"]')
    ).toBeTruthy();
  });

  it('renders Presets stub when Presets tab is active', async () => {
    const user = userEvent.setup();
    const { container } = renderWithProviders(<AssetManager />);
    const presetsBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Presets'
    );
    await user.click(presetsBtn!);
    expect(
      container.querySelector('[data-testid="mock-preset-library"]')
    ).toBeTruthy();
  });

  it('switching tabs persists the selected tab across the store', async () => {
    const user = userEvent.setup();
    seedEditor({ bottomTab: 'models' });
    const { container } = renderWithProviders(<AssetManager />);

    const imagesBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Images'
    );
    await user.click(imagesBtn!);

    await waitFor(() => {
      expect(useLayoutStore.getState().bottomTab).toBe('images');
    });
  });

  it('Delete file… in the card ⋯ asks before deleting the file (U133)', async () => {
    const user = userEvent.setup();
    confirmMock.mockClear();
    seedEditor({
      bottomTab: 'models',
      assets: [
        { id: 'a1', name: 'Hero.vrm', kind: 'model', url: '/assets/hero.vrm' },
      ],
    });
    const { container } = renderWithProviders(<AssetManager />);
    // No × on the card face any more (DOCK-7).
    expect(container.querySelector('.vs-asset-delete')).toBeNull();
    const more = container.querySelector<HTMLButtonElement>('.vs-asset-more')!;
    expect(more.getAttribute('aria-label')).toBe('More actions');
    await user.click(more);
    const del = document.querySelector<HTMLElement>('.vs-asset-delete')!;
    expect(del.textContent).toBe('Delete file…');
    await user.click(del);
    expect(confirmMock).toHaveBeenCalledTimes(1);
    expect(confirmMock.mock.calls[0][0]).toMatchObject({
      danger: true,
      message: expect.stringContaining('Hero.vrm'),
    });
  });

  it('the card Add button names its destination (DOCK-6)', () => {
    const asset = {
      id: 'i1',
      name: 'Logo.png',
      kind: 'image',
      url: '/assets/logo.png',
    };
    seedEditor({ bottomTab: 'images', leftTab: 'scene', assets: [asset] });
    const stage = renderWithProviders(<AssetManager />);
    expect(
      stage.container.querySelector('.vs-asset-add-image')?.textContent
    ).toBe('Add to 3D scene');
    stage.unmount();
    seedEditor({ bottomTab: 'images', leftTab: 'compose', assets: [asset] });
    const { container } = renderWithProviders(<AssetManager />);
    expect(container.querySelector('.vs-asset-add-image')?.textContent).toBe(
      'Add to Compose scene'
    );
  });

  it('an audio card on Compose adds an audio layer (D78)', async () => {
    seedEditor({
      bottomTab: 'audio',
      leftTab: 'compose',
      activeComposeSceneId: 'cs-1',
      assets: [
        { id: 'au1', name: 'Song.mp3', kind: 'audio', url: '/assets/song.mp3' },
      ],
    });
    hold('compose_layer', 'cs-1');
    const { container } = renderWithProviders(<AssetManager />);
    const add = container.querySelector<HTMLButtonElement>(
      '.vs-asset-add-audio'
    )!;
    expect(add.textContent).toBe('Add to Compose scene');
    fireEvent.click(add);
    await waitFor(() => {
      const layer = docsOf<{ kind: string; assetId: string | null }>(
        'compose_layer'
      ).find((l) => l.kind === 'audio');
      expect(layer?.assetId).toBe('au1');
    });
  });

  it('an animation card leads with Set as idle, disabled until an avatar is selected (D77)', async () => {
    const user = userEvent.setup();
    seedEditor({
      bottomTab: 'animations',
      selectedNodeId: null,
      assets: [
        { id: 'an1', name: 'Wave.fbx', kind: 'animation', url: '/a/wave.fbx' },
      ],
    });
    const { container } = renderWithProviders(<AssetManager />);
    const idle = container.querySelector<HTMLButtonElement>(
      '.vs-asset-apply-animation'
    )!;
    expect(idle.textContent).toBe('Set as idle');
    expect(idle.getAttribute('aria-disabled')).toBe('true');
    expect(idle.title).toBe('Select an avatar first');
    await user.click(container.querySelector('.vs-asset-more')!);
    const base = document.querySelector<HTMLElement>(
      '.vs-asset-apply-animation-base'
    )!;
    expect(base.getAttribute('aria-disabled')).toBe('true');
    expect(base.title).toBe('Select an avatar first');
  });

  it('the ⋯ menu holds the apply actions that fit the selection, before Delete (DOCK-7)', async () => {
    const user = userEvent.setup();
    seedEditor({
      bottomTab: 'images',
      nodes: [makeNode({ kind: 'camera', name: 'Cam' })],
      selectedNodeId: 'node-1',
      assets: [
        { id: 'i1', name: 'Sky.png', kind: 'image', url: '/assets/sky.png' },
      ],
    });
    const { container } = renderWithProviders(<AssetManager />);
    // Apply actions are no longer on the card face.
    expect(container.querySelector('.vs-asset-set-camera-bg')).toBeNull();
    await user.click(container.querySelector('.vs-asset-more')!);
    const rows = Array.from(document.querySelectorAll('[role="menuitem"]'));
    const bg = rows.findIndex((r) =>
      r.classList.contains('vs-asset-set-camera-bg')
    );
    const del = rows.findIndex((r) => r.classList.contains('vs-asset-delete'));
    expect(bg).toBeGreaterThanOrEqual(0);
    expect(del).toBeGreaterThan(bg);
    // A camera isn't a texture target: no texture entry, and no hint either.
    expect(document.querySelector('.vs-asset-apply-texture')).toBeNull();
    expect(document.querySelector('.vs-asset-apply-image-hint')).toBeNull();
  });

  it('an image with an unfitting object selected shows a disabled hint entry', async () => {
    const user = userEvent.setup();
    seedEditor({
      bottomTab: 'images',
      nodes: [makeNode({ kind: 'light', name: 'Lamp' })],
      selectedNodeId: 'node-1',
      assets: [
        { id: 'i1', name: 'Sky.png', kind: 'image', url: '/assets/sky.png' },
      ],
    });
    const { container } = renderWithProviders(<AssetManager />);
    await user.click(container.querySelector('.vs-asset-more')!);
    const hint = document.querySelector<HTMLElement>(
      '.vs-asset-apply-image-hint'
    )!;
    expect(hint.getAttribute('aria-disabled')).toBe('true');
    expect(hint.title).toBe('Select billboard/particle/camera');
  });

  it('shows the one Upload button on every tab', () => {
    for (const bottomTab of ['models', 'create', 'presets'] as const) {
      seedEditor({ bottomTab, assets: [] });
      const { container, unmount } = renderWithProviders(<AssetManager />);
      expect(container.querySelector('.vs-upload')?.textContent).toBe(
        'Upload…'
      );
      expect(container.querySelector('.vs-upload-menu')).toBeTruthy();
      // The pickers are always mounted, the Live2D folder one as a folder
      // picker.
      expect(
        container.querySelector('input[type="file"][webkitdirectory]')
      ).toBeTruthy();
      unmount();
    }
  });

  it('the Upload picker accepts every supported file type', () => {
    seedEditor({ bottomTab: 'images', assets: [] });
    const { container } = renderWithProviders(<AssetManager />);
    const accept = container
      .querySelector('input[type="file"][accept*=".vrm"]')
      ?.getAttribute('accept');
    for (const ext of [
      '.glb',
      '.fbx',
      '.bvh',
      '.png',
      '.svg',
      '.mp4',
      '.mp3',
      '.zip',
    ])
      expect(accept).toContain(ext);
  });

  it('the ▾ menu offers Files…, Upload Live2D and Live2D Zip', async () => {
    const user = userEvent.setup();
    seedEditor({ bottomTab: 'images', assets: [] });
    const { container } = renderWithProviders(<AssetManager />);
    await user.click(container.querySelector('.vs-upload-menu')!);
    expect(document.querySelector('.vs-upload-files')?.textContent).toContain(
      'Files…'
    );
    expect(document.querySelector('.vs-upload-live2d')?.textContent).toContain(
      'Upload Live2D'
    );
    expect(
      document.querySelector('.vs-upload-live2d-zip')?.textContent
    ).toContain('Live2D Zip');
  });

  it('the ▾ menu opens the uploading help section', async () => {
    const { useHelpStore } = await import('../src/help/helpStore');
    useHelpStore.setState({ open: false, topic: null, anchor: null });
    const user = userEvent.setup();
    seedEditor({ bottomTab: 'images', assets: [] });
    const { container } = renderWithProviders(<AssetManager />);
    await user.click(container.querySelector('.vs-upload-menu')!);
    await user.click(document.querySelector('.vs-upload-help')!);
    const help = useHelpStore.getState();
    expect(help.open).toBe(true);
    expect(help.topic).toBe('assets');
    expect(help.anchor).toBe('uploading');
  });

  it('a picked zip without a Live2D model is stored as a plain file', async () => {
    const { api } = await import('../src/api/client');
    vi.mocked(api.uploadAsset).mockClear();
    vi.mocked(api.uploadAsset).mockResolvedValueOnce({
      id: 'z',
      name: 'stuff.zip',
      kind: 'image',
      url: '/x',
    } as never);
    seedEditor({ bottomTab: 'images', assets: [] });
    const { container } = renderWithProviders(<AssetManager />);
    const input = container.querySelector(
      'input[type="file"][accept*=".vrm"]'
    ) as HTMLInputElement;
    const zip = new File(['not a zip'], 'stuff.zip', {
      type: 'application/zip',
    });
    fireEvent.change(input, { target: { files: [zip] } });
    await waitFor(() =>
      expect(vi.mocked(api.uploadAsset)).toHaveBeenCalledWith(
        expect.any(String),
        zip
      )
    );
  });

  it('groups the tabs under labels, with Timeline last', () => {
    seedEditor({ bottomTab: 'models' });
    const { container } = renderWithProviders(<AssetManager />);
    const groups = Array.from(container.querySelectorAll('[role="group"]'));
    expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual([
      'Add',
      'Files',
      'Attach',
      'Libraries',
      null,
    ]);
    expect(groups[4].textContent).toBe('Timeline');
  });

  it('on Compose hides the 3D-only tabs and calls Create "Layers"', () => {
    seedEditor({ bottomTab: 'models', leftTab: 'compose' });
    const { container } = renderWithProviders(<AssetManager />);
    for (const cls of ['models', 'animations', 'components', 'effects'])
      expect(container.querySelector(`.vs-tab-${cls}`)).toBeNull();
    const create = container.querySelector('.vs-tab-create');
    expect(create?.textContent).toBe('Layers');
    // The remembered Models tab shows as Layers but is not overwritten.
    expect(create?.getAttribute('aria-pressed')).toBe('true');
    expect(
      container.querySelector('[data-testid="mock-create-palette"]')
    ).toBeTruthy();
    expect(useLayoutStore.getState().bottomTab).toBe('models');
  });

  it('search names the tab on file tabs and is disabled elsewhere', () => {
    seedEditor({ bottomTab: 'images' });
    const first = renderWithProviders(<AssetManager />);
    const search =
      first.container.querySelector<HTMLInputElement>('.vs-asset-search')!;
    expect(search.placeholder).toBe('Search Images…');
    expect(search.disabled).toBe(false);
    first.unmount();
    seedEditor({ bottomTab: 'create' });
    const { container } = renderWithProviders(<AssetManager />);
    expect(
      container.querySelector<HTMLInputElement>('.vs-asset-search')!.disabled
    ).toBe(true);
  });

  it('marks tabs that fit the selection with a described dot', () => {
    seedEditor({
      bottomTab: 'create',
      nodes: [makeNode({ kind: 'camera' })],
      selectedNodeId: 'node-1',
    });
    const { container } = renderWithProviders(<AssetManager />);
    const effects = container.querySelector('.vs-tab-effects')!;
    const models = container.querySelector('.vs-tab-models')!;
    const id = effects.getAttribute('aria-describedby');
    expect(id).toBeTruthy();
    expect(document.getElementById(id!)?.textContent).toBe(
      'Fits the selected object'
    );
    // The name stays the label.
    expect(effects.textContent).toBe('Effects');
    expect(models.getAttribute('aria-describedby')).toBeNull();
  });
});

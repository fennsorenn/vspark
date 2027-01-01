/**
 * Every document type has a place in the tree (dev-notes/plans/
 * mesh-home-tree.md, phase 1): a representative document of each type yields
 * the parent the placement table gives it.
 */
import { describe, expect, it } from 'vitest';
import { modelOf } from '@fennsorenn/mesh';
import {
  COMMAND_TYPES,
  commandMailboxId,
  MODELS,
  nodeStreamId,
  parentFromFields,
  remoteRefOf,
  RUNTIME,
  SCENE_TREE_TYPES,
  STREAM,
  TAB_TYPES,
  type ModelName,
  TYPES_WITH_PARENT_FIELDS,
} from '../src/models.js';
import { soundCueId } from '../src/types.js';
import { viewerPresenceHome, viewerPresenceId } from '../src/audioOutput.js';

type Ref = { rtype: string; id: string } | null;
const home = (id: string): Ref => ({ rtype: 'home', id });
const project = (id = 'p1'): Ref => ({ rtype: 'project', id });
const node = (id: string): Ref => ({ rtype: 'scene_node', id });
const layer = (id: string): Ref => ({ rtype: 'compose_layer', id });

/** [document, expected parent] cases per type. */
const CASES: Record<
  Exclude<ModelName, (typeof COMMAND_TYPES)[number] | 'sound_cue'>,
  [Record<string, unknown>, Ref][]
> = {
  node_stream: [
    [{ id: nodeStreamId('n1', 'vmc_pose'), nodeId: 'n1' }, node('n1')],
  ],
  scene_node: [
    [
      { id: 'n2', parentId: 'n1', rootSceneNodeId: 'r', projectId: 'p1' },
      node('n1'),
    ],
    [
      { id: 'n1', parentId: null, rootSceneNodeId: 'r', projectId: 'p1' },
      node('r'),
    ],
    [
      { id: 'r', parentId: null, rootSceneNodeId: 'r', projectId: 'p1' },
      project(),
    ],
  ],
  behavior: [[{ id: 'b', nodeId: 'n1' }, node('n1')]],
  camera_effect: [[{ id: 'e', nodeId: 'n1' }, node('n1')]],
  compose_layer: [
    [
      { id: 'l2', parentId: 'l1', rootComposeSceneId: 'cs', projectId: 'p1' },
      layer('l1'),
    ],
    [
      { id: 'l1', parentId: null, rootComposeSceneId: 'cs', projectId: 'p1' },
      layer('cs'),
    ],
    [
      { id: 'cs', parentId: null, rootComposeSceneId: 'cs', projectId: 'p1' },
      project(),
    ],
  ],
  track_clip: [
    [{ id: 'c', ownerNodeId: 'n1', ownerLayerId: null }, node('n1')],
    [{ id: 'c', ownerNodeId: null, ownerLayerId: 'l1' }, layer('l1')],
  ],
  animation_clip: [[{ id: 'a', sourceNodeId: 'n1' }, node('n1')]],
  scheduled_animation: [[{ id: 's', avatarNodeId: 'n1' }, node('n1')]],
  clip_playback: [
    [
      { id: 'cp', clipId: 'c' },
      { rtype: 'track_clip', id: 'c' },
    ],
  ],
  logic: [
    [{ id: 'g', ownerKind: 'project', ownerId: 'p1' }, project()],
    [{ id: 'g', ownerKind: 'scene_node', ownerId: 'n1' }, node('n1')],
    [{ id: 'g', ownerKind: 'compose_layer', ownerId: 'l1' }, layer('l1')],
    [
      { id: 'g', ownerKind: 'action', ownerId: 'act' },
      { rtype: 'action', id: 'act' },
    ],
    [
      { id: 'g', ownerKind: 'behavior', ownerId: 'b' },
      { rtype: 'behavior', id: 'b' },
    ],
  ],
  action: [[{ id: 'act', projectId: 'p1' }, project()]],
  runtime_override: [
    [{ id: 'o', targetKind: 'scene_node', targetId: 'n1' }, node('n1')],
    [{ id: 'o', targetKind: 'compose_layer', targetId: 'l1' }, layer('l1')],
  ],
  spawn: [
    [{ id: 'sp', kind: 'scene_node', sceneId: 'r' }, node('r')],
    // Of another home's content: a patch in the writer's tree.
    [{ id: 'sp', kind: 'scene_node', sceneId: 'r', home: 'S' }, home('S')],
  ],
  data_field: [
    [
      { id: 'n1:f', scope: 'n1', scopeKind: 'scene_node', field: 'f' },
      node('n1'),
    ],
    [
      { id: ':f', scope: '', scopeKind: null, field: 'f', home: 'S' },
      home('S'),
    ],
    // Scoped to another home's entity: a patch in the writer's tree.
    [
      {
        id: '~S:n1:f',
        scope: 'n1',
        scopeKind: 'scene_node',
        field: 'f',
        home: 'S',
      },
      home('S'),
    ],
  ],
  media_playback: [
    [{ id: 'm', targetKind: 'scene_node', targetId: 'n1' }, node('n1')],
  ],
  viewer_presence: [
    [{ id: viewerPresenceId('S#tab'), projectId: 'p1' }, home('S#tab')],
  ],
  audio_settings: [[{ id: 'as:p1', projectId: 'p1' }, project()]],
  asset_file: [[{ id: 'f', projectId: 'p1' }, project()]],
  project: [[{ id: 'p1', name: 'P', home: 'S' }, home('S')]],
  audio_route: [[{ id: 'ar:p1', projectId: 'p1' }, project()]],
  video_settings: [[{ id: 'vs:p1', projectId: 'p1' }, project()]],
  theme: [[{ id: 't', projectId: 'p1' }, project()]],
  look: [
    [
      { id: 'lk', themeId: 't' },
      { rtype: 'theme', id: 't' },
    ],
  ],
  video_route: [[{ id: 'vr:p1', projectId: 'p1' }, project()]],
  server_status: [
    [
      { id: 'st', of: { rtype: 'behavior', id: 'b1' }, home: 'S' },
      { rtype: 'behavior', id: 'b1' },
    ],
    [{ id: 'st', home: 'S' }, home('S')],
  ],
  variable: [[{ id: 'v', projectId: 'p1', scope: '', name: 'x' }, project()]],
  runtime_variable: [
    [{ id: 'v', projectId: 'p1', scope: '', name: 'x' }, project()],
  ],
  emotion_profile: [[{ id: 'ep', projectId: 'p1' }, project()]],
  plugin: [[{ id: 'S:pl', pluginId: 'pl', server: 'S' }, home('S')]],
  plugin_name: [
    [{ id: 'pn:S:pl', pluginId: 'pl', server: 'S', name: {} }, home('S')],
  ],
  plugin_account: [[{ id: 'pa', projectId: 'p1' }, project()]],
  plugin_app: [[{ id: 'p1:prov', projectId: 'p1' }, project()]],
  plugin_catalog: [[{ id: 'pl', pluginId: 'pl', home: 'S' }, home('S')]],
  plugin_status: [[{ id: 'pl:s', pluginId: 'pl', home: 'S' }, home('S')]],
};

const DECLS = new Map(
  MODELS.map((c) => [modelOf(c).rtype as ModelName, modelOf(c).decl])
);
const messages = [...DECLS].filter(([, d]) => d.message).map(([t]) => t);

const parentOf = parentFromFields as (
  name: ModelName,
  doc: Record<string, unknown>
) => Ref;

describe('document parents (models.ts)', () => {
  it('covers every document type', () => {
    const documents = [...DECLS.keys()].filter((t) => !messages.includes(t));
    expect(Object.keys(CASES).sort()).toEqual(documents.sort());
    expect([...TYPES_WITH_PARENT_FIELDS].sort()).toEqual(documents);
  });

  for (const [name, cases] of Object.entries(CASES))
    it(`${name}`, () => {
      for (const [doc, expected] of cases) {
        expect(parentOf(name as ModelName, doc), JSON.stringify(doc)).toEqual(
          expected
        );
        // The mesh refuses a place the model doesn't list.
        expect(DECLS.get(name as ModelName)!.parents).toContain(
          expected!.rtype
        );
      }
    });

  it('only what may sit at a home is allowed there by default', () => {
    // A create that names no parent goes under the writer's own home; on a tab
    // that home ends with the page. Every other type refuses such a create.
    const atHome = [...DECLS]
      .filter(([, d]) => !d.message && (d.parents ?? ['home']).includes('home'))
      .map(([t]) => t);
    expect(atHome.sort()).toEqual([
      'data_field',
      'plugin',
      'plugin_catalog',
      'plugin_name',
      'plugin_status',
      'project',
      'server_status',
      'spawn',
      'viewer_presence',
    ]);
  });

  it('what targets a spawned copy hangs off the spawn document', () => {
    const o = { id: 'o', targetKind: 'scene_node', targetId: 'sp1' };
    const rtypeOf = (id: string) => (id === 'sp1' ? 'spawn' : undefined);
    expect(parentFromFields('runtime_override', o, rtypeOf)).toEqual({
      rtype: 'spawn',
      id: 'sp1',
    });
    expect(parentFromFields('runtime_override', o)).toEqual(node('sp1'));
  });

  it('commands and sound cues are messages, with a mailbox each', () => {
    expect(messages.sort()).toEqual([...COMMAND_TYPES, 'sound_cue'].sort());
    for (const t of COMMAND_TYPES) {
      expect(DECLS.get(t)!.parents).toEqual(['home']);
      expect(commandMailboxId(t, 'S')).toBe(`${t}@S`);
    }
    expect(DECLS.get('sound_cue')!.parents).toEqual(['project', 'scene_node']);
  });

  it('a scene grant leaves sound cues to a grant of their own', () => {
    expect(SCENE_TREE_TYPES).not.toContain('sound_cue');
    expect(SCENE_TREE_TYPES).toContain('node_stream');
  });

  it('a tab subscribes to every document type but the server streams', () => {
    expect([...TAB_TYPES].sort()).toEqual(
      Object.keys(CASES)
        .filter((t) => t !== 'node_stream')
        .sort()
    );
  });

  it('pose and blendshape streams are not signed, all else is', () => {
    expect(STREAM.props.signed).toBe(false);
    expect(STREAM.props.transport).toBe('lossy');
    expect(DECLS.get('node_stream')!.channels).toEqual([STREAM]);
    expect(RUNTIME.props.signed).toBe(true);
    for (const [t, d] of DECLS)
      if (t !== 'node_stream') expect(d.channels ?? []).not.toContain(STREAM);
  });

  it('runtime state stays when its writer is offline (until V5)', () => {
    expect(RUNTIME.props.endsWithWriter).toBe(false);
    expect(RUNTIME.props.persisted).toBe(false);
  });

  it('no type keeps a sibling order in the mesh (until V7)', () => {
    for (const [t, d] of DECLS)
      if (!d.message) expect(d.ordered, t).toBe(false);
  });

  it('a malformed document has no parent', () => {
    expect(parentOf('project', { id: 'p1' })).toBeNull();
    expect(parentOf('action', { id: 'a', projectId: '' })).toBeNull();
    expect(parentOf('viewer_presence', { id: 'other' })).toBeNull();
    expect(
      parentOf('data_field', { id: ':f', scope: '', scopeKind: null })
    ).toBeNull();
  });

  it('a presence id names the page’s home', () => {
    expect(viewerPresenceHome(viewerPresenceId('S#t'))).toBe('S#t');
    expect(viewerPresenceHome('vp:')).toBeNull();
    expect(viewerPresenceHome('x')).toBeNull();
  });

  it('a scene node with a remoteRef mounts the remote node it names', () => {
    const mountOf = DECLS.get('scene_node')!.mountOf!;
    const mount = {
      id: 'm',
      kind: 'scene',
      parentId: null,
      rootSceneNodeId: 'm',
      projectId: 'p1',
      components: { remoteRef: { ownerPeerId: 'A', remoteObjectId: 's' } },
    };
    expect(mountOf(mount)).toEqual({
      home: 'A',
      root: { rtype: 'scene_node', id: 's' },
    });
    // The mount still sits in its own project.
    expect(parentOf('scene_node', mount)).toEqual(project());
    expect(remoteRefOf(mount)).toEqual({
      ownerPeerId: 'A',
      remoteObjectId: 's',
    });
    expect(mountOf({ id: 'n', components: {} })).toBeNull();
    expect(
      mountOf({ id: 'n', components: { remoteRef: { ownerPeerId: 'A' } } })
    ).toBeNull();
    expect(mountOf({ id: 'n' })).toBeNull();
  });

  it('a project’s sound cue does not share the project’s id', () => {
    expect(soundCueId('p1')).toBe('sc:p1');
  });
});

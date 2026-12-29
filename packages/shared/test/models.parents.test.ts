/**
 * Every document type has a place in the tree (dev-notes/plans/
 * mesh-home-tree.md, phase 1): a representative document of each type yields
 * the parent the placement table gives it.
 */
import { describe, expect, it } from 'vitest';
import { modelOf } from '@fennsorenn/mesh';
import {
  MODELS,
  MODELS_VERSION,
  modelDecl,
  remoteRefOf,
  type ModelName,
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
  Exclude<ModelName, 'node_stream'>,
  [Record<string, unknown>, Ref][]
> = {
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
  sound_cue: [
    [{ id: soundCueId('p1'), projectId: 'p1', cueId: 'c' }, project()],
    [{ id: 'r:sound', projectId: 'p1', sceneId: 'r', cueId: 'c' }, node('r')],
  ],
  server_status: [
    [
      { id: 'st', of: { rtype: 'scene_node', id: 'n1' }, home: 'S' },
      node('n1'),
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
  plugin_command: [[{ id: 'cmd', action: 'refresh', home: 'S' }, home('S')]],
  plugin_status: [[{ id: 'pl:s', pluginId: 'pl', home: 'S' }, home('S')]],
  obs_command: [
    [{ id: 'o', action: 'add_compose_scene', projectId: 'p1' }, project()],
  ],
  hotkey_command: [[{ id: 'h', action: 'retry', home: 'S' }, home('S')]],
  project_archive: [
    [{ id: 'x', action: 'export', projectId: 'p1', home: 'S' }, project()],
    [
      { id: 'x', action: 'import', targetProjectId: 'p2', home: 'S' },
      project('p2'),
    ],
    [{ id: 'x', action: 'import', home: 'S' }, home('S')],
  ],
  theme_file: [[{ id: 'tf', action: 'import', projectId: 'p1' }, project()]],
  library_command: [
    [{ id: 'lc', action: 'copy_asset', projectId: 'p1' }, project()],
  ],
};

const NAMES = MODELS.map((c) => modelOf(c).rtype as ModelName);

const parentOf = (name: ModelName, doc: Record<string, unknown>): Ref => {
  const model = modelDecl(name) as {
    parent?: (d: Record<string, unknown>) => Ref;
  };
  return model.parent ? model.parent(doc) : null;
};

describe('document parents (models.ts)', () => {
  it('is version 6', () => {
    expect(MODELS_VERSION).toBe(6);
  });

  it('covers every type but node_stream', () => {
    expect(Object.keys(CASES).sort()).toEqual(
      NAMES.filter((k) => k !== 'node_stream').sort()
    );
  });

  for (const [name, cases] of Object.entries(CASES))
    it(`${name}`, () => {
      for (const [doc, expected] of cases)
        expect(parentOf(name as ModelName, doc), JSON.stringify(doc)).toEqual(
          expected
        );
    });

  it('every type but node_stream declares a parent', () => {
    for (const name of NAMES)
      expect('parent' in modelDecl(name), name).toBe(name !== 'node_stream');
  });

  it('a stream frame has no parent: it is keyed by its subject node', () => {
    expect(parentOf('node_stream', { id: 'n1', nodeId: 'n1' })).toBeNull();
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
    const mountOf = modelDecl('scene_node').mountOf!;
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

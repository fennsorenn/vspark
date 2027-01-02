/**
 * Where documents sit (dev-notes/plans/mesh-home-tree.md, phase 1), and the rows
 * SQLite and the REST API keep them as (models/rows.ts): a row names the parent in
 * columns of its own, a document doesn't.
 */
import { describe, expect, it } from 'vitest';
import { modelOf, type NodeRef } from '@fennsorenn/mesh';
import {
  COMMAND_TYPES,
  commandMailboxId,
  HOME_TYPES,
  MODELS,
  docOfRow,
  PROJECT_TYPES,
  parentOfRow,
  remoteRefOf,
  RUNTIME,
  SCENE_TREE_TYPES,
  STREAM,
  TAB_TYPES,
  type ModelName,
  rowOfDoc,
  TYPES_WITH_PARENT_COLUMNS,
} from '../src/models.js';
import { soundCueId } from '../src/types.js';

const project = (id = 'p1'): NodeRef => ({ rtype: 'project', id });
const node = (id: string): NodeRef => ({ rtype: 'scene_node', id });
const scene = (id: string): NodeRef => ({ rtype: 'scene', id });
const layer = (id: string): NodeRef => ({ rtype: 'compose_layer', id });

/** Per type: rows, each with the ancestors of the document it holds, nearest
 *  first. */
const CASES: Record<string, [Record<string, unknown>, NodeRef[]][]> = {
  scene: [
    [
      {
        id: 'r',
        kind: 'scene',
        parentId: null,
        rootSceneNodeId: 'r',
        projectId: 'p1',
      },
      [project()],
    ],
  ],
  scene_node: [
    [
      { id: 'n2', parentId: 'n1', rootSceneNodeId: 'r', projectId: 'p1' },
      [node('n1'), scene('r'), project()],
    ],
    [
      { id: 'n1', parentId: null, rootSceneNodeId: 'r', projectId: 'p1' },
      [scene('r'), project()],
    ],
  ],
  behavior: [[{ id: 'b', nodeId: 'n1' }, [node('n1'), project()]]],
  camera_effect: [[{ id: 'e', nodeId: 'n1' }, [node('n1'), project()]]],
  compose_layer: [
    [
      { id: 'l2', parentId: 'l1', rootComposeSceneId: 'cs', projectId: 'p1' },
      [layer('l1'), layer('cs'), project()],
    ],
    [
      { id: 'l1', parentId: null, rootComposeSceneId: 'cs', projectId: 'p1' },
      [layer('cs'), project()],
    ],
    [
      { id: 'cs', parentId: null, rootComposeSceneId: null, projectId: 'p1' },
      [project()],
    ],
  ],
  track_clip: [
    [{ id: 'c', ownerNodeId: 'n1', ownerLayerId: null }, [node('n1')]],
    [{ id: 'c', ownerNodeId: null, ownerLayerId: 'l1' }, [layer('l1')]],
  ],
  animation_clip: [[{ id: 'a', sourceNodeId: 'n1' }, [node('n1')]]],
  scheduled_animation: [
    [{ id: 's', avatarNodeId: 'n1', clipId: 'kept' }, [node('n1')]],
  ],
  clip_playback: [
    [{ id: 'cp', clipId: 'c' }, [{ rtype: 'track_clip', id: 'c' }]],
  ],
  logic: [
    ...(
      ['project', 'scene_node', 'compose_layer', 'action', 'behavior'] as const
    ).map((rtype): [Record<string, unknown>, NodeRef[]] => [
      { id: 'g', ownerKind: rtype, ownerId: 'o' },
      [{ rtype, id: 'o' }],
    ]),
  ],
  // `targetKind` stays in the document.
  media_playback: [
    [{ id: 'm', targetKind: 'scene_node', targetId: 'n1' }, [node('n1')]],
  ],
  look: [
    [
      { id: 'lk', themeId: 't', projectId: 'p1' },
      [{ rtype: 'theme', id: 't' }, project()],
    ],
  ],
  ...Object.fromEntries(
    [
      'asset_file',
      'action',
      'theme',
      'variable',
      'emotion_profile',
      'audio_settings',
      'video_settings',
      'plugin_account',
      'plugin_app',
    ].map((t) => [t, [[{ id: 'x', projectId: 'p1' }, [project()]]]])
  ),
};

const DECLS = new Map(
  MODELS.map((c) => [modelOf(c).rtype as ModelName, modelOf(c).decl])
);
const messages = [...DECLS].filter(([, d]) => d.message).map(([t]) => t);

/** What each row keeps when it becomes a document. */
const KEPT: Record<string, string[]> = {
  media_playback: ['targetKind'],
  scheduled_animation: ['clipId'],
};

describe('rows and documents (models/rows.ts)', () => {
  it('covers every type with a parent column', () => {
    expect(Object.keys(CASES).sort()).toEqual(
      [...TYPES_WITH_PARENT_COLUMNS].sort()
    );
  });

  for (const [rtype, cases] of Object.entries(CASES))
    it(rtype, () => {
      for (const [row, chain] of cases) {
        const full = { name: 'N', ...row };
        expect(parentOfRow(rtype, full), JSON.stringify(row)).toEqual(chain[0]);
        // The mesh refuses a place the model doesn't list.
        expect(DECLS.get(rtype as ModelName)!.parents).toContain(
          chain[0]!.rtype
        );
        const doc = docOfRow(rtype, full);
        expect(Object.keys(doc).sort()).toEqual(
          ['id', 'name', ...(KEPT[rtype] ?? [])].sort()
        );
        // And back: the tables and the REST answers keep their fields.
        expect(rowOfDoc(rtype, doc, chain)).toEqual(full);
      }
    });

  it('a type without a table is the same as a row and as a document', () => {
    const d = { id: 'vp:S#t', projectId: 'p1' };
    expect(parentOfRow('viewer_presence', d)).toBeNull();
    expect(docOfRow('viewer_presence', d)).toEqual(d);
    expect(rowOfDoc('viewer_presence', d, [project()])).toEqual(d);
  });

  it('a row that names a scene as a node hangs off the scene', () => {
    const isScene = (id: string) => id === 'r';
    for (const [rtype, row] of [
      ['logic', { id: 'x', ownerKind: 'scene_node', ownerId: 'r' }],
      ['track_clip', { id: 'x', ownerNodeId: 'r', ownerLayerId: null }],
      ['behavior', { id: 'x', nodeId: 'r' }],
    ] as const) {
      expect(parentOfRow(rtype, row, isScene)).toEqual(scene('r'));
      // The row keeps its form.
      const doc = docOfRow(rtype, row);
      expect(rowOfDoc(rtype, doc, [scene('r'), project()])).toEqual(row);
    }
    expect(
      parentOfRow('scene_node', {
        id: 'n',
        parentId: 'r',
        rootSceneNodeId: 'r',
      })
    ).toEqual(scene('r'));
  });

  it('a malformed row names no parent', () => {
    expect(parentOfRow('action', { id: 'a', projectId: '' })).toBeNull();
    expect(parentOfRow('scene_node', { id: 'n' })).toBeNull();
    expect(
      parentOfRow('logic', { id: 'g', ownerKind: 'other', ownerId: 'x' })
    ).toBeNull();
  });
});

describe('document parents (models.ts)', () => {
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

  it('commands and sound cues are messages, with a mailbox each', () => {
    expect(messages.sort()).toEqual([...COMMAND_TYPES, 'sound_cue'].sort());
    for (const t of COMMAND_TYPES) {
      expect(DECLS.get(t)!.parents).toEqual(['home']);
      expect(commandMailboxId(t, 'S')).toBe(`${t}@S`);
    }
    expect(DECLS.get('sound_cue')!.parents).toEqual([
      'project',
      'scene',
      'scene_node',
    ]);
  });

  it('a scene grant leaves sound cues to a grant of their own', () => {
    expect(SCENE_TREE_TYPES).not.toContain('sound_cue');
    expect(SCENE_TREE_TYPES).toContain('node_stream');
  });

  it('a tab subscribes to every document type but the server streams', () => {
    expect([...TAB_TYPES].sort()).toEqual(
      [...DECLS.keys()]
        .filter((t) => t !== 'node_stream' && !messages.includes(t))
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

  it('the mesh keeps the order of layers, themes, looks and behaviors', () => {
    const ordered = [...DECLS]
      .filter(([, d]) => !d.message && d.ordered !== false)
      .map(([t]) => t);
    expect(ordered.sort()).toEqual([
      'behavior',
      'compose_layer',
      'look',
      'theme',
    ]);
  });

  it('what hangs off a node may hang off a scene; a scene only off a project', () => {
    for (const [t, d] of DECLS)
      expect(!!d.parents?.includes('scene'), t).toBe(
        !!d.parents?.includes('scene_node')
      );
    expect(DECLS.get('scene')!.parents).toEqual(['project']);
  });

  it('a tab takes the types at a home for the server, the rest per project', () => {
    expect([...HOME_TYPES, ...PROJECT_TYPES].sort()).toEqual(
      [...TAB_TYPES].sort()
    );
    expect([...HOME_TYPES].sort()).toEqual([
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

  it('a scene with a remoteRef mounts the scene it names, a node the node', () => {
    const mountOf = DECLS.get('scene')!.mountOf!;
    const mount = {
      id: 'm',
      components: { remoteRef: { ownerPeerId: 'A', remoteObjectId: 's' } },
    };
    expect(mountOf(mount)).toEqual({
      home: 'A',
      root: { rtype: 'scene', id: 's' },
    });
    expect(DECLS.get('scene_node')!.mountOf!(mount)).toEqual({
      home: 'A',
      root: { rtype: 'scene_node', id: 's' },
    });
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

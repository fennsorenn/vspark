/**
 * `@stored` (src/mesh/stored.ts) and the generated list of stored types
 * (src/mesh/stored.autoload.generated.ts): every type the server stored
 * through the hand-kept `BINDINGS` array before the move to class models
 * (dev-notes/plans/mesh-0.3-class-models.md) is still stored, with the same
 * table, tab rights and hooks. What only said "ours" (`persists`) is the tap's
 * since mesh 0.4.
 */
import { describe, expect, it } from 'vitest';
import { SHARE_RTYPE } from '@fennsorenn/mesh';
import { ThemeModel } from '@vspark/shared/models';
import { AUTOLOADED_STORED } from '../src/mesh/stored.autoload.generated.js';
import {
  stored,
  type StoredClass,
  storedBinding,
  TAB_AUTHORED,
  TAB_READ_DELETE,
} from '../src/mesh/stored.js';

type Hook =
  | 'validate'
  | 'beforeSave'
  | 'persists'
  | 'onSaved'
  | 'onRemoving'
  | 'onRemoved';
const RU_D = { read: true, update: true, delete: true };
const R = { read: true };

/** rtype → [table, tab rights, withPrev, hooks], as BINDINGS had them. */
const BEFORE: Record<string, [string, object, boolean, Hook[]]> = {
  [SHARE_RTYPE]: ['mesh_shares', R, false, []],
  scene: ['scene_nodes', TAB_AUTHORED, false, ['validate', 'onSaved']],
  scene_node: ['scene_nodes', TAB_AUTHORED, false, ['validate', 'onRemoving']],
  behavior: [
    'behaviors',
    TAB_AUTHORED,
    true,
    ['validate', 'persists', 'onSaved', 'onRemoved'],
  ],
  camera_effect: [
    'camera_effects',
    TAB_AUTHORED,
    false,
    ['validate', 'persists'],
  ],
  compose_layer: [
    'compose_layers',
    TAB_AUTHORED,
    false,
    ['validate', 'persists'],
  ],
  track_clip: ['track_clips', TAB_AUTHORED, false, ['persists']],
  animation_clip: [
    'animation_clips',
    TAB_READ_DELETE,
    false,
    ['validate', 'persists'],
  ],
  scheduled_animation: [
    'scheduled_animations',
    TAB_READ_DELETE,
    false,
    ['persists'],
  ],
  logic: [
    'logic',
    TAB_AUTHORED,
    false,
    ['validate', 'persists', 'onSaved', 'onRemoving', 'onRemoved'],
  ],
  action: ['actions', TAB_AUTHORED, true, ['validate', 'onSaved']],
  variable: ['variables', TAB_AUTHORED, false, ['validate']],
  emotion_profile: ['emotion_profiles', TAB_AUTHORED, false, ['validate']],
  plugin_account: [
    'plugin_accounts',
    RU_D,
    false,
    ['validate', 'onSaved', 'onRemoving'],
  ],
  plugin_app: ['plugin_apps', TAB_AUTHORED, false, ['validate']],
  clip_playback: ['clip_playback', TAB_AUTHORED, false, ['persists']],
  media_playback: ['media_playback', TAB_READ_DELETE, false, ['persists']],
  audio_settings: ['audio_settings', TAB_AUTHORED, false, ['validate']],
  asset_file: ['asset_files', R, false, ['persists']],
  video_settings: ['video_settings', TAB_AUTHORED, false, ['validate']],
  theme: ['themes', TAB_AUTHORED, false, []],
  look: ['looks', TAB_AUTHORED, false, ['persists']],
  project: [
    'projects',
    TAB_AUTHORED,
    true,
    ['validate', 'onSaved', 'onRemoved'],
  ],
};

const HOOKS: Hook[] = [
  'validate',
  'beforeSave',
  'persists',
  'onSaved',
  'onRemoving',
  'onRemoved',
];

describe('@stored', () => {
  const bindings = AUTOLOADED_STORED.map(storedBinding);

  it('stores the same types as before', () => {
    expect(bindings.map((b) => b.rtype).sort()).toEqual(
      Object.keys(BEFORE).sort()
    );
  });

  for (const cls of AUTOLOADED_STORED as StoredClass[]) {
    const b = storedBinding(cls);
    it(b.rtype, () => {
      const [table, clients, withPrev, hooks] = BEFORE[b.rtype];
      expect(b.table).toBe(table);
      expect(b.clients).toEqual(clients);
      expect(b.withPrev).toBe(withPrev);
      const has = (h: Hook) =>
        (h === 'validate' ? cls.validate : b[h]) !== undefined;
      expect(HOOKS.filter(has)).toEqual(HOOKS.filter((h) => hooks.includes(h)));
    });
  }

  it('takes the type from the model it extends', () => {
    @stored({ table: 't', clients: R })
    class Stored extends ThemeModel {
      static persists(): boolean {
        return false;
      }
    }
    const b = storedBinding(Stored);
    expect(b.rtype).toBe('theme');
    expect(b.persists?.({})).toBe(false);
  });

  it('needs a model class or an rtype', () => {
    @stored({ table: 't', clients: R })
    class Plain {}
    expect(() => storedBinding(Plain)).toThrow(/model class/);
    class Undecorated {}
    expect(() => storedBinding(Undecorated)).toThrow(/not decorated/);
  });
});

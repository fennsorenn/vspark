/**
 * `@stored` (src/mesh/stored.ts) and the generated list of stored types
 * (src/mesh/stored.autoload.generated.ts): every type the server stored
 * through the hand-kept `BINDINGS` array before the move to class models
 * (dev-notes/plans/mesh-0.3-class-models.md) is still stored, with the same
 * table, tab rights and hooks. What only said "ours" (`persists`) is the tap's
 * since mesh 0.4.
 */
import { describe, expect, it } from 'vitest';
import { GRANT_RTYPE, SHARE_RTYPE } from '@fennsorenn/mesh';
import { ThemeModel } from '@vspark/shared/models';
import { AUTOLOADED_STORED } from '../src/mesh/stored.autoload.generated.js';
import { stored, type StoredClass, storedBinding } from '../src/mesh/stored.js';

type Hook =
  | 'validate'
  | 'beforeSave'
  | 'persists'
  | 'onSaved'
  | 'onRemoving'
  | 'onRemoved';

/** rtype → [table, withPrev, hooks], as BINDINGS had them. */
const BEFORE: Record<string, [string, boolean, Hook[]]> = {
  [SHARE_RTYPE]: ['mesh_shares', false, []],
  [GRANT_RTYPE]: ['grants', false, ['persists']],
  scene: ['scene_nodes', false, ['validate', 'onSaved']],
  scene_node: ['scene_nodes', false, ['validate', 'onRemoving']],
  behavior: [
    'behaviors',
    true,
    ['validate', 'persists', 'onSaved', 'onRemoved'],
  ],
  camera_effect: ['camera_effects', false, ['validate', 'persists']],
  compose_layer: ['compose_layers', false, ['validate', 'persists']],
  track_clip: ['track_clips', false, ['persists']],
  animation_clip: ['animation_clips', false, ['validate', 'persists']],
  scheduled_animation: ['scheduled_animations', false, ['persists']],
  logic: [
    'logic',
    false,
    ['validate', 'persists', 'onSaved', 'onRemoving', 'onRemoved'],
  ],
  action: ['actions', true, ['validate', 'onSaved']],
  variable: ['variables', false, ['validate']],
  emotion_profile: ['emotion_profiles', false, ['validate']],
  plugin_account: [
    'plugin_accounts',
    false,
    ['validate', 'onSaved', 'onRemoving'],
  ],
  plugin_app: ['plugin_apps', false, ['validate']],
  clip_playback: ['clip_playback', false, ['persists']],
  media_playback: ['media_playback', false, ['persists']],
  audio_settings: ['audio_settings', false, ['validate']],
  asset_file: ['asset_files', false, ['persists']],
  video_settings: ['video_settings', false, ['validate']],
  theme: ['themes', false, []],
  look: ['looks', false, ['persists']],
  project: ['projects', true, ['validate', 'onSaved', 'onRemoved']],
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
      const [table, withPrev, hooks] = BEFORE[b.rtype];
      expect(b.table).toBe(table);
      expect(b.withPrev).toBe(withPrev);
      const has = (h: Hook) =>
        (h === 'validate' ? cls.validate : b[h]) !== undefined;
      expect(HOOKS.filter(has)).toEqual(HOOKS.filter((h) => hooks.includes(h)));
    });
  }

  it('takes the type from the model it extends', () => {
    @stored({ table: 't' })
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
    @stored({ table: 't' })
    class Plain {}
    expect(() => storedBinding(Plain)).toThrow(/model class/);
    class Undecorated {}
    expect(() => storedBinding(Undecorated)).toThrow(/not decorated/);
  });
});

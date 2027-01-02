import { SignalNode } from '@vspark/shared/signal';
import { Node } from '@vspark/shared/node';
import { eventIn, valueIn } from '@vspark/shared/node_decorators';
import { isEnabledHere, setEnabledHere } from '../../mesh/activation.js';
import { getMeshCollection } from '../../mesh/index.js';

/** What a fire does to the behavior's `enabled` flag. */
export type BehaviorEnableMode = 'toggle' | 'on' | 'off';

export const BEHAVIOR_ENABLE_MODES: readonly BehaviorEnableMode[] = [
  'toggle',
  'on',
  'off',
];

interface SetBehaviorEnabledConfig {
  behaviorId?: string;
  mode?: string;
}

/**
 * Turns a behavior on or off, or flips it. The write goes to the behavior's
 * mesh document (`enabled`), the same field as the editor's checkbox: it is
 * saved, every tab sees it, and the behavior managers start or stop the
 * behavior as they do for that checkbox. Like the checkbox it is this server's
 * own switch for a behavior of a mounted scene. An unknown behavior does
 * nothing.
 */
@SignalNode({
  label: 'Set Behavior Enabled',
  description:
    "Turns a behavior on or off, or toggles it (saved, like the behavior's checkbox).",
  tags: ['scene'],
  color: '#3a7a5a',
})
export class SetBehaviorEnabled extends Node {
  static readonly kind = 'set_behavior_enabled';

  @valueIn('behaviorId', 'String') behaviorId!: () => string | undefined;
  /** `toggle` (default), `on` or `off`. */
  @valueIn('mode', 'String') mode!: () => string | undefined;

  @eventIn('fire', 'Trigger')
  onFire(): void {
    const cfg = (this.config ?? {}) as SetBehaviorEnabledConfig;
    const id = this.behaviorId() || cfg.behaviorId;
    if (!id) return;
    const col = getMeshCollection('behavior');
    const doc = col?.get(id) as { id: string; enabled?: boolean } | undefined;
    if (!col || !doc) return;
    const raw = this.mode() || cfg.mode;
    const mode: BehaviorEnableMode = BEHAVIOR_ENABLE_MODES.includes(
      raw as BehaviorEnableMode
    )
      ? (raw as BehaviorEnableMode)
      : 'toggle';
    const on = isEnabledHere(doc);
    const next = mode === 'toggle' ? !on : mode === 'on';
    if (next !== on) setEnabledHere(col, id, next);
  }
}

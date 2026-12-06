/**
 * i18n keys of the trigger → steps model's parts. Built-in parts live in the
 * `actions` namespace (`triggers.<type>.label`, `steps.<type>.label`,
 * `presets.<id>.label`, each with a `.description`); a plugin's parts in the
 * plugin's namespace under the same keys.
 */
import {
  ACTION_KIND,
  pluginKey,
  stepType,
  stepsOf,
  triggerType,
  type ActionPresetDef,
  type ActionSettings,
} from '@vspark/shared/actions';

type Part = 'label' | 'description';

const qualify = (plugin: string | undefined, key: string) =>
  plugin ? pluginKey(plugin, key) : key;

export const triggerKey = (type: string, part: Part) => {
  const d = triggerType(type);
  return part === 'label' && d?.labelKey
    ? d.labelKey
    : qualify(d?.plugin, `triggers.${type}.${part}`);
};
/** Response steps keep their `responses.<id>` label (a plugin's: its own key). */
export const stepKey = (type: string, part: Part) => {
  const d = stepType(type);
  return part === 'label' && d?.labelKey
    ? d.labelKey
    : qualify(d?.plugin, `steps.${type}.${part}`);
};
export const presetKey = (p: ActionPresetDef, part: Part) =>
  qualify(p.plugin, `presets.${p.id}.${part}`);

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** The trigger / first step type of an action's settings ('' when none). */
export function triggerTypeOf(settings: ActionSettings | undefined): string {
  const t = settings?.trigger;
  return isObj(t) && typeof t.type === 'string' ? t.type : '';
}
export function firstStepTypeOf(settings: ActionSettings | undefined): string {
  const first = stepsOf(settings?.steps)[0];
  return isObj(first) && typeof first.type === 'string' ? first.type : '';
}

/** What an action "is" for a list or a title: its first step, else its trigger. */
export function actionTitleKey(action: {
  kind: string;
  settings?: ActionSettings;
}): string | null {
  if (action.kind !== ACTION_KIND) return null;
  const step = firstStepTypeOf(action.settings);
  if (step && stepType(step)) return stepKey(step, 'label');
  const trig = triggerTypeOf(action.settings);
  if (trig && triggerType(trig)) return triggerKey(trig, 'label');
  return 'editor.untitled';
}

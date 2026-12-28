import type { NodeKindMeta } from '@vspark/shared/signal';

/**
 * Plain names for port and setting ids on the logic canvas (decision 41 of
 * plan ux-layout-b-bundles, B17).
 *
 * - Built-in kinds: the `signalNodes` namespace — a kind's own name
 *   (`kinds.<kind>.<id>`, for an output also `kindOutputs.<kind>.<id>`
 *   first), else the shared name of the id (`names.<id>`, for an output also
 *   `outputs.<id>` first). The backend test
 *   `signal.portLabels.test.ts` checks every built-in port and setting has
 *   one in en and de.
 * - Plugin kinds: the plugin's descriptor (`display.portLabels` /
 *   `display.settingLabels`, English).
 * - Otherwise, and for names a user typed (the named fields of the
 *   field-editor kinds, the named groups of Regex Match), the id itself:
 *   humanized, or as typed.
 *
 * The raw id stays reachable as the element's tooltip wherever a label is
 * shown.
 */

/** What a label needs to know about the node's kind: the catalog entry, or
 *  just the kind id for a kind the catalog does not know. */
export type LabelKind = Pick<NodeKindMeta, 'kind'> &
  Partial<
    Pick<NodeKindMeta, 'plugin' | 'display' | 'inputPorts' | 'outputPorts'>
  >;

/** A `t` bound to the `signalNodes` namespace. */
export type LabelT = (keys: string[], opts: { defaultValue: string }) => string;

/** Kinds whose extra input ports are names the user typed (config.fields). */
export const USER_NAMED_INPUT_KINDS = new Set([
  'pack_event',
  'set_data',
  'overlive_send_chat',
  'text_format',
  'format_number',
  'format_record',
]);

/** Kinds whose extra output ports are names the user typed (regex groups). */
const USER_NAMED_OUTPUT_KINDS = new Set(['regex']);

/** The id in words: `minRank` → "Min rank", `scene_entity` → "Scene
 *  entity". */
export function humanizeId(id: string): string {
  const words = id
    .replace(/[_\-.]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return id;
  const text = words
    .map((w) => (w.length > 1 && /^[A-Z0-9]+$/.test(w) ? w : w.toLowerCase()))
    .join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function userNamed(
  k: LabelKind,
  port: string,
  side: 'input' | 'output'
): boolean {
  const kinds =
    side === 'input' ? USER_NAMED_INPUT_KINDS : USER_NAMED_OUTPUT_KINDS;
  if (!kinds.has(k.kind)) return false;
  const declared = side === 'input' ? k.inputPorts : k.outputPorts;
  // Without the catalog entry the declared ports are unknown: keep the
  // translated name for the ids the kind is known to declare.
  return declared ? !declared.some((p) => p.name === port) : false;
}

/** The plain name of a port. */
export function portLabel(
  t: LabelT,
  k: LabelKind,
  port: string,
  side: 'input' | 'output'
): string {
  if (userNamed(k, port, side)) return port;
  if (k.plugin) return k.display?.portLabels?.[port] ?? humanizeId(port);
  const keys =
    side === 'output'
      ? [
          `kindOutputs.${k.kind}.${port}`,
          `kinds.${k.kind}.${port}`,
          `outputs.${port}`,
          `names.${port}`,
        ]
      : [`kinds.${k.kind}.${port}`, `names.${port}`];
  return t(keys, { defaultValue: humanizeId(port) });
}

/** The plain name of a setting (a config key that is not a port). */
export function settingLabel(t: LabelT, k: LabelKind, key: string): string {
  if (k.plugin) return k.display?.settingLabels?.[key] ?? humanizeId(key);
  return t([`kinds.${k.kind}.${key}`, `names.${key}`], {
    defaultValue: humanizeId(key),
  });
}

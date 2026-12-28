/**
 * Where a logic node's "?" points (decision 46 of plan ux-layout-b-bundles):
 * the `logic` help section that explains its kind, or `logic#nodes` for a
 * kind no section covers. A test checks every anchor here exists in the en
 * and de help pages.
 */

const BY_KIND: Record<string, string> = {
  system_hotkey: 'hotkeys',
  if_else: 'conditions',
  equals: 'conditions',
  chat_rank: 'conditions',
  regex: 'conditions',
  text_format: 'conditions',
  set_variable: 'variables',
  increment_variable: 'variables',
  variable: 'variables',
  logic_id: 'variables',
  cooldown: 'combos',
  combo_threshold: 'combos',
  combo_timeout: 'combos',
  send_trigger: 'custom-triggers',
  on_trigger: 'custom-triggers',
  spawn_clip: 'spawn-clip',
  colour_set_colour: 'colour-lights',
};

/** Every anchor the map can return (for the test). */
export const NODE_HELP_ANCHORS = [
  'nodes',
  'triggers',
  ...new Set(Object.values(BY_KIND)),
];

/** The `logic` help anchor for a node kind. */
export function nodeHelpAnchor(kind: string): string {
  // The stream triggers and actions of the Overlive accounts.
  if (kind.startsWith('overlive_')) return 'triggers';
  return BY_KIND[kind] ?? 'nodes';
}

/**
 * Composites in the create palette (see @vspark/shared/composites and
 * dev-notes/plans/composites.md): which ones there are and placing one. The
 * document side — markers, part protection, dissolving, setting writes —
 * lives in mesh/composites.ts, next to the write helpers that enforce it.
 */
import {
  Bell,
  BellRing,
  Crown,
  History,
  Hourglass,
  Megaphone,
  MessageSquare,
  MessagesSquare,
  MessageSquareText,
  Puzzle,
  Target,
  Timer,
  Trophy,
  type LucideIcon,
} from 'lucide-react';
import { type CompositeRootRtype } from '@vspark/shared/composites';
import { getBuiltinPreset, instantiatePreset } from '../../../api/client';

export {
  withThemeDefaults,
  renameTriggerBase,
  renameVariable,
} from '@vspark/shared/placement';
export {
  commitSettingWrites,
  previewSettingWrites,
  compositeOf,
  compositeView,
  dissolveComposite,
  setCompositeDemo,
  owningCompositeId,
} from '../../../mesh/composites';

// ── Palette ─────────────────────────────────────────────────────────────────

export interface CompositeDef {
  type: string;
  /** Built-in payload served by GET /api/presets/builtin/:id. */
  presetId: string;
  rootRtype: CompositeRootRtype;
  icon: LucideIcon;
  /** English fallback; the label is `composites:type.<type>`. */
  label: string;
  /** Set for composites a plugin registered. */
  plugin?: string;
}

export const COMPOSITE_DEFS: CompositeDef[] = [
  {
    type: 'alert',
    presetId: 'builtin:composite-alert',
    rootRtype: 'compose_layer',
    icon: Bell,
    label: 'Alert',
  },
  {
    type: 'chat_overlay',
    presetId: 'builtin:composite-chat-overlay',
    rootRtype: 'compose_layer',
    icon: MessageSquare,
    label: 'Chat Overlay',
  },
  {
    type: 'goal',
    presetId: 'builtin:composite-goal',
    rootRtype: 'compose_layer',
    icon: Target,
    label: 'Goal',
  },
  {
    type: 'countdown',
    presetId: 'builtin:composite-countdown',
    rootRtype: 'compose_layer',
    icon: Timer,
    label: 'Countdown',
  },
  {
    type: 'subathon',
    presetId: 'builtin:composite-subathon',
    rootRtype: 'compose_layer',
    icon: Hourglass,
    label: 'Subathon Timer',
  },
  {
    type: 'recent_events',
    presetId: 'builtin:composite-recent-events',
    rootRtype: 'compose_layer',
    icon: History,
    label: 'Recent Events',
  },
  {
    type: 'top_supporters',
    presetId: 'builtin:composite-top-supporters',
    rootRtype: 'compose_layer',
    icon: Trophy,
    label: 'Top Supporters',
  },
  {
    type: 'latest_event',
    presetId: 'builtin:composite-latest-event',
    rootRtype: 'compose_layer',
    icon: BellRing,
    label: 'Latest Event',
  },
  {
    type: 'top_supporter',
    presetId: 'builtin:composite-top-supporter',
    rootRtype: 'compose_layer',
    icon: Crown,
    label: 'Top Supporter',
  },
  {
    type: 'ad_break',
    presetId: 'builtin:composite-ad-break',
    rootRtype: 'compose_layer',
    icon: Megaphone,
    label: 'Ad Break',
  },
  {
    type: 'chat_overlay_3d',
    presetId: 'builtin:composite-chat-overlay-3d',
    rootRtype: 'scene_node',
    icon: MessagesSquare,
    label: 'Chat Overlay (3D)',
  },
  {
    type: 'scrolling_chat',
    presetId: 'builtin:composite-scrolling-chat',
    rootRtype: 'scene_node',
    icon: MessageSquareText,
    label: 'Scrolling Chat (3D)',
  },
];

/** Place a composite at the top of a scene (compose scene for layer
 *  composites). Resolves to the new root's id. Its documents arrive through
 *  the mesh, like any preset. */
export async function placeComposite(
  def: CompositeDef,
  target: {
    projectId: string;
    sceneId: string | null;
    composeSceneId: string | null;
  }
): Promise<string> {
  const preset = await getBuiltinPreset(def.presetId);
  const compose = def.rootRtype === 'compose_layer';
  // A fresh placement: the server gives it unique names and the themes'
  // looks (@vspark/shared/placement), as it does for the assistant's.
  const res = await instantiatePreset(
    preset.payload,
    target.projectId,
    // The route needs a 3D scene id; it is unused for layer roots.
    compose ? (target.sceneId ?? '') : target.sceneId!,
    compose ? target.composeSceneId : null,
    null,
    null,
    { place: true }
  );
  return res.rootId;
}

/** Add a plugin composite to the create palette. Its payload is served by the
 *  backend under `plugin:<pluginId>:<name>`; its label is
 *  `plugin-<pluginId>:type.<type>`. */
export function registerCompositeDef(
  pluginId: string,
  def: Omit<CompositeDef, 'icon'> & { icon?: LucideIcon }
): void {
  if (!def.type.startsWith(`${pluginId}_`))
    throw new Error(
      `composite type "${def.type}" of plugin "${pluginId}" must start with "${pluginId}_"`
    );
  if (COMPOSITE_DEFS.some((d) => d.type === def.type))
    throw new Error(`composite "${def.type}" already exists`);
  COMPOSITE_DEFS.push({ ...def, icon: def.icon ?? Puzzle, plugin: pluginId });
}

/** Remove a plugin's palette entries. */
export function unregisterCompositeDefs(pluginId: string): void {
  for (let i = COMPOSITE_DEFS.length - 1; i >= 0; i--)
    if (COMPOSITE_DEFS[i]!.plugin === pluginId) COMPOSITE_DEFS.splice(i, 1);
}

/** The palette label key of a composite. */
export const compositeLabelKey = (def: CompositeDef): string =>
  def.plugin
    ? `plugin-${def.plugin}:type.${def.type}`
    : `composites:type.${def.type}`;

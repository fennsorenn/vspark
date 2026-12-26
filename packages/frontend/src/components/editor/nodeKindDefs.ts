import {
  AudioLines,
  Baseline,
  Box,
  Camera,
  Drama,
  Film,
  Folder,
  Image,
  Lightbulb,
  PersonStanding,
  Rss,
  Shapes,
  Sparkles,
  Sun,
  SunMedium,
  Type,
  Volume2,
  type LucideIcon,
} from 'lucide-react';

// The node kinds the user can create (Create palette, tree "+ Add", bottom
// dock). Kept apart from createKinds.ts so that naming a node's kind does not
// pull in the create/write paths.

export interface NodeKindDef {
  /** English label; also the fallback if no translation is present. */
  label: string;
  /** Stable key into the `kinds:node.*` translation namespace. */
  i18nKey: string;
  kind: string;
  /** Only meaningful for `kind === 'light'`. */
  lightType?: string;
  /** Only meaningful for `kind === 'audio'`: 'simple' | 'directional'. */
  audioType?: string;
  icon: LucideIcon;
}

export const NODE_KIND_DEFS: NodeKindDef[] = [
  { label: 'Group', i18nKey: 'group', kind: 'group', icon: Folder },
  { label: 'Avatar', i18nKey: 'avatar', kind: 'avatar', icon: PersonStanding },
  { label: 'Model', i18nKey: 'model', kind: 'model', icon: Box },
  { label: 'Prop', i18nKey: 'prop', kind: 'prop', icon: Shapes },
  {
    label: 'Point Light',
    i18nKey: 'light_point',
    kind: 'light',
    lightType: 'point',
    icon: Lightbulb,
  },
  {
    label: 'Directional Light',
    i18nKey: 'light_directional',
    kind: 'light',
    lightType: 'directional',
    icon: SunMedium,
  },
  { label: 'Camera', i18nKey: 'camera', kind: 'camera', icon: Camera },
  {
    label: 'Light Rays',
    i18nKey: 'godray_caster',
    kind: 'godray_caster',
    icon: Sun,
  },
  { label: 'Particle', i18nKey: 'particle', kind: 'particle', icon: Sparkles },
  { label: 'Billboard', i18nKey: 'billboard', kind: 'billboard', icon: Image },
  { label: 'Video', i18nKey: 'video', kind: 'video', icon: Film },
  {
    label: 'Audio (Simple)',
    i18nKey: 'audio_simple',
    kind: 'audio',
    audioType: 'simple',
    icon: Volume2,
  },
  {
    label: 'Audio (Spatial)',
    i18nKey: 'audio_directional',
    kind: 'audio',
    audioType: 'directional',
    icon: AudioLines,
  },
  {
    label: 'Plain Text',
    i18nKey: 'text_troika',
    kind: 'text_troika',
    icon: Type,
  },
  {
    label: 'Rich Text',
    i18nKey: 'text_canvas',
    kind: 'text_canvas',
    icon: Baseline,
  },
  {
    label: 'Feed (3D data overlay)',
    i18nKey: 'feed',
    kind: 'feed',
    icon: Rss,
  },
  { label: 'Live2D Avatar', i18nKey: 'live2d', kind: 'live2d', icon: Drama },
];

/** The `kinds:node.*` key naming an existing node: the palette entry it was
 *  made from (a point light reads "Point Light"), else its bare kind. */
export function nodeKindI18nKey(node: {
  kind: string;
  components?: Record<string, unknown>;
}): string {
  const sub = (node.components?.[node.kind] ?? {}) as {
    lightType?: string;
    audioType?: string;
  };
  const def = NODE_KIND_DEFS.find(
    (d) =>
      d.kind === node.kind &&
      (d.lightType === undefined || d.lightType === sub.lightType) &&
      (d.audioType === undefined || d.audioType === sub.audioType)
  );
  return def?.i18nKey ?? node.kind;
}

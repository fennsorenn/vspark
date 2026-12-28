import { useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { X, Search } from 'lucide-react';
import { VRM_BONE_NAMES } from '@vspark/shared/signal';
import { HelpButton } from '../../help/HelpButton';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { useEditorStore } from '../../store/editorStore';
import type { StageObject } from '../../store/editorStore';
import { useAssets } from '../../mesh/assets';
import './boneBodyMap.css';

/** The body map: a silhouette with a dot for each main VRM humanoid bone, used
 *  to attach a node to a bone. It opens under an avatar row while a node is
 *  dragged over it (drop mode), from the avatar's "Paste onto bone…" and from
 *  "Attached to" in Properties (pick mode, with a search for the bones the map
 *  has no dot for: fingers, eyes, jaw, toes). */

/** Size of the map's coordinate box (CSS pixels). */
export const MAP_W = 150;
export const MAP_H = 250;

/** The main bones and where their dots sit. The figure faces the viewer, so
 *  its left side is on the right. */
export const BODY_MAP_DOTS: readonly { bone: string; x: number; y: number }[] =
  [
    { bone: 'head', x: 75, y: 24 },
    { bone: 'neck', x: 75, y: 46 },
    { bone: 'upperChest', x: 75, y: 62 },
    { bone: 'chest', x: 75, y: 80 },
    { bone: 'spine', x: 75, y: 100 },
    { bone: 'hips', x: 75, y: 120 },
    { bone: 'leftShoulder', x: 92, y: 56 },
    { bone: 'leftUpperArm', x: 106, y: 78 },
    { bone: 'leftLowerArm', x: 118, y: 104 },
    { bone: 'leftHand', x: 126, y: 134 },
    { bone: 'rightShoulder', x: 58, y: 56 },
    { bone: 'rightUpperArm', x: 44, y: 78 },
    { bone: 'rightLowerArm', x: 32, y: 104 },
    { bone: 'rightHand', x: 24, y: 134 },
    { bone: 'leftUpperLeg', x: 86, y: 152 },
    { bone: 'leftLowerLeg', x: 88, y: 196 },
    { bone: 'leftFoot', x: 90, y: 232 },
    { bone: 'rightUpperLeg', x: 64, y: 152 },
    { bone: 'rightLowerLeg', x: 62, y: 196 },
    { bone: 'rightFoot', x: 60, y: 232 },
  ];

/** How far (map pixels) from a dot the pointer still counts as on it. */
const HIT_RADIUS = 14;

/** "leftUpperArm" → "Left Upper Arm": the fallback for a bone name with no
 *  translation (a non-standard rig). */
export const formatBoneName = (name: string) =>
  name.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());

/** The translated name of a humanoid bone. */
export function boneLabel(t: TFunction, bone: string): string {
  return t(`sceneGraph:boneNames.${bone}`, {
    defaultValue: formatBoneName(bone),
  });
}

/** The dot (of the bones `available`) nearest to map point (x, y), if one is
 *  within reach. */
export function nearestBodyMapBone(
  x: number,
  y: number,
  available: ReadonlySet<string>
): string | null {
  let best: string | null = null;
  let bestD = HIT_RADIUS * HIT_RADIUS;
  for (const d of BODY_MAP_DOTS) {
    if (!available.has(d.bone)) continue;
    const dd = (d.x - x) ** 2 + (d.y - y) ** 2;
    if (dd <= bestD) {
      bestD = dd;
      best = d.bone;
    }
  }
  return best;
}

/** The bones whose name (translated or the rig's own) holds every word of
 *  `query`, in the order the avatar lists them. Empty query → none. */
export function searchBones(
  query: string,
  bones: readonly string[],
  label: (bone: string) => string
): string[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return bones.filter((b) => {
    const hay = `${label(b)} ${b} ${formatBoneName(b)}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** Bone names of an avatar or model: the loaded VRM's (exact for that
 *  instance), else the ones its asset recorded at upload. Null for other
 *  kinds and for models with no humanoid bones. */
export function useBoneLookup(): (node: StageObject) => string[] | null {
  const vrmBonesByNode = useEditorStore((s) => s.vrmBonesByNode);
  const assets = useAssets();
  const byFile = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const a of assets) {
      const bones = a.metadata?.bones;
      if (bones && bones.length) m.set(a.url, bones);
    }
    return m;
  }, [assets]);
  return (node) => {
    if (node.kind !== 'avatar' && node.kind !== 'model') return null;
    const bones =
      vrmBonesByNode[node.id] ??
      (node.filePath ? (byFile.get(node.filePath) ?? null) : null);
    return bones && bones.length ? bones : null;
  };
}

/** The avatar's bones in the standard humanoid order (then any others). */
function orderBones(bones: readonly string[]): string[] {
  const rank = new Map<string, number>(VRM_BONE_NAMES.map((b, i) => [b, i]));
  return [...bones].sort((a, b) => (rank.get(a) ?? 999) - (rank.get(b) ?? 999));
}

export interface BoneBodyMapProps {
  /** The avatar or model the map is for. */
  avatarId: string;
  /** Its humanoid bone names. */
  bones: readonly string[];
  /** `drop`: a node is being dragged; releasing on a dot attaches it.
   *  `pick`: click a dot or search, then `onPick`. */
  mode: 'drop' | 'pick';
  /** The bone the node is attached to now (pick mode). */
  current?: string | null;
  /** Drop mode: released over `bone`. */
  onDropBone?: (bone: string, e: React.DragEvent) => void;
  /** Pick mode: `bone` chosen. */
  onPick?: (bone: string) => void;
  /** Pick mode: the × and Escape. */
  onClose?: () => void;
  /** Heading of the panel. */
  title?: string;
  style?: React.CSSProperties;
}

export function BoneBodyMap({
  avatarId,
  bones,
  mode,
  current = null,
  onDropBone,
  onPick,
  onClose,
  title,
  style,
}: BoneBodyMapProps) {
  const { t } = useTranslation('sceneGraph');
  const setHoveredBone = useEditorStore((s) => s.setHoveredBone);
  const setBodyMapNode = useEditorStore((s) => s.setBodyMapNode);
  const [hovered, setHovered] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const mapRef = useRef<HTMLDivElement>(null);
  const available = useMemo(() => new Set(bones), [bones]);
  const ordered = useMemo(() => orderBones(bones), [bones]);
  const label = (b: string) => boneLabel(t, b);
  const results = searchBones(query, ordered, label);

  // The viewport shows this avatar's skeleton while the map is open.
  useEffect(() => {
    setBodyMapNode(avatarId);
    return () => {
      if (useEditorStore.getState().bodyMapNodeId === avatarId)
        setBodyMapNode(null);
    };
  }, [avatarId, setBodyMapNode]);

  const hover = (bone: string | null) => {
    setHovered(bone);
    setHoveredBone(bone, avatarId);
  };
  // Clear the viewport highlight when the map goes away.
  useEffect(
    () => () => {
      if (useEditorStore.getState().hoveredBoneNodeId === avatarId)
        useEditorStore.getState().setHoveredBone(null);
    },
    [avatarId]
  );

  useEscapeKey(() => onClose?.(), mode === 'pick' && !!onClose);

  /** The dot under a drag, worked out from the pointer position by one
   *  handler on the whole map — so crossing the dots and the silhouette
   *  doesn't flicker the way per-element dragenter/leave would. */
  const boneAtEvent = (e: React.DragEvent): string | null => {
    const r = mapRef.current?.getBoundingClientRect();
    if (!r || r.width === 0) return null;
    const x = ((e.clientX - r.left) / r.width) * MAP_W;
    const y = ((e.clientY - r.top) / r.height) * MAP_H;
    return nearestBodyMapBone(x, y, available);
  };

  const dropHandlers =
    mode === 'drop'
      ? {
          onDragOver: (e: React.DragEvent) => {
            e.preventDefault();
            e.stopPropagation();
            const bone = boneAtEvent(e);
            if (bone !== hovered) hover(bone);
            e.dataTransfer.dropEffect = bone
              ? e.ctrlKey || e.metaKey
                ? 'copy'
                : 'move'
              : 'none';
          },
          onDragLeave: (e: React.DragEvent) => {
            const next = e.relatedTarget as Node | null;
            if (next && mapRef.current?.contains(next)) return;
            hover(null);
          },
          onDrop: (e: React.DragEvent) => {
            e.preventDefault();
            e.stopPropagation();
            const bone = boneAtEvent(e) ?? hovered;
            hover(null);
            if (bone) onDropBone?.(bone, e);
          },
        }
      : {};

  const shown = hovered ?? current;
  const status =
    mode === 'drop'
      ? hovered
        ? t('bodyMap.release')
        : t('bodyMap.pointAt')
      : t('bodyMap.clickBone');

  return (
    <div
      className="vs-bone-map bbm"
      style={style}
      // Clicks inside the map never reach the row or panel under it.
      onClick={(e) => e.stopPropagation()}
    >
      <div className="bbm-head">
        <span className="bbm-title">{title ?? t('bodyMap.title')}</span>
        <HelpButton
          topic="scene"
          anchor="attach-bone"
          tip={t('bones.help')}
          size={12}
        />
        <span style={{ flex: 1 }} />
        {mode === 'pick' && onClose && (
          <button
            type="button"
            className="vs-bone-map-close bbm-close"
            title={t('bodyMap.close')}
            aria-label={t('bodyMap.close')}
            onClick={onClose}
          >
            <X size={12} />
          </button>
        )}
      </div>

      {/* Search: every bone, fingers included (pick mode only — a drag
          leaves no way to type). */}
      {mode === 'pick' && (
        <div className="bbm-search-wrap">
          <label className="bbm-search">
            <Search size={11} aria-hidden />
            <input
              className="vs-bone-search"
              type="search"
              autoFocus
              value={query}
              placeholder={t('bodyMap.search')}
              aria-label={t('bodyMap.search')}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && results[0]) {
                  e.preventDefault();
                  onPick?.(results[0]);
                }
              }}
            />
          </label>
          {query.trim() !== '' && (
            <div className="bbm-results" role="listbox">
              {results.length === 0 ? (
                <div className="bbm-hint">{t('bodyMap.noMatch')}</div>
              ) : (
                results.slice(0, 8).map((b) => (
                  <button
                    key={b}
                    type="button"
                    role="option"
                    aria-selected={b === current}
                    className={`vs-bone-search-result bbm-result${
                      b === current ? ' bbm-current' : ''
                    }`}
                    onMouseEnter={() => hover(b)}
                    onMouseLeave={() => hover(null)}
                    onClick={() => onPick?.(b)}
                  >
                    {label(b)}
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}

      <div className="bbm-body">
        <div
          ref={mapRef}
          className="bbm-map"
          style={{ width: MAP_W, height: MAP_H }}
          {...dropHandlers}
        >
          <svg
            viewBox={`0 0 ${MAP_W} ${MAP_H}`}
            width={MAP_W}
            height={MAP_H}
            aria-hidden="true"
            style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
          >
            <g fill="#26262e" stroke="#3a3a46" strokeWidth="1.5">
              <ellipse cx="75" cy="26" rx="16" ry="19" />
              <path d="M52 52 Q75 44 98 52 L104 120 Q75 128 46 120 Z" />
              <path d="M52 54 L30 96 L20 134 L27 136 L40 100 L58 70 Z" />
              <path d="M98 54 L120 96 L130 134 L123 136 L110 100 L92 70 Z" />
              <path d="M50 120 L56 186 L54 236 L66 236 L70 186 L74 126 Z" />
              <path d="M100 120 L94 186 L96 236 L84 236 L80 186 L76 126 Z" />
            </g>
          </svg>
          {BODY_MAP_DOTS.filter((d) => available.has(d.bone)).map((d) => {
            const lit = d.bone === hovered;
            const cls = `vs-bone-dot bbm-dot${lit ? ' bbm-lit' : ''}${
              d.bone === current ? ' bbm-current' : ''
            }`;
            const pos = { left: d.x, top: d.y };
            return mode === 'pick' ? (
              <button
                key={d.bone}
                type="button"
                className={cls}
                style={pos}
                title={label(d.bone)}
                aria-label={label(d.bone)}
                aria-pressed={d.bone === current}
                onMouseEnter={() => hover(d.bone)}
                onMouseLeave={() => hover(null)}
                onFocus={() => hover(d.bone)}
                onBlur={() => hover(null)}
                onClick={() => onPick?.(d.bone)}
              />
            ) : (
              <span
                key={d.bone}
                className={cls}
                style={{ ...pos, pointerEvents: 'none' }}
                title={label(d.bone)}
              />
            );
          })}
        </div>
        <div className="bbm-side">
          <strong className="bbm-bone">{shown ? label(shown) : '—'}</strong>
          <span className="bbm-hint">{status}</span>
          <span className="bbm-hint">
            {mode === 'drop' ? t('bodyMap.dropHint') : t('bodyMap.pickHint')}
          </span>
        </div>
      </div>
    </div>
  );
}

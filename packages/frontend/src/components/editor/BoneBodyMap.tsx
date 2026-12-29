import { useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Search,
  X,
  ZoomIn,
} from 'lucide-react';
import { VRM_BONE_NAMES } from '@vspark/shared/signal';
import { HelpButton } from '../../help/HelpButton';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { useEditorStore } from '../../store/editorStore';
import type { StageObject } from '../../store/editorTypes';
import { useAssets } from '../../mesh/assets';
import {
  rawBoneName,
  rawBoneRef,
  vrm1BoneNames,
} from '../../rig/humanoidRigMap';
import type { SkeletonBone } from '../../rig/rigSkeleton';
import './boneBodyMap.css';

/** The bone picker: a body map (a silhouette with a dot for each main
 *  humanoid bone, and detail views of the head and each hand), a search, and
 *  the whole skeleton as a list ("All bones"). Used to attach a node to a
 *  bone of an avatar or a rigged model. It opens under an avatar's or model's
 *  row while a node is dragged over it (drop mode), from the row's "Paste onto
 *  bone…" and from "Attached to" in Properties (pick mode).
 *
 *  A rig that doesn't look humanoid (rig/humanoidRigMap.ts) gets the list
 *  only. Bones are passed around as stored references: a humanoid name, or
 *  `raw:<name>` for a bone by the rig's own name. */

/** Size of the map's coordinate box (CSS pixels). */
export const MAP_W = 150;
export const MAP_H = 250;

export type BodyMapView = 'body' | 'head' | 'leftHand' | 'rightHand';
interface Dot {
  bone: string;
  x: number;
  y: number;
}

/** The main bones and where their dots sit. The figure faces the viewer, so
 *  its left side is on the right. */
export const BODY_MAP_DOTS: readonly Dot[] = [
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

/** The head close up, face to the viewer. */
const HEAD_DOTS: readonly Dot[] = [
  { bone: 'head', x: 75, y: 50 },
  { bone: 'leftEye', x: 95, y: 84 },
  { bone: 'rightEye', x: 55, y: 84 },
  { bone: 'jaw', x: 75, y: 126 },
  { bone: 'neck', x: 75, y: 180 },
];

/** The left hand, fingers up, thumb toward the body (drawn on the left); the
 *  right hand is its mirror image. */
const LEFT_HAND_CHAINS: ReadonlyArray<readonly Dot[]> = [
  [
    { bone: 'leftThumbMetacarpal', x: 54, y: 186 },
    { bone: 'leftThumbProximal', x: 40, y: 160 },
    { bone: 'leftThumbDistal', x: 30, y: 136 },
  ],
  [
    { bone: 'leftIndexProximal', x: 62, y: 118 },
    { bone: 'leftIndexIntermediate', x: 60, y: 88 },
    { bone: 'leftIndexDistal', x: 58, y: 60 },
  ],
  [
    { bone: 'leftMiddleProximal', x: 82, y: 112 },
    { bone: 'leftMiddleIntermediate', x: 82, y: 78 },
    { bone: 'leftMiddleDistal', x: 82, y: 46 },
  ],
  [
    { bone: 'leftRingProximal', x: 101, y: 118 },
    { bone: 'leftRingIntermediate', x: 103, y: 88 },
    { bone: 'leftRingDistal', x: 105, y: 60 },
  ],
  [
    { bone: 'leftLittleProximal', x: 118, y: 132 },
    { bone: 'leftLittleIntermediate', x: 122, y: 108 },
    { bone: 'leftLittleDistal', x: 125, y: 86 },
  ],
];
const LEFT_HAND_DOTS: readonly Dot[] = [
  { bone: 'leftHand', x: 88, y: 204 },
  ...LEFT_HAND_CHAINS.flat(),
];
const mirror = (d: Dot): Dot => ({
  bone: d.bone.replace(/^left/, 'right'),
  x: MAP_W - d.x,
  y: d.y,
});

/** Every view's dots. */
export const BODY_MAP_VIEWS: Record<BodyMapView, readonly Dot[]> = {
  body: BODY_MAP_DOTS,
  head: HEAD_DOTS,
  leftHand: LEFT_HAND_DOTS,
  rightHand: LEFT_HAND_DOTS.map(mirror),
};

/** The body dots that open a detail view. */
const DETAIL_OF: Record<string, BodyMapView> = {
  head: 'head',
  leftHand: 'leftHand',
  rightHand: 'rightHand',
};

/** How long a drag has to stay on the head or a hand to open its detail
 *  view, and on the back arrow to go back (ms). */
export const DETAIL_DWELL_MS = 1000;
export const BACK_DWELL_MS = 500;

/** How far (map pixels) from a dot the pointer still counts as on it. */
const HIT_RADIUS = 14;

/** The back arrow's corner of a detail view (map pixels). */
const BACK_ZONE = { w: 26, h: 24 };

/** "leftUpperArm" → "Left Upper Arm": the fallback for a bone name with no
 *  translation. */
export const formatBoneName = (name: string) =>
  name.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());

/** The name to show for a bone reference: a humanoid bone's translated
 *  name, or a rig bone's own name. */
export function boneLabel(t: TFunction, bone: string): string {
  const raw = rawBoneName(bone);
  if (raw !== null) return raw;
  return t(`sceneGraph:boneNames.${bone}`, {
    defaultValue: formatBoneName(bone),
  });
}

/** The dot of `view` (of the bones `available`) nearest to map point
 *  (x, y), if one is within reach. */
export function nearestBodyMapBone(
  x: number,
  y: number,
  available: ReadonlySet<string>,
  view: BodyMapView = 'body'
): string | null {
  let best: string | null = null;
  let bestD = HIT_RADIUS * HIT_RADIUS;
  for (const d of BODY_MAP_VIEWS[view]) {
    if (!available.has(d.bone)) continue;
    const dd = (d.x - x) ** 2 + (d.y - y) ** 2;
    if (dd <= bestD) {
      bestD = dd;
      best = d.bone;
    }
  }
  return best;
}

/** The detail view `bone`'s dot opens, when the rig has bones to show there
 *  besides `bone` itself (eyes or jaw; fingers). */
export function detailViewOf(
  bone: string,
  available: ReadonlySet<string>
): BodyMapView | null {
  const view = DETAIL_OF[bone];
  if (!view) return null;
  return BODY_MAP_VIEWS[view].some(
    (d) => d.bone !== bone && d.bone !== 'neck' && available.has(d.bone)
  )
    ? view
    : null;
}

/** Whether map point (x, y) is on a detail view's back arrow. */
export function onBackArrow(view: BodyMapView, x: number, y: number) {
  return view !== 'body' && x <= BACK_ZONE.w && y <= BACK_ZONE.h;
}

/** What holding a drag still at map point (x, y) of `view` leads to: the
 *  view it switches to, after `delay` ms. `key` names the spot; the wait
 *  starts over whenever the key changes. Null: holding there does nothing. */
export function dwellAt(
  view: BodyMapView,
  x: number,
  y: number,
  available: ReadonlySet<string>
): { key: string; to: BodyMapView; delay: number } | null {
  if (onBackArrow(view, x, y))
    return { key: `back:${view}`, to: 'body', delay: BACK_DWELL_MS };
  if (view !== 'body') return null;
  const bone = nearestBodyMapBone(x, y, available, view);
  const to = bone ? detailViewOf(bone, available) : null;
  return to ? { key: `bone:${bone}`, to, delay: DETAIL_DWELL_MS } : null;
}

/** The view showing `bone` (a detail view for eyes, jaw and fingers). */
export function viewOfBone(bone: string | null): BodyMapView {
  if (!bone || BODY_MAP_DOTS.some((d) => d.bone === bone)) return 'body';
  for (const v of ['head', 'leftHand', 'rightHand'] as const)
    if (BODY_MAP_VIEWS[v].some((d) => d.bone === bone)) return v;
  return 'body';
}

/** The bones whose name (translated, the rig's own, or `alias`) holds every
 *  word of `query`, in the order given. Empty query → none. */
export function searchBones(
  query: string,
  bones: readonly string[],
  label: (bone: string) => string,
  alias?: (bone: string) => string | undefined
): string[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return bones.filter((b) => {
    const hay =
      `${label(b)} ${b} ${formatBoneName(b)} ${alias?.(b) ?? ''}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** The bones of an avatar or model, as the picker uses them. */
export interface BoneSet {
  /** The humanoid bones it has, in the standard order: the body map's
   *  dots. Empty when the rig doesn't look humanoid. */
  humanoid: string[];
  /** The whole skeleton (once a canvas has the model loaded). */
  skeleton: SkeletonBone[] | null;
  /** Every bone a node can be attached to, as stored references: the
   *  humanoid names, then `raw:<name>` for the other bones (those whose name
   *  no other bone has). */
  refs: string[];
}

/** The humanoid names in the standard humanoid order (then any others). */
function orderBones(bones: readonly string[]): string[] {
  const rank = new Map<string, number>(VRM_BONE_NAMES.map((b, i) => [b, i]));
  return [...bones].sort((a, b) => (rank.get(a) ?? 999) - (rank.get(b) ?? 999));
}

/** Names more than one bone of `skeleton` has. */
export function duplicateBoneNames(skeleton: readonly SkeletonBone[]) {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const b of skeleton) (seen.has(b.name) ? dup : seen).add(b.name);
  return dup;
}

/** A {@link BoneSet} from a skeleton, or (before load) from the humanoid
 *  names an asset recorded at upload. Null when there are no bones. */
export function boneSetOf(
  skeleton: readonly SkeletonBone[] | null,
  humanoidNames: readonly string[] | null
): BoneSet | null {
  if (skeleton && skeleton.length) {
    const humanoid = orderBones(
      skeleton.flatMap((b) => (b.humanoid ? [b.humanoid] : []))
    );
    const dup = duplicateBoneNames(skeleton);
    const raw = skeleton
      .filter((b) => !b.humanoid && b.name && !dup.has(b.name))
      .map((b) => rawBoneRef(b.name));
    return {
      humanoid,
      skeleton: [...skeleton],
      refs: [...humanoid, ...raw],
    };
  }
  if (humanoidNames && humanoidNames.length) {
    const humanoid = orderBones(vrm1BoneNames(humanoidNames));
    return { humanoid, skeleton: null, refs: humanoid };
  }
  return null;
}

/** The bones of an avatar or model: the loaded rig's (exact for that
 *  instance, VRM or not), else the humanoid names its asset recorded at
 *  upload (VRMs only). Null for other kinds and for models with no bones. */
export function useBoneLookup(): (node: StageObject) => BoneSet | null {
  const skeletonByNode = useEditorStore((s) => s.skeletonByNode);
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
  // One BoneSet per source list, so a component gets the same object on
  // every render while the bones don't change.
  const cache = useRef(new WeakMap<object, BoneSet | null>());
  return (node) => {
    if (node.kind !== 'avatar' && node.kind !== 'model') return null;
    const skeleton = skeletonByNode?.[node.id] ?? null;
    const names = skeleton
      ? null
      : (vrmBonesByNode[node.id] ??
        (node.filePath ? (byFile.get(node.filePath) ?? null) : null));
    const key = skeleton ?? names;
    if (!key) return null;
    if (!cache.current.has(key))
      cache.current.set(key, boneSetOf(skeleton, names));
    return cache.current.get(key) ?? null;
  };
}

export interface BoneBodyMapProps {
  /** The avatar or model the map is for. */
  avatarId: string;
  /** Its bones. */
  bones: BoneSet;
  /** `drop`: a node is being dragged; releasing on a dot (or a listed bone)
   *  attaches it. `pick`: click a dot, a listed bone or search, then
   *  `onPick`. */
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

/** The figure drawn behind a view's dots. */
function Silhouette({ view }: { view: BodyMapView }) {
  const body = (
    <>
      <ellipse cx="75" cy="26" rx="16" ry="19" />
      <path d="M52 52 Q75 44 98 52 L104 120 Q75 128 46 120 Z" />
      <path d="M52 54 L30 96 L20 134 L27 136 L40 100 L58 70 Z" />
      <path d="M98 54 L120 96 L130 134 L123 136 L110 100 L92 70 Z" />
      <path d="M50 120 L56 186 L54 236 L66 236 L70 186 L74 126 Z" />
      <path d="M100 120 L94 186 L96 236 L84 236 L80 186 L76 126 Z" />
    </>
  );
  const head = (
    <>
      <path d="M58 140 L58 206 L92 206 L92 140 Z" />
      <path d="M22 250 Q30 206 75 204 Q120 206 128 250 Z" />
      <ellipse cx="75" cy="88" rx="44" ry="56" />
      <ellipse cx="95" cy="84" rx="10" ry="5" fill="#1b1b1f" />
      <ellipse cx="55" cy="84" rx="10" ry="5" fill="#1b1b1f" />
      <path d="M62 118 Q75 126 88 118" fill="none" />
    </>
  );
  const hand = (
    <>
      <path d="M70 220 L70 250 L106 250 L106 220 Z" />
      <rect x="54" y="120" width="70" height="102" rx="16" />
      {LEFT_HAND_CHAINS.map((chain, i) => {
        const pts = chain.map((d) => `${d.x},${d.y}`).join(' ');
        return (
          <g key={i}>
            <polyline
              points={pts}
              fill="none"
              stroke="#3a3a46"
              strokeWidth="17"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <polyline
              points={pts}
              fill="none"
              stroke="#26262e"
              strokeWidth="14"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        );
      })}
    </>
  );
  return (
    <svg
      viewBox={`0 0 ${MAP_W} ${MAP_H}`}
      width={MAP_W}
      height={MAP_H}
      aria-hidden="true"
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
    >
      <g fill="#26262e" stroke="#3a3a46" strokeWidth="1.5">
        {view === 'body' && body}
        {view === 'head' && head}
        {view === 'leftHand' && hand}
        {view === 'rightHand' && (
          <g transform={`translate(${MAP_W} 0) scale(-1 1)`}>{hand}</g>
        )}
      </g>
    </svg>
  );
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
  const [view, setView] = useState<BodyMapView>(() => viewOfBone(current));
  const [allOpen, setAllOpen] = useState(false);
  const mapRef = useRef<HTMLDivElement>(null);
  // A drag held on the head, a hand or the back arrow (dwellAt).
  const dwell = useRef<{ key: string; timer: number } | null>(null);
  const available = useMemo(() => new Set(bones.humanoid), [bones]);
  const humanoidMap = bones.humanoid.length > 0;
  const label = (b: string) => boneLabel(t, b);
  // A humanoid bone is found by the rig's own name too.
  const ownName = useMemo(() => {
    const m = new Map<string, string>();
    for (const b of bones.skeleton ?? [])
      if (b.humanoid) m.set(b.humanoid, b.name);
    return m;
  }, [bones]);
  const results = searchBones(query, bones.refs, label, (b) => ownName.get(b));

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

  const stopDwell = () => {
    if (dwell.current) window.clearTimeout(dwell.current.timer);
    dwell.current = null;
  };
  useEffect(() => stopDwell, []);

  const showView = (v: BodyMapView) => {
    stopDwell();
    hover(null);
    setView(v);
  };

  useEscapeKey(
    () => (view !== 'body' ? showView('body') : onClose?.()),
    mode === 'pick' && !!onClose
  );

  /** The map point under a drag. */
  const mapPoint = (e: React.DragEvent): { x: number; y: number } | null => {
    const r = mapRef.current?.getBoundingClientRect();
    if (!r || r.width === 0) return null;
    return {
      x: ((e.clientX - r.left) / r.width) * MAP_W,
      y: ((e.clientY - r.top) / r.height) * MAP_H,
    };
  };

  /** The bone under a drag, worked out from the pointer position by one
   *  handler on the whole map (or list) — so crossing the dots and the
   *  silhouette doesn't flicker the way per-element dragenter/leave would. */
  const boneAtEvent = (e: React.DragEvent): string | null => {
    const row = (e.target as Element | null)?.closest?.('[data-bone-ref]');
    if (row) return row.getAttribute('data-bone-ref');
    const p = mapPoint(e);
    if (!p || !mapRef.current?.contains(e.target as Node)) return null;
    if (onBackArrow(view, p.x, p.y)) return null;
    return nearestBodyMapBone(p.x, p.y, available, view);
  };

  /** Holding the drag on the head or a hand opens its detail view; on the
   *  back arrow, goes back. The wait restarts when the pointer moves off
   *  the spot. */
  const trackDwell = (e: React.DragEvent) => {
    const p = mapRef.current?.contains(e.target as Node) ? mapPoint(e) : null;
    const next = p ? dwellAt(view, p.x, p.y, available) : null;
    if (next?.key === dwell.current?.key) return;
    stopDwell();
    if (next)
      dwell.current = {
        key: next.key,
        timer: window.setTimeout(() => showView(next.to), next.delay),
      };
  };

  const dropHandlers =
    mode === 'drop'
      ? {
          onDragOver: (e: React.DragEvent) => {
            e.preventDefault();
            e.stopPropagation();
            const bone = boneAtEvent(e);
            if (bone !== hovered) hover(bone);
            trackDwell(e);
            e.dataTransfer.dropEffect = bone
              ? e.ctrlKey || e.metaKey
                ? 'copy'
                : 'move'
              : 'none';
          },
          onDragLeave: (e: React.DragEvent) => {
            const next = e.relatedTarget as Node | null;
            if (next && e.currentTarget.contains(next)) return;
            stopDwell();
            hover(null);
          },
          onDrop: (e: React.DragEvent) => {
            e.preventDefault();
            e.stopPropagation();
            stopDwell();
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
  const hint = !humanoidMap
    ? t('bodyMap.listOnlyHint')
    : view !== 'body'
      ? mode === 'drop'
        ? t('bodyMap.backDropHint')
        : t('bodyMap.backPickHint')
      : mode === 'drop'
        ? t('bodyMap.dropHint')
        : t('bodyMap.pickHint');

  // The whole skeleton: in pick mode behind "All bones" (open for a rig
  // with no body map); in drop mode only for a rig with no body map (a drag
  // can't open the section).
  const showList = !!bones.skeleton && (mode === 'pick' ? true : !humanoidMap);
  const listOpen = !humanoidMap || allOpen;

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

      {/* Search: every bone (pick mode only — a drag leaves no way to
          type). */}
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
                    title={label(b)}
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
        {humanoidMap && (
          <div
            ref={mapRef}
            className="bbm-map"
            style={{ width: MAP_W, height: MAP_H }}
            {...dropHandlers}
          >
            <Silhouette view={view} />
            {view !== 'body' && (
              <div className="bbm-view-head">
                <button
                  type="button"
                  className="vs-bone-map-back bbm-back"
                  title={t('bodyMap.back')}
                  aria-label={t('bodyMap.back')}
                  onClick={() => showView('body')}
                >
                  <ArrowLeft size={13} />
                </button>
                <span className="bbm-view-title">{label(view)}</span>
              </div>
            )}
            {BODY_MAP_VIEWS[view]
              .filter((d) => available.has(d.bone))
              .map((d) => {
                const lit = d.bone === hovered;
                const cls = `vs-bone-dot bbm-dot${lit ? ' bbm-lit' : ''}${
                  d.bone === current ? ' bbm-current' : ''
                }`;
                const pos = { left: d.x, top: d.y };
                const detail =
                  view === 'body' ? detailViewOf(d.bone, available) : null;
                const zoomTip =
                  detail === 'head'
                    ? t('bodyMap.zoomHead')
                    : t('bodyMap.zoomHand');
                const zoomPos = { left: d.x + 10, top: d.y - 10 };
                return (
                  <span key={d.bone}>
                    {mode === 'pick' ? (
                      <button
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
                        className={cls}
                        style={{ ...pos, pointerEvents: 'none' }}
                        title={label(d.bone)}
                      />
                    )}
                    {detail &&
                      (mode === 'pick' ? (
                        <button
                          type="button"
                          className="vs-bone-zoom bbm-zoom"
                          style={zoomPos}
                          title={zoomTip}
                          aria-label={zoomTip}
                          onClick={() => showView(detail)}
                        >
                          <ZoomIn size={9} />
                        </button>
                      ) : (
                        <span
                          className="bbm-zoom"
                          style={{ ...zoomPos, pointerEvents: 'none' }}
                          aria-hidden
                        >
                          <ZoomIn size={9} />
                        </span>
                      ))}
                  </span>
                );
              })}
          </div>
        )}
        <div className="bbm-side">
          <strong className="bbm-bone">{shown ? label(shown) : '—'}</strong>
          <span className="bbm-hint">{status}</span>
          <span className="bbm-hint">{hint}</span>
        </div>
      </div>

      {showList && bones.skeleton && (
        <div className="bbm-all">
          {humanoidMap && (
            <button
              type="button"
              className="vs-bone-all-toggle bbm-all-toggle"
              aria-expanded={allOpen}
              onClick={() => setAllOpen((o) => !o)}
            >
              {allOpen ? (
                <ChevronDown size={12} aria-hidden />
              ) : (
                <ChevronRight size={12} aria-hidden />
              )}
              {t('bodyMap.allBones', { n: bones.skeleton.length })}
            </button>
          )}
          {listOpen && (
            <BoneTree
              skeleton={bones.skeleton}
              mode={mode}
              current={current}
              hovered={hovered}
              label={label}
              sameNameTip={t('bodyMap.sameName')}
              onHover={hover}
              onPick={(ref) => onPick?.(ref)}
              dropHandlers={dropHandlers}
            />
          )}
        </div>
      )}
    </div>
  );
}

/** The whole skeleton as an indented list: each bone's own name, and its
 *  humanoid name when it has one. A bone whose name another bone shares
 *  (and that has no humanoid name) can't be stored by name, so it is shown
 *  but can't be chosen. */
function BoneTree({
  skeleton,
  mode,
  current,
  hovered,
  label,
  sameNameTip,
  onHover,
  onPick,
  dropHandlers,
}: {
  skeleton: readonly SkeletonBone[];
  mode: 'drop' | 'pick';
  current: string | null;
  hovered: string | null;
  label: (ref: string) => string;
  sameNameTip: string;
  onHover: (ref: string | null) => void;
  onPick: (ref: string) => void;
  dropHandlers: Partial<React.DOMAttributes<HTMLDivElement>>;
}) {
  const rows = useMemo(() => {
    const depth: number[] = [];
    const dup = duplicateBoneNames(skeleton);
    return skeleton.map((b, i) => {
      depth[i] = b.parent >= 0 ? (depth[b.parent] ?? 0) + 1 : 0;
      const ref = b.humanoid ?? (dup.has(b.name) ? null : rawBoneRef(b.name));
      return { key: i, bone: b, depth: depth[i]!, ref };
    });
  }, [skeleton]);
  return (
    <div className="bbm-tree" role="list" {...dropHandlers}>
      {rows.map(({ key, bone, depth, ref }) => {
        const cls = `vs-bone-all-row bbm-tree-row${
          ref && ref === current ? ' bbm-current' : ''
        }${ref && ref === hovered ? ' bbm-lit' : ''}`;
        const inner = (
          <>
            <span className="bbm-tree-name">{bone.name || '—'}</span>
            {bone.humanoid && (
              <span className="bbm-tree-human">{label(bone.humanoid)}</span>
            )}
          </>
        );
        const style = { paddingLeft: 6 + Math.min(depth, 12) * 10 };
        const tip = ref
          ? bone.humanoid
            ? `${bone.name} · ${label(bone.humanoid)}`
            : bone.name
          : `${bone.name} — ${sameNameTip}`;
        if (mode === 'drop' || !ref)
          return (
            <div
              key={key}
              role="listitem"
              className={`${cls}${ref ? '' : ' bbm-tree-off'}`}
              style={style}
              title={tip}
              data-bone-ref={ref ?? undefined}
            >
              {inner}
            </div>
          );
        return (
          <button
            key={key}
            type="button"
            role="listitem"
            className={cls}
            style={style}
            title={tip}
            aria-pressed={ref === current}
            onMouseEnter={() => onHover(ref)}
            onMouseLeave={() => onHover(null)}
            onFocus={() => onHover(ref)}
            onBlur={() => onHover(null)}
            onClick={() => onPick(ref)}
          >
            {inner}
          </button>
        );
      })}
    </div>
  );
}

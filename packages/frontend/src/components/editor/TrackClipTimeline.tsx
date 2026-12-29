import { useEffect, useMemo, useRef, useState } from 'react';
import {
  allKfKeys,
  kfKey,
  nextKfSelection,
  parseKfKey,
  pruneKfSelection,
  shiftKfs,
  snapshotKfs,
  type KfSnapshot,
} from './keyframeSelection';
import { meshBatch } from '../../mesh/peer';
import { useTranslation } from 'react-i18next';
import { useSelectionStore } from '../../store/selectionStore';
import {
  commitClipPatch,
  commitEvent,
  commitEventDelete,
  commitKeyframe,
  commitKeyframeDelete,
  commitLaneCreate,
  commitLaneDelete,
  previewKeyframe,
} from '../../mesh/clipWrites';
import {
  commitPause,
  commitPlay,
  commitResume,
  commitSeek,
  commitStop,
  previewSeek,
} from '../../mesh/playbackWrites';
import { displayPlayhead } from '@vspark/shared/clipPlayback';
import { paramBaseValue } from '@vspark/shared/paramPaths';
import { HelpButton } from '../../help/HelpButton';
import { DraftNumber, DraftText } from './actions/draftInputs';
import type {
  TrackClipRecord,
  TrackClipLaneRecord,
  TrackClipKeyframeRecord,
  TrackClipEventRecord,
  TrackClipTargetKind,
  TrackClipMode,
  TrackClipEasing,
} from '../../api/client';
import { useClipPlayback, useClipPlaybacks } from '../../mesh/playbackReads';
import { useTrackClip } from '../../mesh/clipReads';
import { useComposeLayers } from '../../mesh/compose';
import { useSceneNodes } from '../../mesh/nodes';

const MEDIA_ACTIONS = [
  'play',
  'pause',
  'stop',
  'restart',
  'seek',
  'setVolume',
  'mute',
  'unmute',
] as const;

const LANE_HEIGHT = 56; // tall enough to visualise the envelope shape
const LANE_LABEL_WIDTH = 200;
const KF_RADIUS = 5;
const HANDLE_RADIUS = 4;

const SCENE_NODE_PARAMS = [
  { group: 'position', axes: ['x', 'y', 'z'] as const },
  { group: 'rotation', axes: ['x', 'y', 'z'] as const },
  { group: 'scale', axes: ['x', 'y', 'z'] as const },
];
const COMPOSE_LAYER_PARAMS = ['x', 'y', 'rotation'] as const;

export function TrackClipTimeline() {
  const { t } = useTranslation('clips');
  const selectedTrackClipId = useSelectionStore((s) => s.selectedTrackClipId);
  const selectedClip = useTrackClip(selectedTrackClipId) ?? null;

  // Clips are created and selected from the per-node/per-layer Clips sections in
  // the left dock; this panel is purely the lane/keyframe editor for whatever
  // clip is currently selected.
  return (
    <div
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {selectedClip ? (
        <TimelineEditor key={selectedClip.id} clip={selectedClip} />
      ) : (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            color: '#555',
            fontSize: 12,
            padding: 12,
          }}
        >
          <HelpButton
            topic="track-clips"
            anchor="what"
            tip={t('help.timeline')}
          />
          {t('empty.selectClip')}
        </div>
      )}
    </div>
  );
}

/** {laneId, keyframeId} for the currently-edited keyframe. */
interface SelectedKey {
  laneId: string;
  keyframeId: string;
}

function TimelineEditor({ clip }: { clip: TrackClipRecord }) {
  const { t } = useTranslation('clips');
  const selectedNodeId = useSelectionStore((s) => s.selectedNodeId);
  const selectedComposeId = useSelectionStore((s) => s.selectedComposeLayerId);
  const nodes = useSceneNodes();
  const composeLayers = useComposeLayers();
  const playback = useClipPlaybacks();

  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<SelectedKey | null>(null);
  // Several keyframes (multi-select step 8): every selected key, the
  // primary (`selected`, whose handles and properties show) among them.
  const [kfSel, setKfSel] = useState<Set<string>>(() => new Set());
  const anchorRef = useRef<string | null>(null);
  // A group drag: the selected keyframes when it started, and which one the
  // pointer holds.
  const groupRef = useRef<{
    snap: Map<string, KfSnapshot>;
    dragged: string;
  } | null>(null);

  useEffect(() => {
    setKfSel((cur) => {
      const next = pruneKfSelection(clip, cur);
      return next.size === cur.size ? cur : next;
    });
  }, [clip]);

  const selectKey = (
    laneId: string,
    keyframeId: string,
    mods: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }
  ) => {
    const key = kfKey(laneId, keyframeId);
    const next = nextKfSelection(clip, kfSel, anchorRef.current, key, mods);
    if (!mods.shiftKey) anchorRef.current = key;
    setKfSel(next);
    if (next.has(key)) setSelected({ laneId, keyframeId });
    else {
      const last = [...next].pop();
      setSelected(last ? parseKfKey(last) : null);
    }
    groupRef.current =
      next.size > 1 && next.has(key)
        ? { snap: snapshotKfs(clip, next), dragged: key }
        : null;
  };

  const clearKeys = () => {
    setKfSel(new Set());
    setSelected(null);
    groupRef.current = null;
  };

  /** A keyframe drag moved: with a group, every selected keyframe shifts by
   *  the same time; only the held one takes the pointer's value. */
  const groupMove = (
    laneId: string,
    kf: TrackClipKeyframeRecord,
    write: (laneId: string, kf: TrackClipKeyframeRecord) => void,
    settle: boolean
  ): boolean => {
    const g = groupRef.current;
    const key = kfKey(laneId, kf.id);
    if (!g || g.dragged !== key) return false;
    const start = g.snap.get(key)!.kf;
    const { dt, moved } = shiftKfs(g.snap, kf.t - start.t, clip.duration);
    const run = () => {
      for (const m of moved) {
        if (kfKey(m.laneId, m.kf.id) === key)
          write(laneId, { ...kf, t: start.t + dt });
        else if (dt !== 0 || settle) write(m.laneId, m.kf);
      }
    };
    if (settle) meshBatch(run);
    else run();
    if (settle) groupRef.current = null;
    return true;
  };

  const deleteKeys = (keys: Iterable<string>) => {
    meshBatch(() => {
      for (const k of keys) {
        const { laneId, keyframeId } = parseKfKey(k);
        commitKeyframeDelete(clip.id, laneId, keyframeId);
      }
    });
    clearKeys();
  };

  const onTimelineKeyDown = (e: React.KeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && kfSel.size > 0) {
      e.preventDefault();
      e.stopPropagation();
      deleteKeys(kfSel);
    } else if (e.key === 'Escape' && kfSel.size > 0) {
      e.stopPropagation();
      clearKeys();
    } else if (
      (e.ctrlKey || e.metaKey) &&
      e.key.toLowerCase() === 'a' &&
      clip.lanes.some((l) => l.keyframes.length > 0)
    ) {
      e.preventDefault();
      e.stopPropagation();
      const all = allKfKeys(clip);
      setKfSel(new Set(all));
      if (!selected) setSelected(parseKfKey(all[0]!));
    }
  };

  // Drop the selection if the underlying keyframe no longer exists (deleted, lane removed).
  useEffect(() => {
    if (!selected) return;
    const lane = clip.lanes.find((l) => l.id === selected.laneId);
    if (!lane || !lane.keyframes.some((k) => k.id === selected.keyframeId)) {
      setSelected(null);
    }
  }, [clip, selected]);

  const handlePatchClip = (
    patch: Partial<
      Pick<TrackClipRecord, 'name' | 'duration' | 'loop' | 'mode' | 'autoplay'>
    >
  ) => commitClipPatch(clip.id, patch);

  // Transport writes the mesh document, and nothing else. The REST endpoints
  // still exist for outside services, but they now write the same collection —
  // so calling them from here would just author the same document twice.
  //
  // None of these are undoable — see mesh/playbackWrites.
  const handlePlay = () => commitPlay(clip.id, clip.loop);
  const handleStop = () => commitStop(clip.id);
  const handlePause = () => commitPause(clip.id);
  const handleResume = () => commitResume(clip.id);
  /** Scrub released. The in-flight drag rides the preview channel (see
   *  ScrubRuler); this is the commit. */
  const handleSeek = (t: number) => commitSeek(clip.id, t);
  const handleScrubPreview = (t: number) => previewSeek(clip.id, t);

  const handleAddLane = async (
    kind: TrackClipTargetKind,
    targetId: string,
    paramPath: string,
    defaultValue: number
  ) => {
    await commitLaneCreate(clip.id, {
      targetKind: kind,
      targetId,
      paramPath,
      defaultValue,
    });
    setAdding(false);
  };

  const handleDeleteLane = (laneId: string) => {
    void commitLaneDelete(clip.id, laneId);
  };

  // Media-capable targets: video/audio scene nodes + video/audio compose layers.
  const mediaTargets = useMemo(() => {
    const out: { kind: TrackClipTargetKind; id: string; name: string }[] = [];
    for (const n of nodes)
      if (n.kind === 'video' || n.kind === 'audio')
        out.push({
          kind: 'scene_node',
          id: n.id,
          name: `${n.name} (${n.kind})`,
        });
    for (const l of composeLayers)
      if (l.kind === 'video' || l.kind === 'audio')
        out.push({
          kind: 'compose_layer',
          id: l.id,
          name: `${l.name} (${l.kind} layer)`,
        });
    return out;
  }, [nodes, composeLayers]);

  const activePlayback = playback[clip.id];
  const selectedLane = selected
    ? (clip.lanes.find((l) => l.id === selected.laneId) ?? null)
    : null;
  const selectedKeyframe =
    selectedLane?.keyframes.find((k) => k.id === selected!.keyframeId) ?? null;

  return (
    <div
      className="vs-clip-timeline"
      tabIndex={-1}
      onKeyDown={onTimelineKeyDown}
      style={{
        display: 'flex',
        flexDirection: 'column',
        flex: 1,
        minHeight: 0,
        outline: 'none',
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: 8,
          borderBottom: '1px solid #2a2a2a',
          flexShrink: 0,
        }}
      >
        {/* Name and duration commit on Enter / blur (one write, one undo
            step); Escape or an invalid duration reverts. */}
        <DraftText
          className="vs-clip-name"
          value={clip.name}
          onCommit={(name) => handlePatchClip({ name })}
          style={inputStyle}
        />
        <label style={{ color: '#888', fontSize: 11 }}>
          {t('header.duration')}
        </label>
        <DraftNumber
          className="vs-clip-duration"
          step={0.1}
          min={0.1}
          value={clip.duration}
          onCommit={(duration) => handlePatchClip({ duration })}
          style={{ ...inputStyle, width: 60 }}
        />
        <label style={{ color: '#888', fontSize: 11 }}>
          <input
            className="vs-clip-loop"
            type="checkbox"
            checked={clip.loop}
            onChange={(e) => handlePatchClip({ loop: e.target.checked })}
          />{' '}
          {t('header.loop')}
        </label>
        <label
          style={{ color: '#888', fontSize: 11 }}
          title={
            clip.loop
              ? t('header.autoplayTitle_enabled')
              : t('header.autoplayTitle_disabled')
          }
        >
          <input
            className="vs-clip-autoplay"
            type="checkbox"
            disabled={!clip.loop}
            checked={clip.autoplay}
            onChange={(e) => handlePatchClip({ autoplay: e.target.checked })}
          />{' '}
          {t('header.autoplay')}
        </label>
        <label style={{ color: '#888', fontSize: 11 }}>
          {t('header.blend')}
        </label>
        <select
          className="vs-clip-blend"
          value={clip.mode}
          onChange={(e) =>
            handlePatchClip({ mode: e.target.value as TrackClipMode })
          }
          style={inputStyle}
        >
          <option value="override">{t('header.blendOverride')}</option>
          <option value="relative">{t('header.blendRelative')}</option>
        </select>
        <div style={{ flex: 1 }} />
        {activePlayback?.state === 'playing' ? (
          <>
            <button
              className="vs-clip-pause"
              onClick={handlePause}
              style={btnNeutral}
            >
              {t('transport.pause')}
            </button>
            <button
              className="vs-clip-stop"
              onClick={handleStop}
              style={btnStop}
            >
              {t('transport.stop')}
            </button>
          </>
        ) : activePlayback?.state === 'paused' ? (
          <>
            <button
              className="vs-clip-play"
              onClick={handleResume}
              style={btnPlay}
            >
              {t('transport.resume')}
            </button>
            <button
              className="vs-clip-stop"
              onClick={handleStop}
              style={btnStop}
            >
              {t('transport.stop')}
            </button>
          </>
        ) : (
          <button className="vs-clip-play" onClick={handlePlay} style={btnPlay}>
            {t('transport.play')}
          </button>
        )}
      </div>

      {/* Scrub ruler — drag to seek; also shows the current playhead time */}
      <ScrubRuler
        clip={clip}
        playback={activePlayback ?? null}
        onSeek={handleSeek}
        onScrub={handleScrubPreview}
      />

      {/* Selected-keyframe properties bar */}
      {kfSel.size > 1 ? (
        <div
          style={{
            padding: '4px 8px',
            color: '#9cc4ee',
            fontSize: 11,
            borderBottom: '1px solid #2a2a2a',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <span role="status" style={{ flex: 1 }}>
            {t('keyframe.multiSelected', { count: kfSel.size })}
          </span>
          <button
            className="vs-keyframes-delete"
            onClick={() => deleteKeys(kfSel)}
            style={btnDanger}
          >
            {t('keyframe.deleteN', { count: kfSel.size })}
          </button>
        </div>
      ) : selectedLane && selectedKeyframe ? (
        <KeyframeProperties
          lane={selectedLane}
          kf={selectedKeyframe}
          onChange={(updated) =>
            commitKeyframe(clip.id, selectedLane.id, updated)
          }
          onDelete={() => {
            commitKeyframeDelete(clip.id, selectedLane.id, selectedKeyframe.id);
            clearKeys();
          }}
        />
      ) : (
        <div
          style={{
            padding: '4px 8px',
            color: '#555',
            fontSize: 11,
            borderBottom: '1px solid #2a2a2a',
          }}
        >
          {t('keyframe.noSelection')}
        </div>
      )}

      {/* Lanes */}
      <div style={{ flex: 1, overflow: 'auto', position: 'relative' }}>
        {clip.lanes.length === 0 && !adding && (
          <div style={{ color: '#555', fontSize: 11, padding: 12 }}>
            {t('empty.noLanes')}
          </div>
        )}
        {clip.lanes.map((lane) => (
          <LaneRow
            key={lane.id}
            clip={clip}
            lane={lane}
            selected={selected && selected.laneId === lane.id ? selected : null}
            selectedKeys={kfSel}
            onSelectKey={(keyframeId, mods) =>
              selectKey(lane.id, keyframeId, mods)
            }
            onSelectOnly={(keyframeId) => {
              const key = kfKey(lane.id, keyframeId);
              anchorRef.current = key;
              setKfSel(new Set([key]));
              setSelected({ laneId: lane.id, keyframeId });
              groupRef.current = null;
            }}
            onClearSelection={clearKeys}
            onDeleteLane={() => handleDeleteLane(lane.id)}
            onPreviewKeyframe={(kf) => {
              if (
                !groupMove(
                  lane.id,
                  kf,
                  (l, k) => previewKeyframe(clip.id, l, k),
                  false
                )
              )
                previewKeyframe(clip.id, lane.id, kf);
            }}
            onCommitKeyframe={(kf) => {
              if (
                !groupMove(
                  lane.id,
                  kf,
                  (l, k) => commitKeyframe(clip.id, l, k),
                  true
                )
              )
                commitKeyframe(clip.id, lane.id, kf);
            }}
            onDeleteKeyframe={(kfId) =>
              commitKeyframeDelete(clip.id, lane.id, kfId)
            }
          />
        ))}
      </div>

      {/* Event lane: timed media-command markers */}
      <EventLane
        clip={clip}
        targets={mediaTargets}
        playheadT={displayPlayhead(activePlayback, clip.duration) ?? 0}
        onCommitEvent={(ev) => commitEvent(clip.id, ev)}
        onDeleteEvent={(id) => commitEventDelete(clip.id, id)}
      />

      {/* Footer: add lane */}
      <div
        style={{ borderTop: '1px solid #2a2a2a', padding: 8, flexShrink: 0 }}
      >
        {adding ? (
          <AddLanePicker
            nodes={nodes}
            composeLayers={composeLayers}
            selectedNodeId={selectedNodeId}
            selectedComposeLayerId={selectedComposeId}
            onCancel={() => setAdding(false)}
            onConfirm={handleAddLane}
          />
        ) : (
          <button
            className="vs-clip-add-lane"
            onClick={() => setAdding(true)}
            style={btnPrimary}
          >
            {t('lane.addLane')}
          </button>
        )}
      </div>
    </div>
  );
}

function KeyframeProperties({
  lane,
  kf,
  onChange,
  onDelete,
}: {
  lane: TrackClipLaneRecord;
  kf: TrackClipKeyframeRecord;
  onChange: (kf: TrackClipKeyframeRecord) => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation('clips');
  const setEasing = (easing: TrackClipEasing) => {
    if (easing === 'bezier') {
      onChange({ ...kf, easing, ...defaultBezierHandles(kf) });
      return;
    }
    onChange({
      ...kf,
      easing,
      inHandleTFraction: null,
      inHandleVFraction: null,
      outHandleTFraction: null,
      outHandleVFraction: null,
    });
  };

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '4px 8px',
        borderBottom: '1px solid #2a2a2a',
        background: '#181818',
        fontSize: 11,
        color: '#bbb',
      }}
    >
      <span style={{ color: '#888' }}>{lane.paramPath}</span>
      <span style={{ color: '#555' }}>•</span>
      <label>t</label>
      <input
        type="number"
        step={0.05}
        value={Number(kf.t.toFixed(3))}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v)) onChange({ ...kf, t: Math.max(0, v) });
        }}
        style={{ ...inputStyle, width: 70 }}
      />
      <label>v</label>
      <input
        type="number"
        step={0.1}
        value={kf.value}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v)) onChange({ ...kf, value: v });
        }}
        style={{ ...inputStyle, width: 80 }}
      />
      <label>{t('keyframe.easingLabel')}</label>
      <select
        value={kf.easing}
        onChange={(e) => setEasing(e.target.value as TrackClipEasing)}
        style={inputStyle}
      >
        <option value="linear">{t('keyframe.easingLinear')}</option>
        <option value="step">{t('keyframe.easingStep')}</option>
        <option value="bezier">{t('keyframe.easingBezier')}</option>
      </select>
      {kf.easing === 'bezier' && (
        <span style={{ color: '#666' }}>
          in (Δt%={fmtPct(kf.inHandleTFraction)}, Δv%=
          {fmtPct(kf.inHandleVFraction)}) &nbsp;·&nbsp; out (Δt%=
          {fmtPct(kf.outHandleTFraction)}, Δv%={fmtPct(kf.outHandleVFraction)})
        </span>
      )}
      <div style={{ flex: 1 }} />
      <button onClick={onDelete} style={btnDanger}>
        {t('keyframe.deleteKeyframe')}
      </button>
    </div>
  );
}

function fmtPct(v: number | null): string {
  return v == null ? '—' : `${(v * 100).toFixed(0)}%`;
}

/** Fraction of the adjoining segment length used as the default bezier handle Δt. */
export const DEFAULT_HANDLE_T_FRACTION = 0.5;

/** Seed default bezier handle fractions for a keyframe. Δt fraction defaults
 *  to 0.5, Δv fraction to 0 (flat tangents). Both sides are always seeded,
 *  even when a neighbour is currently missing — the value is dormant until a
 *  neighbour appears, at which point the curve picks it up automatically.
 *  Existing handle values are preserved. */
export function defaultBezierHandles(
  kf: TrackClipKeyframeRecord,
  fraction: number = DEFAULT_HANDLE_T_FRACTION
): Pick<
  TrackClipKeyframeRecord,
  | 'inHandleTFraction'
  | 'inHandleVFraction'
  | 'outHandleTFraction'
  | 'outHandleVFraction'
> {
  return {
    outHandleTFraction: kf.outHandleTFraction ?? fraction,
    outHandleVFraction: kf.outHandleVFraction ?? 0,
    inHandleTFraction: kf.inHandleTFraction ?? fraction,
    inHandleVFraction: kf.inHandleVFraction ?? 0,
  };
}

/** Resolved (absolute) handle endpoints for a keyframe, given its time-adjacent
 *  siblings. Used by the timeline UI to draw + hit-test handles. Returns null
 *  for a handle whose neighbour is missing or whose fraction isn't set. */
function resolveHandleEndpoints(
  prev: TrackClipKeyframeRecord | null,
  kf: TrackClipKeyframeRecord,
  next: TrackClipKeyframeRecord | null
): {
  out: { t: number; value: number } | null;
  in: { t: number; value: number } | null;
} {
  let out: { t: number; value: number } | null = null;
  if (next && kf.outHandleTFraction != null && kf.outHandleVFraction != null) {
    out = {
      t: kf.t + (next.t - kf.t) * kf.outHandleTFraction,
      value: kf.value + (next.value - kf.value) * kf.outHandleVFraction,
    };
  }
  let inEp: { t: number; value: number } | null = null;
  if (prev && kf.inHandleTFraction != null && kf.inHandleVFraction != null) {
    inEp = {
      t: kf.t - (kf.t - prev.t) * kf.inHandleTFraction,
      value: kf.value - (kf.value - prev.value) * kf.inHandleVFraction,
    };
  }
  return { out, in: inEp };
}

function siblings(
  lane: TrackClipLaneRecord,
  kf: TrackClipKeyframeRecord
): {
  prev: TrackClipKeyframeRecord | null;
  next: TrackClipKeyframeRecord | null;
} {
  const idx = lane.keyframes.findIndex((k) => k.id === kf.id);
  if (idx < 0) {
    const sortedByT = [...lane.keyframes].sort((a, b) => a.t - b.t);
    return {
      prev: [...sortedByT].reverse().find((k) => k.t < kf.t) ?? null,
      next: sortedByT.find((k) => k.t > kf.t) ?? null,
    };
  }
  return {
    prev: idx > 0 ? lane.keyframes[idx - 1] : null,
    next: idx < lane.keyframes.length - 1 ? lane.keyframes[idx + 1] : null,
  };
}

export function AddLanePicker({
  nodes,
  composeLayers,
  selectedNodeId,
  selectedComposeLayerId,
  onCancel,
  onConfirm,
}: {
  nodes: { id: string; name: string }[];
  composeLayers: { id: string; name: string }[];
  selectedNodeId: string | null;
  selectedComposeLayerId: string | null;
  onCancel: () => void;
  onConfirm: (
    kind: TrackClipTargetKind,
    targetId: string,
    paramPath: string,
    defaultValue: number
  ) => void;
}) {
  const { t } = useTranslation('clips');
  const initialKind: TrackClipTargetKind = selectedComposeLayerId
    ? 'compose_layer'
    : 'scene_node';
  const [kind, setKind] = useState<TrackClipTargetKind>(initialKind);
  const [targetId, setTargetId] = useState<string>(
    initialKind === 'compose_layer'
      ? (selectedComposeLayerId ?? '')
      : (selectedNodeId ?? '')
  );
  const [paramPath, setParamPath] = useState<string>(
    initialKind === 'compose_layer' ? 'x' : 'position.x'
  );

  const targets = kind === 'scene_node' ? nodes : composeLayers;
  const paramOptions =
    kind === 'scene_node'
      ? SCENE_NODE_PARAMS.flatMap((g) => g.axes.map((a) => `${g.group}.${a}`))
      : (COMPOSE_LAYER_PARAMS as readonly string[]);

  return (
    <div
      style={{
        display: 'flex',
        gap: 6,
        alignItems: 'center',
        flexWrap: 'wrap',
      }}
    >
      <select
        value={kind}
        onChange={(e) => {
          const k = e.target.value as TrackClipTargetKind;
          setKind(k);
          setTargetId(
            k === 'scene_node'
              ? (selectedNodeId ?? '')
              : (selectedComposeLayerId ?? '')
          );
          setParamPath(k === 'scene_node' ? 'position.x' : 'x');
        }}
        style={inputStyle}
      >
        <option value="scene_node">{t('lane.targetSceneNode')}</option>
        <option value="compose_layer">{t('lane.targetComposeLayer')}</option>
      </select>
      <select
        value={targetId}
        onChange={(e) => setTargetId(e.target.value)}
        style={inputStyle}
      >
        <option value="">{t('lane.selectTargetPlaceholder')}</option>
        {targets.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
      <select
        value={paramPath}
        onChange={(e) => setParamPath(e.target.value)}
        style={inputStyle}
      >
        {paramOptions.map((p) => (
          <option key={p} value={p}>
            {p}
          </option>
        ))}
      </select>
      <button
        disabled={!targetId}
        onClick={() =>
          onConfirm(
            kind,
            targetId,
            paramPath,
            // Start from the target's current value, as a recorded lane does.
            paramBaseValue(
              kind,
              paramPath,
              targets.find((x) => x.id === targetId)
            )
          )
        }
        style={btnPrimary}
      >
        {t('lane.add')}
      </button>
      <button onClick={onCancel} style={btnDanger}>
        {t('lane.cancel')}
      </button>
    </div>
  );
}

/** Compute the current playhead time (seconds) for a playback entry, handling
 *  both live playback (advances with wall clock) and paused (frozen). */
/** Top ruler row: tick marks plus a draggable playhead.
 *
 *  The drag is a gesture like any other: every move is a PREVIEW on the mesh's
 *  lossy channel, so other peers follow the scrub without it becoming model
 *  state, and only the release commits. It previously fired a REST seek per
 *  pointer move — one request per frame of the drag, each racing the last. */
function ScrubRuler({
  clip,
  playback,
  onSeek,
  onScrub,
}: {
  clip: TrackClipRecord;
  playback: import('../../store/editorTypes').ClipPlayback | null;
  onSeek: (t: number) => void;
  onScrub: (t: number) => void;
}) {
  const { t: tl } = useTranslation('clips');
  const ref = useRef<HTMLDivElement>(null);
  const [, forceTick] = useState(0);
  // Re-render the playhead each frame while playing (so the indicator advances live).
  useEffect(() => {
    if (playback?.state !== 'playing') return;
    let raf = 0;
    const tick = () => {
      forceTick((n) => (n + 1) % 1_000_000);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playback?.state]);

  const t = displayPlayhead(playback ?? undefined, clip.duration) ?? 0;
  const pct = (t / Math.max(0.0001, clip.duration)) * 100;

  const xToT = (clientX: number) => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const x = clientX - rect.left;
    return Math.max(
      0,
      Math.min(clip.duration, (x / rect.width) * clip.duration)
    );
  };

  const dragging = useRef(false);
  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    dragging.current = true;
    onScrub(xToT(e.clientX));
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.buttons & 1) === 0) return;
    onScrub(xToT(e.clientX));
  };
  const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    dragging.current = false;
    onSeek(xToT(e.clientX));
  };

  // Tick marks every 0.5s (or scale up if the clip is very long).
  const tickStep = clip.duration > 30 ? 5 : clip.duration > 10 ? 1 : 0.5;
  const ticks: number[] = [];
  for (let tt = 0; tt <= clip.duration + 1e-9; tt += tickStep) ticks.push(tt);

  return (
    <div
      style={{
        display: 'flex',
        borderBottom: '1px solid #2a2a2a',
        height: 22,
        background: '#181818',
      }}
    >
      <div
        style={{
          width: LANE_LABEL_WIDTH,
          flexShrink: 0,
          fontSize: 11,
          color: '#888',
          padding: '0 8px',
          display: 'flex',
          alignItems: 'center',
          borderRight: '1px solid #2a2a2a',
        }}
      >
        {tl('scrub.playhead', { t: t.toFixed(2) })}
      </div>
      <div
        ref={ref}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        style={{
          flex: 1,
          position: 'relative',
          cursor: 'ew-resize',
          userSelect: 'none',
        }}
        title={tl('scrub.dragTitle')}
      >
        {ticks.map((tt) => (
          <div
            key={tt}
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: `${(tt / Math.max(0.0001, clip.duration)) * 100}%`,
              borderLeft: '1px solid #2a2a2a',
              paddingLeft: 3,
              fontSize: 9,
              color: '#555',
              lineHeight: '22px',
              pointerEvents: 'none',
            }}
          >
            {tt.toFixed(tickStep < 1 ? 1 : 0)}s
          </div>
        ))}
        {/* Playhead handle */}
        <div
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: `${pct}%`,
            width: 2,
            marginLeft: -1,
            background: '#ff5050',
            pointerEvents: 'none',
          }}
        />
        <div
          style={{
            position: 'absolute',
            top: 2,
            left: `calc(${pct}% - 5px)`,
            width: 10,
            height: 10,
            background: '#ff5050',
            clipPath: 'polygon(0 0, 100% 0, 50% 100%)',
            pointerEvents: 'none',
          }}
        />
      </div>
    </div>
  );
}

/** Compute the visible value range for a lane so we can map values to lane-relative Y.
 *  Pads slightly so points don't sit exactly on the edge. Always includes lane.defaultValue
 *  so an empty lane still renders at a sensible vertical position. */
function laneValueRange(lane: TrackClipLaneRecord): {
  min: number;
  max: number;
} {
  let min = lane.defaultValue;
  let max = lane.defaultValue;
  for (const k of lane.keyframes) {
    if (k.value < min) min = k.value;
    if (k.value > max) max = k.value;
    // Include resolved handle endpoints so they don't escape the visible area.
    const { prev, next } = siblings(lane, k);
    const { in: inEp, out: outEp } = resolveHandleEndpoints(prev, k, next);
    if (outEp) {
      if (outEp.value < min) min = outEp.value;
      if (outEp.value > max) max = outEp.value;
    }
    if (inEp) {
      if (inEp.value < min) min = inEp.value;
      if (inEp.value > max) max = inEp.value;
    }
  }
  if (max === min) {
    max += 1;
    min -= 1;
  }
  const pad = (max - min) * 0.1;
  return { min: min - pad, max: max + pad };
}

function LaneRow({
  clip,
  lane,
  selected,
  selectedKeys,
  onSelectKey,
  onSelectOnly,
  onClearSelection,
  onDeleteLane,
  onPreviewKeyframe,
  onCommitKeyframe,
  onDeleteKeyframe,
}: {
  clip: TrackClipRecord;
  lane: TrackClipLaneRecord;
  selected: SelectedKey | null;
  /** Every selected keyframe of the clip (kfKey). */
  selectedKeys: ReadonlySet<string>;
  onSelectKey: (
    keyframeId: string,
    mods: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }
  ) => void;
  /** Make this keyframe the only selected one. */
  onSelectOnly: (keyframeId: string) => void;
  onClearSelection: () => void;
  onDeleteLane: () => void;
  /** In-flight drag value — preview channel, no undo entry. */
  onPreviewKeyframe: (kf: TrackClipKeyframeRecord) => void;
  /** Settled keyframe (moved, added, edited) — one committed write. */
  onCommitKeyframe: (kf: TrackClipKeyframeRecord) => void;
  onDeleteKeyframe: (keyframeId: string) => void;
}) {
  const { t } = useTranslation('clips');
  const trackRef = useRef<HTMLDivElement>(null);
  const playback = useClipPlayback(clip.id);
  const [, forceTick] = useState(0);
  // Local size so SVG can render in pixel coordinates instead of percentages
  // (we need pixel-accurate handle math).
  const [size, setSize] = useState<{ w: number; h: number }>({
    w: 0,
    h: LANE_HEIGHT,
  });

  // Keep the playhead repainting while the clip is playing. (Not while paused —
  // the playhead doesn't move; a single render off the store update is enough.)
  useEffect(() => {
    if (playback?.state !== 'playing') return;
    let raf = 0;
    const tick = () => {
      forceTick((n) => (n + 1) % 1_000_000);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playback?.state]);

  // Track lane width with ResizeObserver so the SVG scales with the bottom dock.
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setSize({ w: el.clientWidth, h: el.clientHeight });
    });
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const range = useMemo(() => laneValueRange(lane), [lane]);

  const tToX = (t: number) => (t / Math.max(0.0001, clip.duration)) * size.w;
  const xToT = (x: number) => (x / Math.max(1, size.w)) * clip.duration;
  const vToY = (v: number) => {
    const span = range.max - range.min;
    if (span <= 0) return size.h / 2;
    return size.h - ((v - range.min) / span) * size.h;
  };
  const yToV = (y: number) => {
    const span = range.max - range.min;
    if (span <= 0) return range.min;
    return range.min + ((size.h - y) / size.h) * span;
  };

  const playheadT = displayPlayhead(playback ?? undefined, clip.duration);

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Only respond to plain clicks on empty area — keyframe / handle nodes call stopPropagation.
    if (e.button !== 0) return;
    if (!trackRef.current) return;
    const rect = trackRef.current.getBoundingClientRect();
    const t = xToT(e.clientX - rect.left);
    const v = yToV(e.clientY - rect.top);
    const draft: TrackClipKeyframeRecord = {
      id: cryptoId(),
      t: Math.max(0, Math.min(clip.duration, t)),
      value: v,
      easing: 'bezier',
      inHandleTFraction: null,
      inHandleVFraction: null,
      outHandleTFraction: null,
      outHandleVFraction: null,
    };
    // Seed bezier handles from the segments around this insertion point so the
    // user sees a smooth curve immediately.
    const next: TrackClipKeyframeRecord = {
      ...draft,
      ...defaultBezierHandles(draft),
    };
    onCommitKeyframe(next);
    onSelectKey(next.id, {});
  };

  // Segment curves: each pair of consecutive keyframes produces an SVG path
  // (linear segment / step segment / cubic bezier with handles).
  const segments = useMemo(() => {
    const out: string[] = [];
    for (let i = 0; i < lane.keyframes.length - 1; i++) {
      const a = lane.keyframes[i];
      const b = lane.keyframes[i + 1];
      out.push(segmentPath(a, b, tToX, vToY));
    }
    return out;
    // tToX / vToY are unstable functions; size is the actual dep that drives layout.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lane.keyframes, size.w, size.h, range.min, range.max, clip.duration]);

  return (
    <div
      style={{
        display: 'flex',
        borderBottom: '1px solid #1f1f1f',
        height: LANE_HEIGHT,
      }}
    >
      <div
        style={{
          width: LANE_LABEL_WIDTH,
          flexShrink: 0,
          padding: '0 6px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderRight: '1px solid #2a2a2a',
          background: '#181818',
        }}
      >
        <span
          style={{
            color: '#bbb',
            fontSize: 11,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {lane.paramPath}
          <span style={{ color: '#555', marginLeft: 6 }}>
            [{range.min.toFixed(2)}, {range.max.toFixed(2)}]
          </span>
        </span>
        <button
          className="vs-lane-delete"
          onClick={onDeleteLane}
          style={btnDanger}
          title={t('lane.removeLaneTitle')}
        >
          ×
        </button>
      </div>
      <div
        ref={trackRef}
        onPointerDown={handleTrackPointerDown}
        style={{
          flex: 1,
          position: 'relative',
          cursor: 'crosshair',
          background:
            'repeating-linear-gradient(to right, #161616 0 1px, transparent 1px 50px)',
        }}
      >
        {/* Curve overlay — non-interactive */}
        {size.w > 0 && (
          <svg
            width={size.w}
            height={size.h}
            style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
          >
            {/* Default-value horizontal guide */}
            <line
              x1={0}
              x2={size.w}
              y1={vToY(lane.defaultValue)}
              y2={vToY(lane.defaultValue)}
              stroke="#2c2c2c"
              strokeDasharray="3 3"
            />
            {segments.map((d, i) => (
              <path
                key={i}
                d={d}
                fill="none"
                stroke="#6a8aa8"
                strokeWidth={1.5}
              />
            ))}
            {/* Handle visualisation for the selected keyframe (only) */}
            {selected &&
              lane.keyframes.map((kf) => {
                if (kf.id !== selected.keyframeId || kf.easing !== 'bezier')
                  return null;
                const { prev, next } = siblings(lane, kf);
                const { in: inEp, out: outEp } = resolveHandleEndpoints(
                  prev,
                  kf,
                  next
                );
                const kx = tToX(kf.t);
                const ky = vToY(kf.value);
                return (
                  <g key={`hg-${kf.id}`}>
                    {inEp && (
                      <line
                        x1={kx}
                        y1={ky}
                        x2={tToX(inEp.t)}
                        y2={vToY(inEp.value)}
                        stroke="#557799"
                        strokeDasharray="2 2"
                      />
                    )}
                    {outEp && (
                      <line
                        x1={kx}
                        y1={ky}
                        x2={tToX(outEp.t)}
                        y2={vToY(outEp.value)}
                        stroke="#557799"
                        strokeDasharray="2 2"
                      />
                    )}
                  </g>
                );
              })}
          </svg>
        )}

        {/* Keyframe dots + (when selected & bezier) handle dots — interactive layer */}
        {lane.keyframes.map((kf) => {
          const isSelected = selected?.keyframeId === kf.id;
          const inSelection = selectedKeys.has(kfKey(lane.id, kf.id));
          const { prev, next } = siblings(lane, kf);
          return (
            <KeyframeDot
              key={kf.id}
              kf={kf}
              prev={prev}
              next={next}
              selected={isSelected}
              highlighted={isSelected || inSelection}
              duration={clip.duration}
              trackRef={trackRef}
              size={size}
              range={range}
              onSelect={(mods) => onSelectKey(kf.id, mods)}
              onClickOnly={() => onSelectOnly(kf.id)}
              onChange={(updated) => onPreviewKeyframe(updated)}
              onCommit={(updated) => onCommitKeyframe(updated)}
              onDelete={() => {
                onDeleteKeyframe(kf.id);
                if (isSelected) onClearSelection();
              }}
            />
          );
        })}

        {playheadT != null && size.w > 0 && (
          <div
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: tToX(playheadT),
              width: 1,
              background: '#ff5050',
              pointerEvents: 'none',
            }}
          />
        )}
        <div
          style={{
            position: 'absolute',
            right: 0,
            top: 0,
            bottom: 0,
            width: 1,
            background: '#2a2a2a',
          }}
        />
      </div>
    </div>
  );
}

function segmentPath(
  a: TrackClipKeyframeRecord,
  b: TrackClipKeyframeRecord,
  tToX: (t: number) => number,
  vToY: (v: number) => number
): string {
  const ax = tToX(a.t),
    ay = vToY(a.value);
  const bx = tToX(b.t),
    by = vToY(b.value);
  if (a.easing === 'step') {
    // Hold a's value until b's time, then jump.
    return `M ${ax} ${ay} L ${bx} ${ay} L ${bx} ${by}`;
  }
  if (
    a.easing === 'bezier' &&
    a.outHandleTFraction != null &&
    a.outHandleVFraction != null &&
    b.inHandleTFraction != null &&
    b.inHandleVFraction != null
  ) {
    // Handles are fractions of THIS segment's (Δt, Δv); resolve in pixel space.
    const dt = b.t - a.t;
    const dv = b.value - a.value;
    const c1x = tToX(a.t + dt * a.outHandleTFraction);
    const c1y = vToY(a.value + dv * a.outHandleVFraction);
    const c2x = tToX(b.t - dt * b.inHandleTFraction);
    const c2y = vToY(b.value - dv * b.inHandleVFraction);
    return `M ${ax} ${ay} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${bx} ${by}`;
  }
  return `M ${ax} ${ay} L ${bx} ${by}`;
}

function KeyframeDot({
  kf,
  prev,
  next,
  selected,
  highlighted,
  duration,
  trackRef,
  size,
  range,
  onSelect,
  onClickOnly,
  onChange,
  onCommit,
  onDelete,
}: {
  kf: TrackClipKeyframeRecord;
  prev: TrackClipKeyframeRecord | null;
  next: TrackClipKeyframeRecord | null;
  selected: boolean;
  /** Part of the selection (the primary shows its handles too). */
  highlighted: boolean;
  duration: number;
  trackRef: React.RefObject<HTMLDivElement | null>;
  size: { w: number; h: number };
  range: { min: number; max: number };
  onSelect: (mods: {
    ctrlKey?: boolean;
    metaKey?: boolean;
    shiftKey?: boolean;
  }) => void;
  /** A plain click released without dragging. */
  onClickOnly: () => void;
  /** Called on every pointer move of a drag — the live value, not model state. */
  onChange: (kf: TrackClipKeyframeRecord) => void;
  /** Called once when the drag ends, with the value that settled. */
  onCommit: (kf: TrackClipKeyframeRecord) => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation('clips');
  const dragKindRef = useRef<'kf' | 'in' | 'out' | null>(null);
  const kindAtDown = useRef<'kf' | 'in' | 'out' | null>(null);
  const plainDown = useRef(false);
  // The last previewed value, so pointerup can commit what the user sees. `kf`
  // itself is not enough: it comes from the store, which during a drag holds
  // the composed preview overlay and lags the pointer by a frame.
  const draggedRef = useRef<TrackClipKeyframeRecord | null>(null);

  const xToT = (x: number) => (x / Math.max(1, size.w)) * duration;
  const yToV = (y: number) => {
    const span = range.max - range.min;
    if (span <= 0) return range.min;
    return range.min + ((size.h - y) / size.h) * span;
  };
  const tToX = (t: number) => (t / Math.max(0.0001, duration)) * size.w;
  const vToY = (v: number) => {
    const span = range.max - range.min;
    if (span <= 0) return size.h / 2;
    return size.h - ((v - range.min) / span) * size.h;
  };

  const handleDotDown =
    (kind: 'kf' | 'in' | 'out') => (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      if (e.button === 2 && kind === 'kf') {
        onDelete();
        return;
      }
      onSelect(kind === 'kf' ? e : {});
      kindAtDown.current = kind;
      plainDown.current = !(e.ctrlKey || e.metaKey || e.shiftKey);
      dragKindRef.current = kind;
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    };
  const preview = (next: TrackClipKeyframeRecord) => {
    draggedRef.current = next;
    onChange(next);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragKindRef.current || !trackRef.current) return;
    const rect = trackRef.current.getBoundingClientRect();
    const tAbs = xToT(e.clientX - rect.left);
    const vAbs = yToV(e.clientY - rect.top);
    if (dragKindRef.current === 'kf') {
      preview({
        ...kf,
        t: Math.max(0, Math.min(duration, tAbs)),
        value: vAbs,
      });
      return;
    }
    // Handle drags update fractions relative to the adjoining segment. Δt is
    // clamped to [0, 1] so the handle can't pass the neighbour keyframe; Δv is
    // free (unbounded above and below).
    if (dragKindRef.current === 'out' && next) {
      const dt = next.t - kf.t;
      const dv = next.value - kf.value;
      const fracT = dt > 0 ? Math.max(0, Math.min(1, (tAbs - kf.t) / dt)) : 0;
      const fracV = dv !== 0 ? (vAbs - kf.value) / dv : 0;
      preview({ ...kf, outHandleTFraction: fracT, outHandleVFraction: fracV });
      return;
    }
    if (dragKindRef.current === 'in' && prev) {
      const dt = kf.t - prev.t;
      const dv = kf.value - prev.value;
      const fracT = dt > 0 ? Math.max(0, Math.min(1, (kf.t - tAbs) / dt)) : 0;
      const fracV = dv !== 0 ? (kf.value - vAbs) / dv : 0;
      preview({ ...kf, inHandleTFraction: fracT, inHandleVFraction: fracV });
      return;
    }
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    dragKindRef.current = null;
    (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    // One committed write per drag, so undo steps back over the whole gesture
    // rather than each pixel of it.
    if (draggedRef.current) onCommit(draggedRef.current);
    else if (kindAtDown.current === 'kf' && plainDown.current) onClickOnly();
    draggedRef.current = null;
  };
  const onContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    onDelete();
  };

  const kx = tToX(kf.t);
  const ky = vToY(kf.value);
  const color =
    kf.easing === 'step' ? '#aaa' : kf.easing === 'bezier' ? '#8af' : '#fb7';

  // Only show a handle dot when (a) its fraction is set AND (b) the corresponding
  // neighbour exists. Without a neighbour there's no segment for the fraction
  // to be a fraction of, so the curve on that side is flat and the handle is
  // meaningless.
  const showOut =
    selected &&
    kf.easing === 'bezier' &&
    kf.outHandleTFraction != null &&
    kf.outHandleVFraction != null &&
    next != null;
  const showIn =
    selected &&
    kf.easing === 'bezier' &&
    kf.inHandleTFraction != null &&
    kf.inHandleVFraction != null &&
    prev != null;

  const outEpAbs = showOut
    ? {
        t: kf.t + (next!.t - kf.t) * kf.outHandleTFraction!,
        value: kf.value + (next!.value - kf.value) * kf.outHandleVFraction!,
      }
    : null;
  const inEpAbs = showIn
    ? {
        t: kf.t - (kf.t - prev!.t) * kf.inHandleTFraction!,
        value: kf.value - (kf.value - prev!.value) * kf.inHandleVFraction!,
      }
    : null;

  return (
    <>
      <div
        className="vs-keyframe-dot"
        aria-selected={highlighted}
        onPointerDown={handleDotDown('kf')}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onContextMenu={onContextMenu}
        title={t('keyframe.dotTitle', {
          t: kf.t.toFixed(2),
          v: kf.value.toFixed(3),
          easing: kf.easing,
        })}
        style={{
          position: 'absolute',
          left: kx - KF_RADIUS,
          top: ky - KF_RADIUS,
          width: KF_RADIUS * 2,
          height: KF_RADIUS * 2,
          borderRadius: 2,
          background: color,
          border: highlighted ? '1px solid #fff' : '1px solid #000',
          boxShadow: highlighted ? '0 0 0 1px #fff8' : undefined,
          cursor: 'move',
        }}
      />
      {outEpAbs && (
        <div
          onPointerDown={handleDotDown('out')}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          title={t('keyframe.outHandle')}
          style={{
            position: 'absolute',
            left: tToX(outEpAbs.t) - HANDLE_RADIUS,
            top: vToY(outEpAbs.value) - HANDLE_RADIUS,
            width: HANDLE_RADIUS * 2,
            height: HANDLE_RADIUS * 2,
            borderRadius: '50%',
            background: '#8af',
            border: '1px solid #fff',
            cursor: 'crosshair',
          }}
        />
      )}
      {inEpAbs && (
        <div
          onPointerDown={handleDotDown('in')}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          title={t('keyframe.inHandle')}
          style={{
            position: 'absolute',
            left: tToX(inEpAbs.t) - HANDLE_RADIUS,
            top: vToY(inEpAbs.value) - HANDLE_RADIUS,
            width: HANDLE_RADIUS * 2,
            height: HANDLE_RADIUS * 2,
            borderRadius: '50%',
            background: '#8af',
            border: '1px solid #fff',
            cursor: 'crosshair',
          }}
        />
      )}
    </>
  );
}

/** Editor for a clip's event/marker lane: timed fire-and-forget media commands.
 *  Markers render on a mini-ruler and as an editable list. */
function EventLane({
  clip,
  targets,
  playheadT,
  onCommitEvent,
  onDeleteEvent,
}: {
  clip: TrackClipRecord;
  targets: { kind: TrackClipTargetKind; id: string; name: string }[];
  playheadT: number;
  /** Add or update ONE marker — markers are keyed by id in the document, so a
   *  list rewrite would put every marker on one path. */
  onCommitEvent: (ev: TrackClipEventRecord) => void;
  onDeleteEvent: (eventId: string) => void;
}) {
  const { t } = useTranslation('clips');
  const events = [...clip.events].sort((a, b) => a.t - b.t);

  const addEvent = () => {
    const ev: TrackClipEventRecord = {
      id: cryptoId(),
      t: Math.max(0, Math.min(clip.duration, playheadT)),
      action: 'play',
      targetKind: targets[0]?.kind ?? 'scene_node',
      targetId: targets[0]?.id ?? '',
      payload: null,
    };
    onCommitEvent(ev);
  };

  const patch = (id: string, p: Partial<TrackClipEventRecord>) => {
    const cur = clip.events.find((e) => e.id === id);
    if (cur) onCommitEvent({ ...cur, ...p });
  };

  const remove = (id: string) => onDeleteEvent(id);

  const needsValue = (action: string) =>
    action === 'seek' || action === 'setVolume';

  return (
    <div style={{ borderTop: '1px solid #2a2a2a', flexShrink: 0 }}>
      {/* Mini marker ruler */}
      <div style={{ display: 'flex', height: 18, background: '#161616' }}>
        <div
          style={{
            width: LANE_LABEL_WIDTH,
            flexShrink: 0,
            fontSize: 11,
            color: '#a78',
            padding: '0 8px',
            display: 'flex',
            alignItems: 'center',
            borderRight: '1px solid #2a2a2a',
          }}
        >
          {t('events.laneLabel')}
        </div>
        <div style={{ flex: 1, position: 'relative' }}>
          {events.map((e) => (
            <div
              key={e.id}
              title={t('events.markerTitle', {
                action: e.action,
                t: e.t.toFixed(2),
              })}
              style={{
                position: 'absolute',
                top: 3,
                left: `calc(${(e.t / Math.max(0.0001, clip.duration)) * 100}% - 5px)`,
                width: 0,
                height: 0,
                borderLeft: '5px solid transparent',
                borderRight: '5px solid transparent',
                borderTop: '8px solid #c97ab8',
              }}
            />
          ))}
        </div>
      </div>

      {/* Marker list editor */}
      <div
        style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 6 }}
      >
        {events.length === 0 && (
          <div style={{ color: '#555', fontSize: 11 }}>
            {t('empty.noEvents')}
          </div>
        )}
        {events.map((e) => (
          <div
            key={e.id}
            style={{
              display: 'flex',
              gap: 6,
              alignItems: 'center',
              flexWrap: 'wrap',
            }}
          >
            <label style={{ color: '#888', fontSize: 11 }}>t</label>
            <input
              type="number"
              step={0.05}
              min={0}
              value={Number(e.t.toFixed(3))}
              onChange={(ev) => {
                const v = Number(ev.target.value);
                if (Number.isFinite(v)) patch(e.id, { t: Math.max(0, v) });
              }}
              style={{ ...inputStyle, width: 70 }}
            />
            <select
              value={e.action}
              onChange={(ev) => patch(e.id, { action: ev.target.value })}
              style={inputStyle}
            >
              {MEDIA_ACTIONS.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
            <select
              value={`${e.targetKind}:${e.targetId}`}
              onChange={(ev) => {
                const [kind, ...rest] = ev.target.value.split(':');
                patch(e.id, {
                  targetKind: kind as TrackClipTargetKind,
                  targetId: rest.join(':'),
                });
              }}
              style={inputStyle}
            >
              <option value=":">{t('events.selectTargetPlaceholder')}</option>
              {targets.map((tg) => (
                <option key={tg.id} value={`${tg.kind}:${tg.id}`}>
                  {tg.name}
                </option>
              ))}
            </select>
            {needsValue(e.action) && (
              <>
                <label style={{ color: '#888', fontSize: 11 }}>
                  {e.action === 'seek'
                    ? t('events.seekLabel')
                    : t('events.volLabel')}
                </label>
                <input
                  type="number"
                  step={e.action === 'seek' ? 0.1 : 0.05}
                  value={
                    e.action === 'seek'
                      ? Number(
                          ((e.payload?.t as number) ?? 0).toFixed?.(3) ?? 0
                        )
                      : ((e.payload?.volume as number) ?? 1)
                  }
                  onChange={(ev) => {
                    const v = Number(ev.target.value);
                    if (!Number.isFinite(v)) return;
                    patch(e.id, {
                      payload: e.action === 'seek' ? { t: v } : { volume: v },
                    });
                  }}
                  style={{ ...inputStyle, width: 70 }}
                />
              </>
            )}
            <button
              onClick={() => remove(e.id)}
              style={btnDanger}
              title={t('events.removeMarkerTitle')}
            >
              ×
            </button>
          </div>
        ))}
        <div>
          <button
            onClick={addEvent}
            disabled={targets.length === 0}
            style={btnPrimary}
            title={
              targets.length === 0
                ? t('events.addEventTitle_noTargets')
                : t('events.addEventTitle')
            }
          >
            {t('events.addEvent')}
          </button>
        </div>
      </div>
    </div>
  );
}

function cryptoId(): string {
  const c: { randomUUID?: () => string } = (globalThis.crypto ?? {}) as {
    randomUUID?: () => string;
  };
  return c.randomUUID
    ? c.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// --- styles ---

const inputStyle: React.CSSProperties = {
  background: '#1a1a1a',
  color: '#ddd',
  border: '1px solid #333',
  borderRadius: 3,
  fontSize: 11,
  padding: '2px 6px',
};
const btnPrimary: React.CSSProperties = {
  background: '#2a4a6a',
  color: '#fff',
  border: '1px solid #3a5a8a',
  borderRadius: 3,
  fontSize: 11,
  padding: '3px 10px',
  cursor: 'pointer',
};
const btnDanger: React.CSSProperties = {
  background: 'transparent',
  color: '#a55',
  border: '1px solid transparent',
  borderRadius: 3,
  fontSize: 11,
  padding: '0 6px',
  cursor: 'pointer',
};
const btnPlay: React.CSSProperties = {
  background: '#2a6a2a',
  color: '#fff',
  border: '1px solid #3a8a3a',
  borderRadius: 3,
  fontSize: 11,
  padding: '3px 10px',
  cursor: 'pointer',
};
const btnStop: React.CSSProperties = {
  background: '#6a2a2a',
  color: '#fff',
  border: '1px solid #8a3a3a',
  borderRadius: 3,
  fontSize: 11,
  padding: '3px 10px',
  cursor: 'pointer',
};
const btnNeutral: React.CSSProperties = {
  background: '#3a3a3a',
  color: '#ddd',
  border: '1px solid #555',
  borderRadius: 3,
  fontSize: 11,
  padding: '3px 10px',
  cursor: 'pointer',
};

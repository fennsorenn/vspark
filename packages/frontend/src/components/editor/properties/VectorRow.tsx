import type { CSSProperties, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useOverridesStore } from '../../../store/overridesStore';
import { useTrackClipRecorder } from '../../../hooks/useTrackClipRecorder';
import type { TrackClipTargetKind } from '../../../api/client';
import { VecInput, kfBtnStyle } from '../numericInputs';
import { LiveMark } from '../liveMark';
import { labelStyle } from './LabelRow';

const DEFAULT_AXES = ['X', 'Y', 'Z', 'W'];

export interface VectorRowProps {
  /** The field's name, on its own line above the inputs. */
  label: ReactNode;
  /** A HelpButton (or other small mark) after the label. */
  help?: ReactNode;
  /** The values shown, one per component (2 or 3). */
  values: number[];
  /** Component prefixes inside the cells (default X, Y, Z). */
  axisLabels?: readonly string[];
  /** The clip / override target the components belong to. With `paths`, a
   *  change suppresses the clip override on that component, the live value
   *  shows next to the label, and in timeline mode each component and the
   *  whole vector can be keyframed. */
  target?: { kind: TrackClipTargetKind; id: string };
  /** Per component: its param path on `target` (`position.x`, …). */
  paths?: readonly string[];
  /** Turns the keyframe buttons off for a target that has param paths but
   *  no clip lanes. */
  noKeyframes?: boolean;
  /** Per component: the document path, for "mixed" in a multi-selection. */
  mixedPaths?: readonly (string | undefined)[];
  /** Shown value → stored value, for keyframes (e.g. degrees → radians). */
  toStored?: (value: number, axis: number) => number;
  onChange?: (next: number[], axis: number) => void;
  onCommit?: (next: number[], axis: number) => void;
  step?: number | readonly number[];
  min?: number | readonly number[];
  max?: number | readonly number[];
  precision?: number | readonly number[];
  suffix?: string;
  axisSuffix?: (axis: number) => ReactNode;
  /** Targeting class for the whole row (label line and inputs). */
  className?: string;
  style?: CSSProperties;
}

/** A vector field of the Properties panels: the label line (label, help,
 *  live value, the whole-vector ◆ in timeline mode) and the component inputs
 *  on their own full-width line below. The same for every node kind, layer
 *  and behavior. */
export function VectorRow({
  label,
  help,
  values,
  axisLabels,
  target,
  paths,
  noKeyframes,
  mixedPaths,
  toStored,
  onChange,
  onCommit,
  step,
  min,
  max,
  precision,
  suffix,
  axisSuffix,
  className,
  style,
}: VectorRowProps) {
  const { t } = useTranslation('misc');
  const { canRecord, recordKeyframe, recordKeyframes } = useTrackClipRecorder();
  const labels = axisLabels ?? DEFAULT_AXES.slice(0, values.length);
  const tracked = target && paths ? { target, paths } : null;
  const keyframes = tracked && !noKeyframes && canRecord ? tracked : null;
  const stored = (v: number, axis: number) =>
    toStored ? toStored(v, axis) : v;
  return (
    <div
      className={className}
      style={{ display: 'flex', flexDirection: 'column', gap: 4, ...style }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 6,
          minHeight: 18,
        }}
      >
        <span style={{ ...labelStyle, flex: '0 1 auto' }}>
          {label}
          {help}
        </span>
        {tracked && (
          <LiveMark
            kind={tracked.target.kind}
            id={tracked.target.id}
            paths={tracked.paths}
            labels={labels}
          />
        )}
        {keyframes && (
          <button
            className="vs-vector-keyframe"
            onClick={(e) => {
              e.preventDefault();
              void recordKeyframes(
                keyframes.paths.map((paramPath, i) => ({
                  targetKind: keyframes.target.kind,
                  targetId: keyframes.target.id,
                  paramPath,
                  value: stored(values[i]!, i),
                }))
              );
            }}
            title={t('numericInputs.setKeyframeAll')}
            aria-label={t('numericInputs.setKeyframeAll')}
            style={{ ...kfBtnStyle, marginLeft: 'auto' }}
          >
            ◆
          </button>
        )}
      </div>
      <VecInput
        values={values}
        labels={labels}
        mixedPaths={mixedPaths}
        step={step}
        min={min}
        max={max}
        precision={precision}
        suffix={suffix}
        axisSuffix={axisSuffix}
        onChange={(next, axis) => {
          onChange?.(next, axis);
          // Suppress any active clip override on this component so the typed
          // value lands; cleared on the next clip event.
          const path = tracked?.paths[axis];
          if (tracked && path)
            useOverridesStore
              .getState()
              .suppressOverride(tracked.target.kind, tracked.target.id, path);
        }}
        onCommit={onCommit}
        canRecord={!!keyframes}
        onSetAxisKeyframe={
          keyframes
            ? (axis, value) =>
                recordKeyframe({
                  targetKind: keyframes.target.kind,
                  targetId: keyframes.target.id,
                  paramPath: keyframes.paths[axis]!,
                  value: stored(value, axis),
                })
            : undefined
        }
      />
    </div>
  );
}

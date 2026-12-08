import { SignalNode, Blendshapes } from '@vspark/shared/signal';
import { Node } from '@vspark/shared/node';
import { valueIn, valueOut } from '@vspark/shared/node_decorators';
import {
  emotionHoldInit,
  emotionHoldStep,
  emotionOverrides,
  normalizeEmotions,
  type EmotionHoldOptions,
  type EmotionHoldState,
  type EmotionMeasurement,
} from '@vspark/shared/emotionDetection';

interface EmotionApplyState {
  /** Ids of the emotions, in the order of `strengths`. */
  emotions: string[];
  /** What is being written to the avatar. */
  strengths: number[];
  /** Holding the last strengths: the face is unfamiliar or lost. */
  holding: boolean;
}

/**
 * Writes the detected emotions into the avatar's merged blendshape frame:
 * every expression an enabled, calibrated emotion targets is REPLACED by the
 * detected strength, everything else passes through. So the mapper's own
 * emotion rows are overridden while this runs, and come back when it does not.
 *
 * Also where the output is smoothed and held: this node runs on every merged
 * frame, also when the tracker has stopped sending, so it is the one that can
 * notice a lost face (the last measurement going stale).
 *
 * Without a measurement (no profile, nothing calibrated) the frame passes
 * through untouched.
 */
@SignalNode({
  label: 'Emotion Apply',
  description:
    "Replaces the avatar's emotion expressions with the strengths from Emotion Detect, smoothed, and held for a moment when the face is unfamiliar or lost. Other expressions pass through.",
  tags: ['calibration'],
  color: '#9f4a7a',
})
export class EmotionApply extends Node {
  static readonly kind = 'emotion_apply';

  @valueIn('blendshapes', 'Blendshapes')
  blendshapesIn!: () => Blendshapes | undefined;
  @valueIn('measurement', 'Any') measurement!: () => unknown;
  @valueIn('emotions', 'Any') emotions!: () => unknown;
  /** Hold and smoothing options (`EmotionHoldOptions`), from the settings. */
  @valueIn('hold', 'Any') hold!: () => unknown;

  private held?: { ids: string; state: EmotionHoldState };

  @valueOut('blendshapes', 'Blendshapes')
  blendshapes = (): Blendshapes | undefined => {
    const input = this.blendshapesIn();
    if (!input) return undefined;
    const m = this.measurement() as EmotionMeasurement | undefined;
    if (!m || !Array.isArray(m.emotions) || m.emotions.length === 0) {
      this.held = undefined;
      return input;
    }
    const now = Date.now();
    const key = m.emotions.join('\u0000');
    if (this.held?.ids !== key)
      this.held = { ids: key, state: emotionHoldInit(m.emotions.length, now) };
    const state = emotionHoldStep(
      this.held.state,
      m,
      now,
      (this.hold() ?? {}) as EmotionHoldOptions
    );
    this.held.state = state;
    this.setState({
      emotions: m.emotions,
      strengths: state.out,
      holding: state.holding,
    } satisfies EmotionApplyState);

    const overrides = emotionOverrides(
      normalizeEmotions(this.emotions()),
      m.emotions,
      state.out
    );
    if (overrides.size === 0) return input;
    const rec = input.toRecord();
    for (const [k, v] of overrides) rec[k] = v;
    return Blendshapes.fromRecord(rec);
  };
}

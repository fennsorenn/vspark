import { SignalNode } from '@vspark/shared/signal';
import type { Blendshapes } from '@vspark/shared/signal';
import { Node } from '@vspark/shared/node';
import { eventIn, valueIn, valueOut } from '@vspark/shared/node_decorators';
import {
  emotionStrengths,
  fitEmotionModel,
  normalizeEmotions,
  toFaceVector,
  relativeUnfamiliarity,
  type EmotionFitReport,
  type EmotionMeasurement,
  type EmotionModel,
  type EmotionProfile,
} from '@vspark/shared/emotionDetection';
import { behaviorKindOf } from '../../behaviors/emotion_detection/source.js';

interface EmotionDetectState {
  measurement: EmotionMeasurement | null;
  /** How the fit came out, for the editor (empty while there is no model). */
  report: EmotionFitReport[];
}

/**
 * Measures the strength of the configured emotions in a raw ARKit face frame,
 * with a model fitted from the calibration profile (the maths is
 * `@vspark/shared/emotionDetection`; this node is the graph wrapper). The model
 * is fitted when the profile or the emotion list changes, not per frame.
 *
 * Runs at the tracker's rate (wire `trigger` / `arkit` / `source` from an
 * `on_arkit_shapes` node) and keeps the latest measurement; `emotion_apply`
 * pulls it when the avatar's merged frame comes by. Frames of a tracker other
 * than the kind the profile was recorded with are ignored: the same face reads
 * differently through another tracker.
 */
@SignalNode({
  label: 'Emotion Detect',
  description:
    'Measures how strongly each configured emotion shows in the raw ARKit face shapes, using a calibration profile of the user. Feeds Emotion Apply.',
  tags: ['calibration'],
  color: '#9f4a7a',
})
export class EmotionDetect extends Node {
  static readonly kind = 'emotion_detect';

  @valueIn('arkit', 'ArkitBlendshapes') arkit!: () => Blendshapes | undefined;
  /** Id of the tracker behavior the frame came from. */
  @valueIn('source', 'String') source!: () => string | undefined;
  @valueIn('emotions', 'Any') emotions!: () => unknown;
  @valueIn('profile', 'Any') profile!: () => unknown;

  private fitted?: {
    profile: unknown;
    ids: string;
    model: EmotionModel | null;
  };

  private modelFor(profile: unknown, ids: string[]): EmotionModel | null {
    const key = ids.join('\u0000');
    const fitted = this.fitted;
    if (fitted && fitted.profile === profile && fitted.ids === key)
      return fitted.model;
    const p = profile as { captures?: unknown } | null | undefined;
    const model = Array.isArray(p?.captures)
      ? fitEmotionModel({ version: 1, ...p } as EmotionProfile, ids)
      : null;
    this.fitted = { profile, ids: key, model };
    this.setState({
      measurement: null,
      report: model?.report ?? [],
    } satisfies EmotionDetectState);
    return model;
  }

  @eventIn('trigger', 'Trigger')
  onTrigger(): void {
    const arkit = this.arkit();
    if (!arkit) return;
    const profile = this.profile();
    const ids = normalizeEmotions(this.emotions())
      .filter((e) => e.enabled !== false)
      .map((e) => e.id);
    const model = this.modelFor(profile, ids);
    if (!model) return;
    const wanted = (profile as { source?: unknown }).source;
    if (typeof wanted === 'string' && wanted !== '') {
      const kind = behaviorKindOf(this.source());
      if (kind !== undefined && kind !== wanted) return;
    }
    const face = toFaceVector((name) => arkit.get(name));
    this.setState({
      measurement: {
        emotions: model.emotions,
        strengths: emotionStrengths(model, face),
        unfamiliarity: relativeUnfamiliarity(model, face),
        at: Date.now(),
      },
      report: model.report,
    } satisfies EmotionDetectState);
  }

  @valueOut('measurement', 'Any')
  measurement = (): EmotionMeasurement | undefined =>
    this.getState<EmotionDetectState>()?.measurement ?? undefined;
}

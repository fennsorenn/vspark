import { SignalNode } from '@vspark/shared/signal';
import type { Blendshapes } from '@vspark/shared/signal';
import { Node } from '@vspark/shared/node';
import { eventIn, valueIn } from '@vspark/shared/node_decorators';
import {
  toFaceVector,
  type EmotionCapture,
  type EmotionProfileDoc,
} from '@vspark/shared/emotionDetection';
import { getMeshCollection } from '../../mesh/index.js';
import { behaviorKindOf } from '../../behaviors/emotion_detection/source.js';
import { putDoc } from '../../mesh/stored.js';

/** What the editor asks for: written into the behavior's `captureRequest`. */
export interface EmotionCaptureRequest {
  /** Unique per request; a request is carried out once. */
  id: string;
  /** When it was asked (ms). An older request than the last one taken up is
   *  ignored, so an undo that brings a previous request back records nothing. */
  at?: number;
  /** The emotion's id, or `null` for neutral. */
  emotion: string | null;
  talking: boolean;
  /** Length of the capture. Default 3, at most 15. */
  seconds?: number;
}

export type EmotionCaptureError = 'no-profile' | 'no-frames' | 'other-tracker';

export interface EmotionCaptureState {
  /** Id of the last request taken up (persisted: not repeated after a restart). */
  handled: string | null;
  /** Its `at`. */
  handledAt: number;
  recording: {
    id: string;
    emotion: string | null;
    talking: boolean;
    startedAt: number;
    endsAt: number;
  } | null;
  /** How the last capture ended. */
  last: {
    id: string;
    ok: boolean;
    frames: number;
    error?: EmotionCaptureError;
  } | null;
}

const MIN_FRAMES = 5;

/**
 * Records a calibration capture: a few seconds of the raw ARKit face frames,
 * written into the project's calibration profile (`emotion_profile` document)
 * as the capture of one state (neutral or an emotion, still or talking). A new
 * capture of the same state replaces the old one.
 *
 * Asked for by the editor through the behavior's `captureRequest` setting (wire
 * it from a `settings` node); runs on the tracker's frames (wire `trigger` /
 * `arkit` / `source` from `on_arkit_shapes`). One tracker per capture: the
 * first one seen. A profile belongs to one kind of tracker, so a capture from
 * another kind is refused.
 */
@SignalNode({
  label: 'Emotion Capture',
  description:
    'Records a few seconds of raw ARKit face shapes into a calibration profile, as the capture of one emotion (or neutral). Started from the Emotion Detection settings.',
  tags: ['calibration'],
  color: '#9f4a7a',
})
export class EmotionCaptureNode extends Node {
  static readonly kind = 'emotion_capture';
  static readonly persistState = true;

  @valueIn('arkit', 'ArkitBlendshapes') arkit!: () => Blendshapes | undefined;
  /** Id of the tracker behavior the frame came from. */
  @valueIn('source', 'String') source!: () => string | undefined;
  @valueIn('request', 'Any') request!: () => unknown;
  @valueIn('profileId', 'Any') profileId!: () => unknown;

  private rec?: {
    request: EmotionCaptureRequest;
    endsAt: number;
    source?: string;
    frames: number[][];
  };

  private state(): EmotionCaptureState {
    const s = this.getState<Partial<EmotionCaptureState>>() ?? {};
    return {
      handled: s.handled ?? null,
      handledAt: s.handledAt ?? 0,
      // A recording does not survive a restart.
      recording: this.rec ? (s.recording ?? null) : null,
      last: s.last ?? null,
    };
  }

  @eventIn('trigger', 'Trigger')
  onTrigger(): void {
    const now = Date.now();
    if (this.rec && now >= this.rec.endsAt) this.finish();
    if (!this.rec) this.maybeStart(now);
    const rec = this.rec;
    if (!rec) return;
    const arkit = this.arkit();
    const source = this.source();
    if (!arkit) return;
    rec.source ??= source;
    if (rec.source !== source) return;
    rec.frames.push(toFaceVector((name) => arkit.get(name)));
  }

  private maybeStart(now: number): void {
    const r = this.request() as Partial<EmotionCaptureRequest> | null;
    if (!r || typeof r.id !== 'string' || r.id === '') return;
    const state = this.state();
    if (state.handled === r.id) return;
    const at = typeof r.at === 'number' ? r.at : state.handledAt;
    if (at < state.handledAt) return;
    const request: EmotionCaptureRequest = {
      id: r.id,
      emotion:
        typeof r.emotion === 'string' && r.emotion !== '' ? r.emotion : null,
      talking: r.talking === true,
    };
    const seconds =
      typeof r.seconds === 'number' && r.seconds > 0
        ? Math.min(r.seconds, 15)
        : 3;
    const endsAt = now + seconds * 1000;
    this.rec = { request, endsAt, frames: [] };
    this.setState({
      handled: request.id,
      handledAt: at,
      recording: {
        id: request.id,
        emotion: request.emotion,
        talking: request.talking,
        startedAt: now,
        endsAt,
      },
      last: state.last,
    } satisfies EmotionCaptureState);
  }

  private finish(): void {
    const rec = this.rec!;
    this.rec = undefined;
    const error = this.store(rec);
    this.setState({
      handled: rec.request.id,
      handledAt: this.state().handledAt,
      recording: null,
      last: {
        id: rec.request.id,
        ok: !error,
        frames: rec.frames.length,
        ...(error && { error }),
      },
    } satisfies EmotionCaptureState);
  }

  private store(
    rec: NonNullable<EmotionCaptureNode['rec']>
  ): EmotionCaptureError | null {
    if (rec.frames.length < MIN_FRAMES) return 'no-frames';
    const id = this.profileId();
    const col = getMeshCollection('emotion_profile');
    const doc =
      typeof id === 'string' && id !== ''
        ? (col?.get(id) as unknown as EmotionProfileDoc | undefined)
        : undefined;
    if (!col || !doc) return 'no-profile';
    const kind = behaviorKindOf(rec.source) ?? '';
    if (doc.source && kind && doc.source !== kind) return 'other-tracker';
    const capture: EmotionCapture = {
      emotion: rec.request.emotion,
      talking: rec.request.talking,
      frames: rec.frames,
    };
    // The new capture first: the stored form keeps the first one per state.
    putDoc(
      col,
      {
        ...doc,
        source: doc.source || kind,
        captures: [capture, ...(doc.captures ?? [])],
      },
      { undo: false }
    );
    return null;
  }
}

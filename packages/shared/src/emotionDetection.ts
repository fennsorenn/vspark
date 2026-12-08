/**
 * Calibrated emotion detection — the pure maths.
 *
 * Maps a raw ARKit face vector (52 shapes, before any mapping to the avatar) to
 * the strength of user-configured emotions. Nothing here is trained offline:
 * the user records a few seconds of their face per state (neutral, each
 * emotion, optionally each while talking) and a small linear model is fitted
 * from those captures in closed form.
 *
 * - **Strengths**: one ridge regressor per emotion over the ARKit channels,
 *   target 1 on that emotion's captures and 0 on neutral and the other
 *   emotions. Talking captures carry the same target as their still twin, so a
 *   channel that only moves with speech cannot explain the target and gets no
 *   weight. Each regressor is then rescaled so the calibrated neutral reads 0
 *   and the calibrated (still) emotion reads 1.
 * - **Unfamiliar face shape**: the calibration frames span a low-dimensional
 *   subspace around neutral (emotions, speech, and everything between them).
 *   The part of a frame outside that subspace is what calibration never saw; its
 *   length is the unfamiliarity. Half an emotion lies inside the subspace and
 *   reads as familiar.
 * - **Hold**: while the face is unfamiliar or no frame arrives, the last
 *   strengths are held for a moment, then faded to neutral. Entering and
 *   leaving use different thresholds.
 *
 * Pure and dependency-free: shared by the backend nodes and any frontend
 * preview, and unit-tested directly.
 */

import { ARKIT_SHAPES } from './arkit_tables.js';

// ────────────────────────────────────────────────────────────────────────────
// Types
// ────────────────────────────────────────────────────────────────────────────

/** The channels of a face vector, in order. */
export const EMOTION_CHANNELS: readonly string[] = ARKIT_SHAPES;

/** One avatar expression or morph target an emotion drives. */
export interface EmotionTarget {
  key: string;
  /** Value written at full strength. Default 1. */
  weight?: number;
}

/** A user-configured emotion. */
export interface EmotionDef {
  /** Stable id, unique in the list; captures refer to it. */
  id: string;
  label?: string;
  /** Default `true`. */
  enabled?: boolean;
  targets: EmotionTarget[];
}

/** A few seconds of the user's face in one state. */
export interface EmotionCapture {
  /** The emotion's id, or `null` for neutral. */
  emotion: string | null;
  /** Recorded while talking. */
  talking: boolean;
  /** Face vectors in `EMOTION_CHANNELS` order. */
  frames: number[][];
}

/** A calibration: the user's face as one tracker sees it. */
export interface EmotionProfile {
  version: 1;
  /** Kind of the tracker behavior the captures came from (informational). */
  source?: string;
  captures: EmotionCapture[];
}

/** A profile as a project document (`emotion_profile`, one per profile). */
export interface EmotionProfileDoc {
  id: string;
  projectId: string;
  name: string;
  source: string;
  captures: EmotionCapture[];
  createdAt?: string;
}

/** Frames kept per capture; more are thinned out evenly. */
export const EMOTION_CAPTURE_MAX_FRAMES = 40;
/** Captures a profile may hold (neutral and each emotion, still and talking). */
export const EMOTION_PROFILE_MAX_CAPTURES = 64;

/**
 * A profile document in its stored form: well-formed captures only, one per
 * (emotion, talking), frames thinned and rounded. Throws when the document is
 * not a profile of a project at all.
 */
export function normalizeEmotionProfileDoc(d: unknown): EmotionProfileDoc {
  const o = (d ?? {}) as Record<string, unknown>;
  if (typeof o.id !== 'string' || o.id === '')
    throw new Error('An emotion profile needs an id.');
  if (typeof o.projectId !== 'string' || o.projectId === '')
    throw new Error('An emotion profile needs a project.');
  const seen = new Set<string>();
  const captures: EmotionCapture[] = [];
  for (const c of Array.isArray(o.captures) ? o.captures : []) {
    const cap = (c ?? {}) as Record<string, unknown>;
    const emotion =
      typeof cap.emotion === 'string' && cap.emotion !== ''
        ? cap.emotion
        : null;
    const talking = cap.talking === true;
    const frames = (Array.isArray(cap.frames) ? cap.frames : []).filter(
      validFrame
    );
    const key = `${emotion ?? ''}\u0000${talking}`;
    if (frames.length === 0 || seen.has(key)) continue;
    if (captures.length >= EMOTION_PROFILE_MAX_CAPTURES) break;
    seen.add(key);
    captures.push({
      emotion,
      talking,
      frames: thinFrames(frames, EMOTION_CAPTURE_MAX_FRAMES).map(quantizeFrame),
    });
  }
  return {
    id: o.id,
    projectId: o.projectId,
    name: typeof o.name === 'string' ? o.name.slice(0, 120) : '',
    source: typeof o.source === 'string' ? o.source.slice(0, 120) : '',
    captures,
    ...(typeof o.createdAt === 'string' && { createdAt: o.createdAt }),
  };
}

export interface EmotionFitOptions {
  /** Ridge strength relative to the mean channel variance. Default 0.05. */
  ridge?: number;
  /** Share of the calibration variance the familiar subspace keeps. Default 0.99. */
  variance?: number;
  /** Emotions with a smaller `margin` are left out of the model. Default 0.05. */
  minMargin?: number;
}

/** How one emotion came out of the fit. */
export interface EmotionFitReport {
  emotion: string;
  /**
   * How far the face moves, along the direction the emotion is read from, to go
   * from strength 0 to 1 (shape-weight units). Small means the emotion barely
   * differs from neutral and would be read from noise.
   */
  margin: number;
  /** Highest mean strength this emotion reads on any other state's capture. */
  crosstalk: number;
  /** Mean strength on its own talking capture (1 = unaffected by speech), if recorded. */
  talking?: number;
}

/** A fitted model. Plain data: can be stored or shipped as a default. */
export interface EmotionModel {
  version: 1;
  /** Ids of the emotions the model covers, in output order. */
  emotions: string[];
  /** Per emotion: weights over the channels. */
  weights: number[][];
  /** Per emotion: offset. */
  bias: number[];
  /** Calibrated neutral face. */
  neutral: number[];
  /** Orthonormal basis of the familiar subspace around neutral. */
  basis: number[][];
  /** Unfamiliarity of the calibration frames themselves (99th percentile). */
  calibrationUnfamiliarity: number;
  report: EmotionFitReport[];
}

// ────────────────────────────────────────────────────────────────────────────
// Vectors
// ────────────────────────────────────────────────────────────────────────────

const D = EMOTION_CHANNELS.length;

/** A face vector from named shape weights; missing shapes are 0. */
export function toFaceVector(
  get: (name: string) => number | undefined
): number[] {
  const v = new Array<number>(D);
  for (let i = 0; i < D; i++) {
    const x = get(EMOTION_CHANNELS[i]);
    v[i] = typeof x === 'number' && Number.isFinite(x) ? x : 0;
  }
  return v;
}

/** Round a frame for storage (3 decimals). */
export function quantizeFrame(v: readonly number[]): number[] {
  return v.map((x) => Math.round(x * 1000) / 1000);
}

/** Keep at most `max` frames, evenly spread. */
export function thinFrames(frames: number[][], max: number): number[][] {
  if (frames.length <= max) return frames;
  const out: number[][] = [];
  for (let i = 0; i < max; i++)
    out.push(frames[Math.floor((i * frames.length) / max)]);
  return out;
}

const dot = (a: readonly number[], b: readonly number[]): number => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

function validFrame(f: unknown): f is number[] {
  return (
    Array.isArray(f) &&
    f.length === EMOTION_CHANNELS.length &&
    f.every((x) => typeof x === 'number' && Number.isFinite(x))
  );
}

// ────────────────────────────────────────────────────────────────────────────
// Linear algebra (small, dense, symmetric)
// ────────────────────────────────────────────────────────────────────────────

/** Solve `A x = b` for symmetric positive definite `A` (Cholesky). */
export function solveSpd(A: number[][], b: number[]): number[] {
  const n = b.length;
  const L = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      L[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j][j];
    }
  }
  const y = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    let s = b[i];
    for (let k = 0; k < i; k++) s -= L[i][k] * y[k];
    y[i] = s / L[i][i];
  }
  const x = new Array<number>(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i];
    for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k];
    x[i] = s / L[i][i];
  }
  return x;
}

/**
 * Eigen-decomposition of a symmetric matrix (cyclic Jacobi). Returns the
 * eigenvalues in descending order with their unit eigenvectors.
 */
export function eigenSymmetric(M: number[][]): {
  values: number[];
  vectors: number[][];
} {
  const n = M.length;
  const A = M.map((r) => r.slice());
  const V = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j): number => (i === j ? 1 : 0))
  );
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++)
      for (let q = p + 1; q < n; q++) off += A[p][q] * A[p][q];
    if (off < 1e-22) break;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(A[p][q]) < 1e-18) continue;
        const theta = (A[q][q] - A[p][p]) / (2 * A[p][q]);
        const t =
          Math.sign(theta || 1) /
          (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = A[k][p];
          const akq = A[k][q];
          A[k][p] = c * akp - s * akq;
          A[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = A[p][k];
          const aqk = A[q][k];
          A[p][k] = c * apk - s * aqk;
          A[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = V[k][p];
          const vkq = V[k][q];
          V[k][p] = c * vkp - s * vkq;
          V[k][q] = s * vkp + c * vkq;
        }
      }
    }
  }
  const order = Array.from({ length: n }, (_, i) => i).sort(
    (a, b) => A[b][b] - A[a][a]
  );
  return {
    values: order.map((i) => A[i][i]),
    vectors: order.map((i) => V.map((row) => row[i])),
  };
}

// ────────────────────────────────────────────────────────────────────────────
// Fit
// ────────────────────────────────────────────────────────────────────────────

const meanOf = (frames: number[][]): number[] => {
  const m = new Array<number>(D).fill(0);
  for (const f of frames) for (let i = 0; i < D; i++) m[i] += f[i];
  for (let i = 0; i < D; i++) m[i] /= frames.length;
  return m;
};

/**
 * Fit a model from a calibration. Needs a still neutral capture and a still
 * capture of at least one of `emotionIds`; returns `null` otherwise. Emotions
 * without a still capture, or too close to neutral to read, are left out of the
 * model (see `report` for the ones that made it).
 */
export function fitEmotionModel(
  profile: EmotionProfile | null | undefined,
  emotionIds: readonly string[],
  opts: EmotionFitOptions = {}
): EmotionModel | null {
  const ridge = opts.ridge ?? 0.05;
  const keepVariance = opts.variance ?? 0.99;
  const minMargin = opts.minMargin ?? 0.05;
  const wanted = new Set(emotionIds);
  const captures = (profile?.captures ?? [])
    .map((c) => ({ ...c, frames: (c.frames ?? []).filter(validFrame) }))
    .filter(
      (c) =>
        c.frames.length > 0 && (c.emotion === null || wanted.has(c.emotion))
    );
  const still = (id: string | null) =>
    captures.filter((c) => c.emotion === id && !c.talking);
  if (still(null).length === 0) return null;
  const candidates = emotionIds.filter(
    (id, i) => emotionIds.indexOf(id) === i && still(id).length > 0
  );
  if (candidates.length === 0) return null;

  const neutral = meanOf(still(null).flatMap((c) => c.frames));

  // Every capture counts the same, however many frames it has.
  const rows: { x: number[]; w: number; emotion: string | null }[] = [];
  for (const c of captures)
    for (const f of c.frames)
      rows.push({
        x: f.map((v, i) => v - neutral[i]),
        w: 1 / c.frames.length,
        emotion: c.emotion,
      });
  const wSum = captures.length;

  const mean = new Array<number>(D).fill(0);
  for (const r of rows) for (let i = 0; i < D; i++) mean[i] += r.w * r.x[i];
  for (let i = 0; i < D; i++) mean[i] /= wSum;

  // Weighted covariance of the centred frames, and the scatter about neutral.
  const cov = Array.from({ length: D }, () => new Array<number>(D).fill(0));
  const scatter = Array.from({ length: D }, () => new Array<number>(D).fill(0));
  for (const r of rows)
    for (let i = 0; i < D; i++) {
      const ci = r.x[i] - mean[i];
      for (let j = i; j < D; j++) {
        cov[i][j] += r.w * ci * (r.x[j] - mean[j]);
        scatter[i][j] += r.w * r.x[i] * r.x[j];
      }
    }
  let trace = 0;
  for (let i = 0; i < D; i++) {
    trace += cov[i][i];
    for (let j = 0; j < i; j++) {
      cov[i][j] = cov[j][i];
      scatter[i][j] = scatter[j][i];
    }
  }
  const lambda = Math.max(ridge * (trace / D), 1e-9);
  const A = cov.map((row, i) => row.map((v, j) => (i === j ? v + lambda : v)));

  const meanStrength = (w: number[], b: number, frames: number[][]): number => {
    let s = 0;
    for (const f of frames) s += dot(w, f) + b;
    return s / frames.length;
  };

  const emotions: string[] = [];
  const weights: number[][] = [];
  const bias: number[] = [];
  const margins: number[] = [];
  for (const id of candidates) {
    let yMean = 0;
    for (const r of rows) if (r.emotion === id) yMean += r.w;
    yMean /= wSum;
    const rhs = new Array<number>(D).fill(0);
    for (const r of rows) {
      const y = (r.emotion === id ? 1 : 0) - yMean;
      if (y === 0) continue;
      for (let i = 0; i < D; i++) rhs[i] += r.w * (r.x[i] - mean[i]) * y;
    }
    const raw = solveSpd(A, rhs);
    // Rescale: calibrated neutral reads 0, the calibrated still emotion reads 1.
    const pos = meanOf(still(id).flatMap((c) => c.frames));
    const separation = dot(
      raw,
      pos.map((v, i) => v - neutral[i])
    );
    if (!(separation > 0)) continue;
    const w = raw.map((v) => v / separation);
    const margin = 1 / Math.sqrt(dot(w, w));
    if (!(margin >= minMargin)) continue;
    emotions.push(id);
    weights.push(w);
    bias.push(-dot(w, neutral));
    margins.push(margin);
  }
  if (emotions.length === 0) return null;

  // Familiar subspace: the directions around neutral the calibration covers.
  const eig = eigenSymmetric(scatter);
  const total = eig.values.reduce((s, v) => s + Math.max(v, 0), 0);
  const basis: number[][] = [];
  let kept = 0;
  for (let k = 0; k < D && total > 0; k++) {
    if (eig.values[k] <= 1e-12) break;
    basis.push(eig.vectors[k]);
    kept += eig.values[k];
    if (kept / total >= keepVariance) break;
  }

  const model: EmotionModel = {
    version: 1,
    emotions,
    weights,
    bias,
    neutral,
    basis,
    calibrationUnfamiliarity: 0,
    report: [],
  };
  const u = rows
    .map((r) =>
      unfamiliarityOf(
        model,
        r.x.map((v, i) => v + neutral[i])
      )
    )
    .sort((a, b) => a - b);
  model.calibrationUnfamiliarity = u[Math.floor((u.length - 1) * 0.99)];
  model.report = emotions.map((id, e) => {
    let crosstalk = 0;
    for (const c of captures) {
      if (c.emotion === id) continue;
      crosstalk = Math.max(
        crosstalk,
        meanStrength(weights[e], bias[e], c.frames)
      );
    }
    const talk = captures.filter((c) => c.emotion === id && c.talking);
    return {
      emotion: id,
      margin: margins[e],
      crosstalk,
      ...(talk.length > 0 && {
        talking: meanStrength(
          weights[e],
          bias[e],
          talk.flatMap((c) => c.frames)
        ),
      }),
    };
  });
  return model;
}

// ────────────────────────────────────────────────────────────────────────────
// Per frame
// ────────────────────────────────────────────────────────────────────────────

/** Strength of each of the model's emotions for a face vector, 0..1. */
export function emotionStrengths(
  model: EmotionModel,
  face: readonly number[],
  deadzone = 0.1
): number[] {
  return model.weights.map((w, e) => {
    const s = dot(w, face) + model.bias[e];
    const d = (s - deadzone) / (1 - deadzone);
    return d <= 0 ? 0 : d >= 1 ? 1 : d;
  });
}

/**
 * How far a face vector is from anything calibration covered: the length of
 * its offset from neutral outside the familiar subspace, in shape-weight units.
 */
export function unfamiliarityOf(
  model: EmotionModel,
  face: readonly number[]
): number {
  const x = face.map((v, i) => v - model.neutral[i]);
  let inside = 0;
  for (const b of model.basis) {
    const p = dot(b, x);
    inside += p * p;
  }
  return Math.sqrt(Math.max(dot(x, x) - inside, 0));
}

/** What one face frame measured: the input of the hold. */
export interface EmotionMeasurement {
  /** Ids of the emotions, in the order of `strengths`. */
  emotions: string[];
  strengths: number[];
  /** Relative to the calibration (`relativeUnfamiliarity`). */
  unfamiliarity: number;
  /** When the frame arrived (ms). */
  at: number;
}

/** A stored emotion list in a usable form: well-formed entries with unique ids. */
export function normalizeEmotions(raw: unknown): EmotionDef[] {
  const out: EmotionDef[] = [];
  const seen = new Set<string>();
  for (const r of Array.isArray(raw) ? raw : []) {
    const o = (r ?? {}) as Record<string, unknown>;
    if (typeof o.id !== 'string' || o.id === '' || seen.has(o.id)) continue;
    seen.add(o.id);
    const targets: EmotionTarget[] = [];
    for (const t of Array.isArray(o.targets) ? o.targets : []) {
      const tt = (t ?? {}) as Record<string, unknown>;
      if (typeof tt.key !== 'string' || tt.key === '') continue;
      targets.push({
        key: tt.key,
        weight:
          typeof tt.weight === 'number' && Number.isFinite(tt.weight)
            ? tt.weight
            : 1,
      });
    }
    out.push({
      id: o.id,
      ...(typeof o.label === 'string' && { label: o.label }),
      ...(o.enabled === false && { enabled: false }),
      targets,
    });
  }
  return out;
}

/** Unfamiliarity the calibration is taken to have at least (very clean captures). */
const UNFAMILIARITY_FLOOR = 0.05;

/**
 * Unfamiliarity in units of what the calibration frames themselves show (their
 * 99th percentile): 1 is "as odd as the oddest calibration frame". This is what
 * the hold compares against, so its threshold comes from the calibration data.
 */
export function relativeUnfamiliarity(
  model: EmotionModel,
  face: readonly number[]
): number {
  return (
    unfamiliarityOf(model, face) /
    Math.max(model.calibrationUnfamiliarity, UNFAMILIARITY_FLOOR)
  );
}

// ────────────────────────────────────────────────────────────────────────────
// Hold and smoothing
// ────────────────────────────────────────────────────────────────────────────

export interface EmotionHoldOptions {
  /** Relative unfamiliarity (`relativeUnfamiliarity`) above which the output
   *  is held. Default 3: three times what calibration itself shows. */
  enter?: number;
  /** Unfamiliarity below which a hold ends. Default 0.7 × `enter`. */
  leave?: number;
  /** A frame older than this counts as "face lost". Default 400 ms. */
  staleMs?: number;
  /** How long the last strengths are held before fading. Default 1000 ms. */
  holdMs?: number;
  /** Time constant when a strength rises. Default 80 ms. */
  attackMs?: number;
  /** Time constant when a strength falls (also the fade after a hold). Default 250 ms. */
  releaseMs?: number;
}

export interface EmotionHoldState {
  /** Smoothed strengths: what is sent to the avatar. */
  out: number[];
  /** Last strengths measured while the face was familiar. */
  good: number[];
  holding: boolean;
  /** When the current hold began. */
  heldSince: number;
  /** Time of the last step. */
  t: number;
}

export const emotionHoldInit = (
  count: number,
  now: number
): EmotionHoldState => ({
  out: new Array<number>(count).fill(0),
  good: new Array<number>(count).fill(0),
  holding: false,
  heldSince: now,
  t: now,
});

/**
 * Advance the output by one step. `frame` is the latest measurement and when it
 * was taken, or `null` if there never was one. Returns the new state; `out` is
 * what to send.
 */
export function emotionHoldStep(
  state: EmotionHoldState,
  frame: { strengths: number[]; unfamiliarity: number; at: number } | null,
  now: number,
  opts: EmotionHoldOptions = {}
): EmotionHoldState {
  const enter = opts.enter ?? 3;
  const leave = opts.leave ?? enter * 0.7;
  const staleMs = opts.staleMs ?? 400;
  const holdMs = opts.holdMs ?? 1000;
  const attackMs = opts.attackMs ?? 80;
  const releaseMs = opts.releaseMs ?? 250;

  const n = state.out.length;
  const lost = !frame || now - frame.at > staleMs;
  const unfamiliar =
    !lost && frame!.unfamiliarity > (state.holding ? leave : enter);
  const holding = lost || unfamiliar;
  const heldSince = holding && !state.holding ? now : state.heldSince;
  const good =
    !holding && frame!.strengths.length === n ? frame!.strengths : state.good;

  const target = holding
    ? now - heldSince >= holdMs
      ? new Array<number>(n).fill(0)
      : good
    : good;
  const dt = Math.max(now - state.t, 0);
  const out = state.out.map((v, i) => {
    const tau = target[i] > v ? attackMs : releaseMs;
    const a = tau <= 0 ? 1 : 1 - Math.exp(-dt / tau);
    return v + (target[i] - v) * a;
  });
  return { out, good, holding, heldSince, t: now };
}

// ────────────────────────────────────────────────────────────────────────────
// Applying to the avatar
// ────────────────────────────────────────────────────────────────────────────

/** The five VRM presets, pre-filled as the default emotion list. */
export function defaultEmotions(): EmotionDef[] {
  return ['happy', 'angry', 'sad', 'relaxed', 'surprised'].map((id) => ({
    id,
    label: id.charAt(0).toUpperCase() + id.slice(1),
    targets: [{ key: id, weight: 1 }],
  }));
}

/**
 * The expression values the detected emotions write: every target key of an
 * enabled emotion the model covers (`ids`, in the order of `strengths`), at
 * `strength × weight` (the highest wins when several emotions share a key).
 * Keys of emotions the model does not cover are absent, so whatever else drives
 * them stays.
 */
export function emotionOverrides(
  emotions: readonly EmotionDef[],
  ids: readonly string[],
  strengths: readonly number[]
): Map<string, number> {
  const out = new Map<string, number>();
  for (const def of emotions) {
    if (def.enabled === false) continue;
    const e = ids.indexOf(def.id);
    if (e < 0) continue;
    for (const t of def.targets ?? []) {
      if (!t.key) continue;
      const v = Math.min(Math.max((strengths[e] ?? 0) * (t.weight ?? 1), 0), 1);
      out.set(t.key, Math.max(out.get(t.key) ?? 0, v));
    }
  }
  return out;
}

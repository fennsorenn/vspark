/**
 * Blendshape (VRM expression) limiting — the pure rule engine.
 *
 * Face tracking, lipsync and manual expression sources all publish into the same
 * blendshape frame. Summed naively that produces exaggerated or outright broken
 * faces: a full "joy" expression already squints the eyes, so a blink stacked on
 * top collapses the eyelid geometry; a wide-open lipsync vowel on top of a joy
 * smile stretches the mouth past what the mesh was authored for.
 *
 * Two rule kinds address that:
 *
 * 1. **Exclusive groups** — a set of *members* (one member = one concept, e.g.
 *    "joy", which may be spelled several ways across VRM versions) that must not
 *    co-occur. The strongest member wins; the others are suppressed in
 *    proportion to how strong the winner is, so the transition stays smooth.
 * 2. **Clamp rules** — while a *driver* expression is active, a set of target
 *    shapes is clamped into a reduced range. The clamp ramps in with the
 *    driver's weight rather than snapping on.
 *
 * Names are matched **case-insensitively** against the shapes actually present
 * in the frame, with `*` as a wildcard. That is what lets one default config
 * cover VRM 1.0 presets (`happy`, `aa`, `blink`), VRM 0.x presets (`Joy`, `A`,
 * `Blink`) and VRoid morph targets (`Fcl_ALL_Joy`, `Fcl_MTH_A`, `Fcl_EYE_Close`)
 * without the user having to know which flavour their model uses.
 *
 * This module is pure and dependency-free so it can be unit-tested directly and
 * shared between the backend node and any frontend preview.
 */

// ──────────────────────────────────────────────────────────────────────────────
// Config types
// ──────────────────────────────────────────────────────────────────────────────

/** One concept inside an exclusive group (e.g. "joy"), possibly spelled several ways. */
export interface ExclusiveMember {
  /** Stable id, unique within the group. */
  id: string;
  /** Display label; falls back to `id` in the UI. */
  label?: string;
  /** Name patterns that all refer to this one concept. Case-insensitive, `*` wildcard. */
  patterns: string[];
}

/**
 * How the losing members of an exclusive group are handled.
 *
 * - `suppress` — losers are scaled by `1 − strength × winnerWeight`. At a full
 *   winner and `strength: 1` the losers go to 0; at a half-strength winner they
 *   are only halved, so competing expressions cross-fade instead of popping.
 * - `normalize` — nothing wins outright; if the members sum above 1 they are all
 *   scaled down until they fit (interpolated by `strength`). Useful when the
 *   expressions are meant to blend but their *total* is what breaks the face.
 */
export type ExclusiveMode = 'suppress' | 'normalize';

/** A set of expressions that must not occur together. */
export interface ExclusiveGroup {
  id: string;
  label?: string;
  /** Default `true`. */
  enabled?: boolean;
  /** Default `'suppress'`. */
  mode?: ExclusiveMode;
  /** How hard the rule bites, 0..1. Default 1. */
  strength?: number;
  members: ExclusiveMember[];
}

/** Clamps a set of shapes into a reduced range while a driver expression is active. */
export interface ClampRule {
  id: string;
  label?: string;
  /** Default `true`. */
  enabled?: boolean;
  /**
   * Driver name patterns. The driver weight is the strongest match in the frame.
   * Omitted or empty ⇒ the clamp is unconditionally active.
   */
  when?: string[];
  /** Driver weight below which the clamp does nothing. Default 0. */
  threshold?: number;
  /**
   * Default `true`: the clamp fades in between `threshold` and a full driver, so
   * it tightens as the driver grows. `false` snaps to the full clamp the moment
   * the driver passes `threshold`.
   */
  ramp?: boolean;
  /** Name patterns of the shapes to clamp. */
  targets: string[];
  /** Lower bound at full activation. Default 0 (no floor). */
  min?: number;
  /** Upper bound at full activation. Default 1 (no ceiling). */
  max?: number;
}

/**
 * How much of each shape an expression already contains, per model file
 * (measured from its morph data, backend vrm/shapeOverlap.ts):
 * `table[expression][shape]` in (0, 1].
 */
export type ShapeOverlapTable = Record<string, Record<string, number>>;

/**
 * The model's shapes as vectors (every vertex's movement), for fitting an
 * emotion out of the tracked shapes: `gram[i][j]` is the dot product of
 * shape `names[i]` and `names[j]` (scaled so the largest diagonal is 1).
 */
export interface ShapeFit {
  names: string[];
  gram: number[][];
  /** Expression → the morph targets it binds, by name, with their weights. */
  binds: Record<string, Array<[string, number]>>;
}

/** What Expression Limits knows about the avatar's model file. */
export interface ShapeModel {
  overlap: ShapeOverlapTable;
  fit?: ShapeFit;
}

/**
 * While an emotion expression is on, the tracked shapes must not add on top of
 * what the emotion already shows:
 *
 * - **Shifted shapes** (`shift`, default the mouth): the emotion's movement is
 *   fitted out of the shifted shapes present in the frame — the non-negative
 *   mix `c` that comes closest to it — and each shifted shape S is lowered by
 *   `strength × Σ c(E, S) × weight(E)`. A closed tracked mouth then cancels
 *   the emotion's open mouth, a fully open one gives it back: tracking decides
 *   how far the mouth is open, the emotion keeps the rest (the smile).
 *   Values go negative; an expression that would is sent as its morphs, since
 *   VRM expressions only take 0..1.
 * - **Every other shape**: capped at `1 − strength × Σ overlap(E, S) × weight(E)`.
 *
 * The overlap and fit come from the avatar's model file (`ShapeModel`);
 * without one the rule does nothing.
 */
/** One emotion of the overlap rule (e.g. joy), possibly spelled several ways. */
export interface OverlapEmotion {
  id: string;
  label?: string;
  /** Name patterns (`*` allowed). */
  patterns: string[];
  /**
   * How much this emotion holds back, 0..1, on top of the rule's strength.
   * Default 1.
   */
  strength?: number;
}

export interface OverlapRule {
  /** Default `true`. */
  enabled?: boolean;
  /** How hard the rule bites, 0..1. Default 1. */
  strength?: number;
  /**
   * The emotion expressions, one entry per emotion with its spellings and its
   * own strength. Default: the five presets (`DEFAULT_OVERLAP_EMOTIONS`).
   */
  emotions?: OverlapEmotion[];
  /**
   * Name patterns of the shapes that are shifted rather than capped. Default:
   * the mouth-opening shapes (`DEFAULT_SHIFT_PATTERNS`).
   */
  shift?: string[];
}

export interface BlendshapeLimitsConfig {
  /** Master switch. Default `true`. */
  enabled?: boolean;
  groups?: ExclusiveGroup[];
  /** Emotion overlap; runs after the groups, before the clamps. */
  overlap?: OverlapRule;
  clamps?: ClampRule[];
}

// ──────────────────────────────────────────────────────────────────────────────
// Defaults
// ──────────────────────────────────────────────────────────────────────────────

/** Every spelling of each emotion preset we know about, across VRM 1.0 / 0.x / VRoid. */
const JOY_PATTERNS = ['happy', 'joy', 'Fcl_ALL_Joy'];
const ANGRY_PATTERNS = ['angry', 'Fcl_ALL_Angry'];
const SAD_PATTERNS = ['sad', 'sorrow', 'Fcl_ALL_Sorrow'];
const RELAXED_PATTERNS = ['relaxed', 'fun', 'Fcl_ALL_Fun'];
const SURPRISED_PATTERNS = ['surprised', 'Fcl_ALL_Surprised'];

/** The five emotion presets in every spelling (the overlap rule's default). */
export const DEFAULT_OVERLAP_EMOTIONS: readonly OverlapEmotion[] = [
  { id: 'joy', label: 'Joy / Happy', patterns: JOY_PATTERNS },
  { id: 'angry', label: 'Angry', patterns: ANGRY_PATTERNS },
  { id: 'sad', label: 'Sad / Sorrow', patterns: SAD_PATTERNS },
  { id: 'relaxed', label: 'Relaxed / Fun', patterns: RELAXED_PATTERNS },
  { id: 'surprised', label: 'Surprised', patterns: SURPRISED_PATTERNS },
];

/** Every spelling of the five emotion presets. */
export const DEFAULT_EMOTION_PATTERNS: readonly string[] =
  DEFAULT_OVERLAP_EMOTIONS.flatMap((e) => e.patterns);

/**
 * The mouth-opening shapes face tracking and lipsync drive, in every spelling
 * (the overlap rule's default shifted shapes). Not the emotions' own mouth
 * parts (`Fcl_MTH_Joy` …): fitting an emotion onto those would take its smile
 * away along with the open mouth.
 */
export const DEFAULT_SHIFT_PATTERNS: readonly string[] = [
  'aa',
  'ih',
  'ou',
  'ee',
  'oh',
  'Fcl_MTH_A',
  'Fcl_MTH_I',
  'Fcl_MTH_U',
  'Fcl_MTH_E',
  'Fcl_MTH_O',
  'jawOpen',
  'mouthFunnel',
  'mouthPucker',
];

/**
 * Shipped defaults: the five emotion presets are mutually exclusive, and a full
 * joy expression holds back the eye-close and mouth-open shapes it already
 * implies. Deliberately conservative — the clamps only bite once joy is past a
 * third of its range, and they ramp rather than snap.
 */
export const DEFAULT_BLENDSHAPE_LIMITS: BlendshapeLimitsConfig = {
  enabled: true,
  groups: [
    {
      id: 'emotions',
      label: 'Emotions',
      enabled: true,
      mode: 'suppress',
      strength: 1,
      members: [
        { id: 'joy', label: 'Joy / Happy', patterns: JOY_PATTERNS },
        { id: 'angry', label: 'Angry', patterns: ANGRY_PATTERNS },
        {
          id: 'sad',
          label: 'Sad / Sorrow',
          patterns: SAD_PATTERNS,
        },
        {
          id: 'relaxed',
          label: 'Relaxed / Fun',
          patterns: RELAXED_PATTERNS,
        },
        {
          id: 'surprised',
          label: 'Surprised',
          patterns: SURPRISED_PATTERNS,
        },
      ],
    },
  ],
  overlap: { enabled: true, strength: 1 },
  clamps: [
    {
      id: 'joy-eyes',
      label: 'Joy limits eye close',
      enabled: true,
      when: JOY_PATTERNS,
      threshold: 0.3,
      ramp: true,
      targets: [
        'blink',
        'blinkLeft',
        'blinkRight',
        'Blink_L',
        'Blink_R',
        'Fcl_EYE_Close',
        'Fcl_EYE_Close_L',
        'Fcl_EYE_Close_R',
      ],
      max: 0.5,
    },
    {
      id: 'joy-mouth',
      label: 'Joy limits mouth open',
      enabled: true,
      when: JOY_PATTERNS,
      threshold: 0.3,
      ramp: true,
      targets: [
        'aa',
        'ih',
        'ou',
        'ee',
        'oh',
        'a',
        'i',
        'u',
        'e',
        'o',
        'Fcl_MTH_A',
        'Fcl_MTH_I',
        'Fcl_MTH_U',
        'Fcl_MTH_E',
        'Fcl_MTH_O',
        'Fcl_MTH_Large',
        'jawOpen',
      ],
      max: 0.6,
    },
  ],
};

/** Deep clone of the shipped defaults, safe to hand to a config editor. */
export function defaultBlendshapeLimits(): BlendshapeLimitsConfig {
  return JSON.parse(
    JSON.stringify(DEFAULT_BLENDSHAPE_LIMITS)
  ) as BlendshapeLimitsConfig;
}

// ──────────────────────────────────────────────────────────────────────────────
// Name matching
// ──────────────────────────────────────────────────────────────────────────────

const _patternCache = new Map<string, RegExp>();

/** Compile a case-insensitive, fully anchored glob (`*` = any run of characters). */
function _toRegExp(pattern: string): RegExp {
  const cached = _patternCache.get(pattern);
  if (cached) return cached;
  const body = pattern
    .split('*')
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  const re = new RegExp(`^${body}$`, 'i');
  _patternCache.set(pattern, re);
  return re;
}

/** Does `name` match any of `patterns`? Case-insensitive, `*` wildcard. */
export function matchesAnyPattern(
  name: string,
  patterns: readonly string[] | undefined
): boolean {
  if (!patterns || patterns.length === 0) return false;
  for (const p of patterns) {
    if (typeof p !== 'string' || p.length === 0) continue;
    if (_toRegExp(p).test(name)) return true;
  }
  return false;
}

/** The subset of `names` matched by `patterns`, in `names` order. */
export function matchNames(
  names: readonly string[],
  patterns: readonly string[] | undefined
): string[] {
  if (!patterns || patterns.length === 0) return [];
  return names.filter((n) => matchesAnyPattern(n, patterns));
}

// ──────────────────────────────────────────────────────────────────────────────
// Rule engine
// ──────────────────────────────────────────────────────────────────────────────

function _clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function _num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/**
 * Apply an exclusive group in place over `out`.
 *
 * `values` (the pre-group frame) is not consulted — groups run in declaration
 * order and each sees the previous one's result, so overlapping groups compose
 * predictably.
 */
function _applyGroup(
  group: ExclusiveGroup,
  out: Record<string, number>,
  names: readonly string[]
): void {
  if (group.enabled === false) return;
  const members = Array.isArray(group.members) ? group.members : [];
  if (members.length < 2) return;

  const strength = _clamp01(_num(group.strength, 1));
  if (strength <= 0) return;

  // Resolve each member to the shapes it owns in this frame, and its weight
  // (the strongest of those shapes — a member is "as active as" its loudest spelling).
  const resolved = members.map((m) => {
    const owned = matchNames(names, m?.patterns);
    let weight = 0;
    for (const n of owned) weight = Math.max(weight, out[n] ?? 0);
    return { owned, weight };
  });

  const active = resolved.filter((r) => r.owned.length > 0 && r.weight > 0);
  if (active.length < 2) return; // nothing is competing

  if ((group.mode ?? 'suppress') === 'normalize') {
    const total = active.reduce((sum, r) => sum + r.weight, 0);
    if (total <= 1) return;
    // Interpolate between "leave alone" and "scale so the members sum to 1".
    const scale = 1 + strength * (1 / total - 1);
    for (const r of active)
      for (const n of r.owned) out[n] = _clamp01((out[n] ?? 0) * scale);
    return;
  }

  // suppress: strongest member wins, ties broken by declaration order.
  let winner = active[0];
  for (const r of active) if (r.weight > winner.weight) winner = r;

  const factor = _clamp01(1 - strength * _clamp01(winner.weight));
  if (factor >= 1) return;
  for (const r of active) {
    if (r === winner) continue;
    for (const n of r.owned) out[n] = _clamp01((out[n] ?? 0) * factor);
  }
}

/** How strongly a clamp rule bites right now, 0..1. */
function _clampActivation(
  rule: ClampRule,
  out: Record<string, number>,
  names: readonly string[]
): number {
  const drivers = Array.isArray(rule.when) ? rule.when : [];
  if (drivers.length === 0) return 1; // unconditional

  let driver = 0;
  for (const n of matchNames(names, drivers))
    driver = Math.max(driver, out[n] ?? 0);

  const threshold = _clamp01(_num(rule.threshold, 0));
  if (driver <= threshold) return 0;
  if (rule.ramp === false) return 1;
  if (threshold >= 1) return driver >= 1 ? 1 : 0;
  return _clamp01((driver - threshold) / (1 - threshold));
}

function _applyClamp(
  rule: ClampRule,
  out: Record<string, number>,
  names: readonly string[]
): void {
  if (rule.enabled === false) return;
  const targets = matchNames(names, rule.targets);
  if (targets.length === 0) return;

  const activation = _clampActivation(rule, out, names);
  if (activation <= 0) return;

  // Ease from the untouched range [0, 1] into the configured range.
  const max = _clamp01(_num(rule.max, 1));
  const min = _clamp01(_num(rule.min, 0));
  const maxEff = 1 + (max - 1) * activation;
  const minEff = Math.min(min * activation, maxEff);

  for (const n of targets) {
    const v = out[n] ?? 0;
    // The floor only applies when the rule sets one: a negative value is the
    // overlap rule's shift, which a default floor of 0 would undo.
    out[n] = minEff > 0 && v < minEff ? minEff : v > maxEff ? maxEff : v;
  }
}

/**
 * The emotion overlap rule in place over `out` (see `OverlapRule`): shifted
 * shapes lose the emotion's fitted share, every other non-emotion shape is
 * capped by what the active emotions already show of it.
 */
function _applyOverlap(
  rule: OverlapRule,
  model: ShapeModel,
  out: Record<string, number>,
  names: readonly string[]
): void {
  if (rule.enabled === false) return;
  const strength = _clamp01(_num(rule.strength, 1));
  if (strength <= 0) return;
  // An emotion's own strength scales its weight, so it holds back less
  // everywhere; a name two entries match belongs to the first.
  const emotions: Array<{ name: string; weight: number }> = [];
  const isEmotion = new Set<string>();
  for (const em of rule.emotions ?? DEFAULT_OVERLAP_EMOTIONS) {
    const own = _clamp01(_num(em.strength, 1));
    for (const n of matchNames(names, em.patterns ?? [])) {
      if (isEmotion.has(n)) continue;
      isEmotion.add(n);
      const weight = _clamp01(out[n] ?? 0) * own;
      if (weight > 0) emotions.push({ name: n, weight });
    }
  }
  if (emotions.length === 0) return;

  // Shifted shapes: those of the frame the fit knows, minus the emotions.
  const fit = model.fit;
  const shifted = fit
    ? matchNames(names, rule.shift ?? DEFAULT_SHIFT_PATTERNS).filter(
        (n) => !isEmotion.has(n) && fit.names.includes(n)
      )
    : [];
  const isShifted = new Set(shifted);

  if (fit && shifted.length > 0) {
    const shift = new Array<number>(shifted.length).fill(0);
    for (const e of emotions) {
      const c = _fitShapes(fit, e.name, shifted);
      if (c) for (let i = 0; i < c.length; i++) shift[i] += c[i] * e.weight;
    }
    const lowered: string[] = [];
    shifted.forEach((n, i) => {
      if (shift[i] <= 0) return;
      out[n] = (out[n] ?? 0) - strength * shift[i];
      lowered.push(n);
    });
    _expressionsToMorphs(fit, lowered, out);
  }

  for (const n of names) {
    if (isEmotion.has(n) || isShifted.has(n)) continue;
    const v = out[n] ?? 0;
    if (v <= 0) continue;
    let shown = 0;
    for (const e of emotions)
      shown += (model.overlap[e.name]?.[n] ?? 0) * e.weight;
    if (shown <= 0) continue;
    const cap = Math.max(0, 1 - strength * shown);
    if (v > cap) out[n] = cap;
  }
}

/** Fits per model, keyed by emotion and shifted-shape set. */
const _fitCache = new WeakMap<ShapeFit, Map<string, number[] | null>>();

/**
 * The non-negative mix of `shapes` closest to `emotion`'s movement, or null
 * when the model has no data for the emotion.
 */
function _fitShapes(
  fit: ShapeFit,
  emotion: string,
  shapes: readonly string[]
): number[] | null {
  let cache = _fitCache.get(fit);
  if (!cache) _fitCache.set(fit, (cache = new Map()));
  const key = `${emotion}\u0000${shapes.join('\u0000')}`;
  if (cache.has(key)) return cache.get(key)!;
  const e = fit.names.indexOf(emotion);
  let c: number[] | null = null;
  if (e >= 0) {
    const idx = shapes.map((n) => fit.names.indexOf(n));
    c = nnls(
      idx.map((i) => idx.map((j) => fit.gram[i][j])),
      idx.map((i) => fit.gram[i][e])
    );
  }
  cache.set(key, c);
  return c;
}

/**
 * Non-negative least squares from the normal equations (Lawson–Hanson):
 * the `x ≥ 0` minimising `|A x − b|²`, given `G = AᵀA` and `h = Aᵀb`.
 * Exported for tests.
 */
export function nnls(G: number[][], h: number[]): number[] {
  const n = h.length;
  const x = new Array<number>(n).fill(0);
  let scale = 0;
  for (let i = 0; i < n; i++) scale = Math.max(scale, Math.abs(G[i][i]));
  if (scale === 0) return x;
  const tol = 1e-10 * scale;
  const passive = new Set<number>();
  for (let iter = 0; iter < 3 * n + 10; iter++) {
    let best = -1;
    let bestW = tol;
    for (let i = 0; i < n; i++) {
      if (passive.has(i)) continue;
      let w = h[i];
      for (let j = 0; j < n; j++) w -= G[i][j] * x[j];
      if (w > bestW) {
        bestW = w;
        best = i;
      }
    }
    if (best < 0) break;
    passive.add(best);
    for (let inner = 0; inner < 3 * n + 10; inner++) {
      const p = [...passive];
      const z = _solve(
        p.map((i) => p.map((j) => G[i][j] + (i === j ? tol : 0))),
        p.map((i) => h[i])
      );
      if (z.every((v) => v > 0)) {
        x.fill(0);
        p.forEach((i, k) => (x[i] = z[k]));
        break;
      }
      // Step back towards z until the first passive coefficient hits 0.
      let alpha = Infinity;
      p.forEach((i, k) => {
        if (z[k] <= 0) alpha = Math.min(alpha, x[i] / (x[i] - z[k]));
      });
      p.forEach((i, k) => {
        x[i] += alpha * (z[k] - x[i]);
        if (x[i] <= tol) {
          x[i] = 0;
          passive.delete(i);
        }
      });
      if (passive.size === 0) break;
    }
  }
  return x;
}

/** Solve `A y = b` (small, symmetric positive) by Gaussian elimination. */
function _solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++)
      if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c] || 1e-300;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / d;
      if (f !== 0) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / (row[i] || 1e-300));
}

/**
 * Send the lowered expressions as their morphs: three-vrm clamps expression
 * weights to 0..1, a morph value it writes as given. The viewer writes a morph
 * named in the frame over what expressions put there, so each morph gets every
 * expression's share of it, not only the lowered one's.
 */
function _expressionsToMorphs(
  fit: ShapeFit,
  lowered: readonly string[],
  out: Record<string, number>
): void {
  const moved = lowered.filter((n) => (fit.binds[n]?.length ?? 0) > 0);
  if (moved.length === 0) return;
  const isMoved = new Set(moved);
  const morphs = new Map<string, number>();
  for (const n of moved)
    for (const [m] of fit.binds[n]) morphs.set(m, out[m] ?? 0);
  for (const [name, v] of Object.entries(out)) {
    const binds = fit.binds[name];
    if (!binds || v === 0) continue;
    for (const [m, w] of binds)
      if (morphs.has(m)) morphs.set(m, morphs.get(m)! + v * w);
  }
  for (const n of isMoved) out[n] = 0;
  for (const [m, v] of morphs) out[m] = v;
}

/**
 * Run the limit rules over a blendshape frame and return the corrected weights.
 *
 * Exclusive groups run first (in declaration order), then the emotion overlap
 * rule (only with the avatar's `model` data), then clamp rules — so the
 * overlap and a clamp's driver read the weight an emotion *ends up with* after
 * losing or winning its group, rather than the raw incoming value.
 *
 * Only shapes present in `values` are ever touched; a rule naming a shape the
 * model doesn't drive is a silent no-op. The input is never mutated.
 */
export function applyBlendshapeLimits(
  values: Readonly<Record<string, number>>,
  config: BlendshapeLimitsConfig | null | undefined,
  model?: ShapeModel | null
): Record<string, number> {
  const out: Record<string, number> = { ...values };
  if (!config || config.enabled === false) return out;

  const names = Object.keys(out);
  if (names.length === 0) return out;

  for (const group of config.groups ?? []) {
    if (group) _applyGroup(group, out, names);
  }
  if (model && config.overlap) _applyOverlap(config.overlap, model, out, names);
  for (const rule of config.clamps ?? []) {
    if (rule) _applyClamp(rule, out, names);
  }
  return out;
}

// ──────────────────────────────────────────────────────────────────────────────
// Tolerant parsing — behavior config is free-form JSON the user can hand-edit
// ──────────────────────────────────────────────────────────────────────────────

/**
 * The overlap rule's emotion entries. A bare name (how the list was saved
 * before emotions had their own strength) becomes an entry of its own.
 */
function _overlapEmotions(list: unknown[]): OverlapEmotion[] {
  const out: OverlapEmotion[] = [];
  list.forEach((e, i) => {
    if (typeof e === 'string') {
      out.push({ id: `emotion-${i}`, patterns: [e] });
      return;
    }
    if (!e || typeof e !== 'object') return;
    const r = e as Record<string, unknown>;
    out.push({
      id: typeof r.id === 'string' ? r.id : `emotion-${i}`,
      ...(typeof r.label === 'string' ? { label: r.label } : {}),
      patterns: _strArray(r.patterns),
      ...(typeof r.strength === 'number' ? { strength: r.strength } : {}),
    });
  });
  return out;
}

function _strArray(v: unknown): string[] {
  return Array.isArray(v)
    ? v.filter((s): s is string => typeof s === 'string')
    : [];
}

/**
 * Coerce arbitrary parsed JSON into a `BlendshapeLimitsConfig`, dropping
 * anything malformed. Never throws — a broken hand-edited config degrades to
 * "fewer rules", never to a crashed graph.
 */
export function normalizeBlendshapeLimits(
  raw: unknown
): BlendshapeLimitsConfig {
  const src = (raw ?? {}) as Record<string, unknown>;
  const groups: ExclusiveGroup[] = [];
  const clamps: ClampRule[] = [];

  if (Array.isArray(src.groups)) {
    for (const g of src.groups as Record<string, unknown>[]) {
      if (!g || typeof g !== 'object') continue;
      const members: ExclusiveMember[] = [];
      if (Array.isArray(g.members)) {
        for (const m of g.members as Record<string, unknown>[]) {
          if (!m || typeof m !== 'object') continue;
          const patterns = _strArray(m.patterns);
          if (patterns.length === 0) continue;
          members.push({
            id: typeof m.id === 'string' ? m.id : patterns[0],
            ...(typeof m.label === 'string' ? { label: m.label } : {}),
            patterns,
          });
        }
      }
      if (members.length === 0) continue;
      groups.push({
        id: typeof g.id === 'string' ? g.id : `group-${groups.length}`,
        ...(typeof g.label === 'string' ? { label: g.label } : {}),
        ...(typeof g.enabled === 'boolean' ? { enabled: g.enabled } : {}),
        ...(g.mode === 'normalize' || g.mode === 'suppress'
          ? { mode: g.mode }
          : {}),
        ...(typeof g.strength === 'number' ? { strength: g.strength } : {}),
        members,
      });
    }
  }

  if (Array.isArray(src.clamps)) {
    for (const c of src.clamps as Record<string, unknown>[]) {
      if (!c || typeof c !== 'object') continue;
      const targets = _strArray(c.targets);
      if (targets.length === 0) continue;
      clamps.push({
        id: typeof c.id === 'string' ? c.id : `clamp-${clamps.length}`,
        ...(typeof c.label === 'string' ? { label: c.label } : {}),
        ...(typeof c.enabled === 'boolean' ? { enabled: c.enabled } : {}),
        ...(Array.isArray(c.when) ? { when: _strArray(c.when) } : {}),
        ...(typeof c.threshold === 'number' ? { threshold: c.threshold } : {}),
        ...(typeof c.ramp === 'boolean' ? { ramp: c.ramp } : {}),
        targets,
        ...(typeof c.min === 'number' ? { min: c.min } : {}),
        ...(typeof c.max === 'number' ? { max: c.max } : {}),
      });
    }
  }

  // Emotion overlap: on unless switched off — configs saved before the rule
  // existed get it too.
  const o = (
    src.overlap && typeof src.overlap === 'object' ? src.overlap : {}
  ) as Record<string, unknown>;
  const overlap: OverlapRule = {
    enabled: o.enabled !== false,
    ...(typeof o.strength === 'number' ? { strength: o.strength } : {}),
    ...(Array.isArray(o.emotions)
      ? { emotions: _overlapEmotions(o.emotions) }
      : {}),
    ...(Array.isArray(o.shift) ? { shift: _strArray(o.shift) } : {}),
  };

  return {
    enabled: src.enabled !== false,
    groups,
    overlap,
    clamps,
  };
}

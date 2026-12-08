/**
 * emotionDetection.test.ts — the calibrated emotion detection maths, on
 * synthetic faces: a neutral, emotions as offsets on a few channels, speech as
 * random movement of the mouth channels, and a little noise on everything.
 */

import { describe, it, expect } from 'vitest';
import {
  EMOTION_CHANNELS,
  defaultEmotions,
  eigenSymmetric,
  emotionHoldInit,
  emotionHoldStep,
  emotionOverrides,
  emotionStrengths,
  fitEmotionModel,
  normalizeEmotionProfileDoc,
  normalizeEmotions,
  EMOTION_CAPTURE_MAX_FRAMES,
  EMOTION_PROFILE_MAX_CAPTURES,
  quantizeFrame,
  solveSpd,
  thinFrames,
  toFaceVector,
  relativeUnfamiliarity,
  unfamiliarityOf,
  type EmotionCapture,
  type EmotionProfile,
} from '../src/emotionDetection.js';

const D = EMOTION_CHANNELS.length;
const ch = (name: string) => {
  const i = EMOTION_CHANNELS.indexOf(name);
  if (i < 0) throw new Error(`no channel ${name}`);
  return i;
};

/** Deterministic pseudo-random numbers in [0, 1). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const NEUTRAL: Record<string, number> = {
  eyeBlinkLeft: 0.08,
  eyeBlinkRight: 0.08,
  mouthClose: 0.05,
  browDownLeft: 0.03,
  browDownRight: 0.03,
};
const EMOTIONS: Record<string, Record<string, number>> = {
  // Shares jawOpen with speech on purpose.
  happy: {
    mouthSmileLeft: 0.7,
    mouthSmileRight: 0.7,
    cheekSquintLeft: 0.3,
    jawOpen: 0.15,
  },
  angry: { browDownLeft: 0.6, browDownRight: 0.6, noseSneerLeft: 0.3 },
  surprised: { browInnerUp: 0.7, eyeWideLeft: 0.5, eyeWideRight: 0.5 },
};
const SPEECH = ['jawOpen', 'mouthFunnel', 'mouthPucker', 'mouthLowerDownLeft'];

function face(
  rand: () => number,
  emotion: string | null,
  amount = 1,
  talking = false,
  extra: Record<string, number> = {}
): number[] {
  const v = new Array<number>(D).fill(0);
  for (const [k, x] of Object.entries(NEUTRAL)) v[ch(k)] += x;
  if (emotion)
    for (const [k, x] of Object.entries(EMOTIONS[emotion]))
      v[ch(k)] += x * amount;
  if (talking) for (const k of SPEECH) v[ch(k)] += rand() * 0.5;
  for (const [k, x] of Object.entries(extra)) v[ch(k)] += x;
  for (let i = 0; i < D; i++) v[i] += (rand() - 0.5) * 0.02;
  return v;
}

function capture(
  rand: () => number,
  emotion: string | null,
  talking: boolean,
  n = 30
): EmotionCapture {
  return {
    emotion,
    talking,
    frames: Array.from({ length: n }, () => face(rand, emotion, 1, talking)),
  };
}

function profile(
  opts: { talking?: boolean; emotions?: string[] } = {}
): EmotionProfile {
  const rand = rng(7);
  const ids = opts.emotions ?? Object.keys(EMOTIONS);
  const captures = [capture(rand, null, false)];
  if (opts.talking !== false) captures.push(capture(rand, null, true));
  for (const id of ids) {
    captures.push(capture(rand, id, false));
    if (opts.talking !== false) captures.push(capture(rand, id, true));
  }
  return { version: 1, captures };
}

const IDS = Object.keys(EMOTIONS);
const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

describe('vectors', () => {
  it('toFaceVector reads the channels in order and zeroes what is missing or not finite', () => {
    const v = toFaceVector((name) =>
      name === 'jawOpen' ? 0.4 : name === 'cheekPuff' ? NaN : undefined
    );
    expect(v).toHaveLength(D);
    expect(v[ch('jawOpen')]).toBe(0.4);
    expect(v[ch('cheekPuff')]).toBe(0);
    expect(v[ch('browInnerUp')]).toBe(0);
  });

  it('quantizeFrame rounds to 3 decimals', () => {
    expect(quantizeFrame([0.12345, 0.9996, 0])).toEqual([0.123, 1, 0]);
  });

  it('thinFrames keeps at most the given number, evenly spread', () => {
    const frames = Array.from({ length: 10 }, (_, i) => [i]);
    expect(thinFrames(frames, 20)).toBe(frames);
    expect(thinFrames(frames, 5).map((f) => f[0])).toEqual([0, 2, 4, 6, 8]);
  });
});

describe('linear algebra', () => {
  it('solveSpd solves a symmetric positive definite system', () => {
    const A = [
      [4, 1, 0],
      [1, 3, 1],
      [0, 1, 2],
    ];
    const x = solveSpd(A, [1, 2, 3]);
    for (let i = 0; i < 3; i++)
      expect(A[i][0] * x[0] + A[i][1] * x[1] + A[i][2] * x[2]).toBeCloseTo(
        [1, 2, 3][i],
        9
      );
  });

  it('eigenSymmetric returns descending eigenvalues with unit eigenvectors', () => {
    const M = [
      [2, 1, 0],
      [1, 2, 0],
      [0, 0, 5],
    ];
    const { values, vectors } = eigenSymmetric(M);
    expect(values[0]).toBeCloseTo(5, 9);
    expect(values[1]).toBeCloseTo(3, 9);
    expect(values[2]).toBeCloseTo(1, 9);
    for (let k = 0; k < 3; k++) {
      const v = vectors[k];
      expect(Math.hypot(...v)).toBeCloseTo(1, 9);
      for (let i = 0; i < 3; i++)
        expect(M[i][0] * v[0] + M[i][1] * v[1] + M[i][2] * v[2]).toBeCloseTo(
          values[k] * v[i],
          8
        );
    }
  });
});

describe('fitEmotionModel', () => {
  it('needs a still neutral capture and a still emotion capture', () => {
    expect(fitEmotionModel(null, IDS)).toBeNull();
    expect(fitEmotionModel({ version: 1, captures: [] }, IDS)).toBeNull();
    const rand = rng(1);
    expect(
      fitEmotionModel(
        { version: 1, captures: [capture(rand, 'happy', false)] },
        IDS
      )
    ).toBeNull();
    expect(
      fitEmotionModel(
        { version: 1, captures: [capture(rand, null, false)] },
        IDS
      )
    ).toBeNull();
    expect(
      fitEmotionModel(
        {
          version: 1,
          captures: [capture(rand, null, false), capture(rand, 'happy', true)],
        },
        IDS
      )
    ).toBeNull();
  });

  it('ignores captures of unknown emotions and malformed frames', () => {
    const p = profile();
    p.captures.push({
      emotion: 'gone',
      talking: false,
      frames: [face(rng(3), 'angry')],
    });
    p.captures[0].frames.push([1, 2, 3], new Array(D).fill(NaN));
    const model = fitEmotionModel(p, IDS)!;
    expect(model.emotions).toEqual(IDS);
  });

  it('reads 0 on neutral, 1 on the emotion, about half on half the emotion', () => {
    const model = fitEmotionModel(profile(), IDS)!;
    const rand = rng(99);
    for (const [e, id] of IDS.entries()) {
      const at = (amount: number) =>
        avg(
          Array.from(
            { length: 40 },
            () => emotionStrengths(model, face(rand, id, amount), 0)[e]
          )
        );
      expect(at(1)).toBeGreaterThan(0.9);
      expect(at(1)).toBeLessThanOrEqual(1);
      expect(at(0.5)).toBeGreaterThan(0.4);
      expect(at(0.5)).toBeLessThan(0.6);
      expect(at(0)).toBeLessThan(0.05);
    }
  });

  it('does not read the other emotions', () => {
    const model = fitEmotionModel(profile(), IDS)!;
    const rand = rng(5);
    const s = emotionStrengths(model, face(rand, 'angry'));
    expect(s[IDS.indexOf('angry')]).toBeGreaterThan(0.85);
    expect(s[IDS.indexOf('happy')]).toBeLessThan(0.1);
    expect(s[IDS.indexOf('surprised')]).toBeLessThan(0.1);
    for (const r of model.report) expect(r.crosstalk).toBeLessThan(0.15);
  });

  it('with talking captures, speech on a neutral face does not read as an emotion', () => {
    const withTalking = fitEmotionModel(profile(), IDS)!;
    const without = fitEmotionModel(profile({ talking: false }), IDS)!;
    const rand = rng(11);
    const frames = Array.from({ length: 200 }, () => face(rand, null, 1, true));
    const peak = (m: typeof withTalking) =>
      Math.max(...frames.map((f) => Math.max(...emotionStrengths(m, f, 0))));
    expect(peak(withTalking)).toBeLessThan(0.15);
    // The smile shares jawOpen with speech: without talking captures it leaks.
    expect(peak(without)).toBeGreaterThan(peak(withTalking) * 2);
  });

  it('an emotion keeps most of its strength while talking, and reports it', () => {
    const model = fitEmotionModel(profile(), IDS)!;
    const rand = rng(13);
    const e = IDS.indexOf('happy');
    const s = avg(
      Array.from(
        { length: 100 },
        () => emotionStrengths(model, face(rand, 'happy', 1, true), 0)[e]
      )
    );
    expect(s).toBeGreaterThan(0.8);
    expect(model.report[e].talking).toBeGreaterThan(0.8);
    const still = fitEmotionModel(profile({ talking: false }), IDS)!;
    expect(still.report[e].talking).toBeUndefined();
  });

  it('leaves out an emotion that looks like neutral, and one without a still capture', () => {
    const rand = rng(17);
    const p: EmotionProfile = {
      version: 1,
      captures: [
        capture(rand, null, false),
        capture(rand, 'happy', false),
        {
          emotion: 'blank',
          talking: false,
          frames: capture(rand, null, false).frames,
        },
        capture(rand, 'angry', true),
      ],
    };
    const model = fitEmotionModel(p, ['happy', 'blank', 'angry', 'happy'])!;
    expect(model.emotions).toEqual(['happy']);
    expect(model.report).toHaveLength(1);
  });

  it('returns null when no emotion is separable from neutral', () => {
    const rand = rng(19);
    const same = [0.1, ...new Array(D - 1).fill(0)];
    expect(
      fitEmotionModel(
        {
          version: 1,
          captures: [
            { emotion: null, talking: false, frames: [same, same] },
            { emotion: 'happy', talking: false, frames: [same, same] },
          ],
        },
        ['happy']
      )
    ).toBeNull();
    expect(rand()).toBeGreaterThanOrEqual(0);
  });
});

describe('unfamiliarityOf', () => {
  it('is small for calibrated states and what lies between them, large for a shape never seen', () => {
    const model = fitEmotionModel(profile(), IDS)!;
    const rand = rng(23);
    expect(model.calibrationUnfamiliarity).toBeLessThan(0.15);
    expect(unfamiliarityOf(model, face(rand, null))).toBeLessThan(0.15);
    expect(unfamiliarityOf(model, face(rand, 'happy', 0.5))).toBeLessThan(0.15);
    expect(unfamiliarityOf(model, face(rand, 'angry', 1, true))).toBeLessThan(
      0.15
    );
    expect(
      unfamiliarityOf(
        model,
        face(rand, null, 1, false, { cheekPuff: 0.8, tongueOut: 0.6 })
      )
    ).toBeGreaterThan(0.8);
  });
});

describe('relativeUnfamiliarity', () => {
  it('is about 1 or less for calibrated states and far above for a shape never seen', () => {
    const model = fitEmotionModel(profile(), IDS)!;
    const rand = rng(31);
    expect(relativeUnfamiliarity(model, face(rand, 'happy', 0.5))).toBeLessThan(
      2
    );
    expect(
      relativeUnfamiliarity(
        model,
        face(rand, null, 1, false, { cheekPuff: 0.8, tongueOut: 0.6 })
      )
    ).toBeGreaterThan(6);
  });
});

describe('emotionStrengths', () => {
  it('applies the deadzone and clamps to 0..1', () => {
    const model = fitEmotionModel(profile(), IDS)!;
    const rand = rng(29);
    const e = IDS.indexOf('surprised');
    expect(emotionStrengths(model, face(rand, 'surprised', 0.08))[e]).toBe(0);
    expect(emotionStrengths(model, face(rand, 'surprised', 2))[e]).toBe(1);
    const half = emotionStrengths(model, face(rand, 'surprised', 0.55))[e];
    expect(half).toBeGreaterThan(0.4);
    expect(half).toBeLessThan(0.6);
  });
});

describe('emotionHoldStep', () => {
  const frame = (strengths: number[], at: number, unfamiliarity = 0) => ({
    strengths,
    unfamiliarity,
    at,
  });

  it('follows the measurement, rising faster than falling', () => {
    let s = emotionHoldInit(1, 0);
    s = emotionHoldStep(s, frame([1], 80), 80);
    const rise = s.out[0];
    expect(rise).toBeGreaterThan(0.6);
    expect(s.holding).toBe(false);
    for (let t = 100; t <= 1000; t += 20)
      s = emotionHoldStep(s, frame([1], t), t);
    expect(s.out[0]).toBeGreaterThan(0.99);
    s = emotionHoldStep(s, frame([0], 1080), 1080);
    expect(1 - s.out[0]).toBeLessThan(rise);
  });

  it('holds the last familiar strengths while the face is unfamiliar, then fades', () => {
    let s = emotionHoldInit(1, 0);
    for (let t = 20; t <= 1000; t += 20)
      s = emotionHoldStep(s, frame([0.8], t), t);
    expect(s.out[0]).toBeCloseTo(0.8, 2);
    // Unfamiliar frames claim a different strength; it is not taken.
    for (let t = 1020; t <= 1900; t += 20)
      s = emotionHoldStep(s, frame([0.1], t, 9), t);
    expect(s.holding).toBe(true);
    expect(s.out[0]).toBeCloseTo(0.8, 2);
    for (let t = 1920; t <= 4000; t += 20)
      s = emotionHoldStep(s, frame([0.1], t, 9), t);
    expect(s.out[0]).toBeLessThan(0.01);
  });

  it('leaves a hold only below the lower threshold', () => {
    let s = emotionHoldInit(1, 0);
    s = emotionHoldStep(s, frame([1], 10, 2.5), 10);
    expect(s.holding).toBe(false);
    s = emotionHoldStep(s, frame([1], 20, 3.5), 20);
    expect(s.holding).toBe(true);
    s = emotionHoldStep(s, frame([1], 30, 2.5), 30);
    expect(s.holding).toBe(true);
    s = emotionHoldStep(s, frame([1], 40, 1.5), 40);
    expect(s.holding).toBe(false);
  });

  it('treats a missing or stale frame as a lost face', () => {
    let s = emotionHoldInit(2, 0);
    s = emotionHoldStep(s, null, 10);
    expect(s.holding).toBe(true);
    expect(s.out).toEqual([0, 0]);
    s = emotionHoldStep(s, frame([1, 0], 20), 20);
    expect(s.holding).toBe(false);
    for (let t = 40; t <= 400; t += 20)
      s = emotionHoldStep(s, frame([1, 0], 400), t);
    s = emotionHoldStep(s, frame([1, 0], 400), 900);
    expect(s.holding).toBe(true);
    expect(s.out[0]).toBeGreaterThan(0.9);
    s = emotionHoldStep(s, frame([1, 0], 400), 3000);
    s = emotionHoldStep(s, frame([1, 0], 400), 5000);
    expect(s.out[0]).toBeLessThan(0.01);
  });

  it('honours custom options, including instant smoothing', () => {
    let s = emotionHoldInit(1, 0);
    s = emotionHoldStep(s, frame([1], 5, 0.2), 5, {
      enter: 0.1,
      leave: 0.05,
      staleMs: 50,
      holdMs: 10,
      attackMs: 0,
      releaseMs: 0,
    });
    expect(s.holding).toBe(true);
    expect(s.out[0]).toBe(0);
    s = emotionHoldStep(s, frame([1], 6, 0.01), 6, { enter: 0.1, attackMs: 0 });
    expect(s.out[0]).toBe(1);
    // A frame with the wrong number of strengths is not taken.
    s = emotionHoldStep(s, frame([0, 0], 7), 7, { releaseMs: 0 });
    expect(s.out[0]).toBe(1);
    // Time running backwards does not move the output.
    s = emotionHoldStep(s, frame([0], 8), 2);
    expect(s.out[0]).toBe(1);
  });
});

describe('emotionOverrides', () => {
  it('pre-fills the five VRM presets', () => {
    expect(defaultEmotions().map((e) => e.id)).toEqual([
      'happy',
      'angry',
      'sad',
      'relaxed',
      'surprised',
    ]);
    expect(defaultEmotions()[0]).toEqual({
      id: 'happy',
      label: 'Happy',
      targets: [{ key: 'happy', weight: 1 }],
    });
  });

  it('writes the targets of enabled, modelled emotions only', () => {
    const model = fitEmotionModel(
      profile({ emotions: ['happy', 'angry'] }),
      IDS
    )!;
    expect(model.emotions).toEqual(['happy', 'angry']);
    const out = emotionOverrides(
      [
        {
          id: 'happy',
          targets: [
            { key: 'happy' },
            { key: 'Fcl_ALL_Joy', weight: 0.5 },
            { key: '' },
          ],
        },
        { id: 'angry', enabled: false, targets: [{ key: 'angry' }] },
        { id: 'surprised', targets: [{ key: 'surprised' }] },
        { id: 'smug', targets: [{ key: 'happy', weight: 3 }] },
      ],
      model.emotions,
      [0.6, 0.9]
    );
    expect([...out.keys()].sort()).toEqual(['Fcl_ALL_Joy', 'happy']);
    expect(out.get('happy')).toBeCloseTo(0.6);
    expect(out.get('Fcl_ALL_Joy')).toBeCloseTo(0.3);
  });

  it('takes the highest value when emotions share a key, clamped to 1', () => {
    const model = fitEmotionModel(
      profile({ emotions: ['happy', 'angry'] }),
      IDS
    )!;
    const out = emotionOverrides(
      [
        { id: 'happy', targets: [{ key: 'mouth', weight: 0.5 }] },
        { id: 'angry', targets: [{ key: 'mouth', weight: 2 }] },
      ],
      model.emotions,
      [1, 0.9]
    );
    expect(out.get('mouth')).toBe(1);
    expect(
      emotionOverrides(
        [{ id: 'happy', targets: [{ key: 'k' }] }],
        model.emotions,
        []
      ).get('k')
    ).toBe(0);
  });
});

describe('normalizeEmotionProfileDoc', () => {
  const f = (v: number) => new Array<number>(D).fill(v);

  it('refuses a document without an id or a project', () => {
    expect(() => normalizeEmotionProfileDoc(null)).toThrow();
    expect(() => normalizeEmotionProfileDoc({ id: 'p' })).toThrow();
    expect(() => normalizeEmotionProfileDoc({ projectId: 'x' })).toThrow();
  });

  it('keeps well-formed captures, one per state, thinned and rounded', () => {
    const many = Array.from({ length: 100 }, (_, i) => f(i / 1000 + 0.00049));
    const doc = normalizeEmotionProfileDoc({
      id: 'p',
      projectId: 'x',
      name: 7,
      source: 'vmc_receiver',
      createdAt: '2026-12-08',
      captures: [
        { emotion: null, talking: false, frames: many },
        { emotion: '', talking: 'yes', frames: [f(1)] },
        { emotion: 'happy', talking: true, frames: [f(0.5), [1], 'x'] },
        { emotion: 'happy', talking: true, frames: [f(0.9)] },
        { emotion: 'sad', frames: 'nope' },
        null,
      ],
    });
    expect(doc.name).toBe('');
    expect(doc.source).toBe('vmc_receiver');
    expect(doc.createdAt).toBe('2026-12-08');
    expect(
      doc.captures.map((c) => [c.emotion, c.talking, c.frames.length])
    ).toEqual([
      [null, false, EMOTION_CAPTURE_MAX_FRAMES],
      ['happy', true, 1],
    ]);
    expect(doc.captures[0].frames[0][0]).toBe(0);
    expect(doc.captures[0].frames[1][0]).toBe(0.002);
  });

  it('caps the number of captures and tolerates missing fields', () => {
    const captures = Array.from(
      { length: EMOTION_PROFILE_MAX_CAPTURES + 5 },
      (_, i) => ({
        emotion: `e${i}`,
        talking: false,
        frames: [f(0.1)],
      })
    );
    const doc = normalizeEmotionProfileDoc({
      id: 'p',
      projectId: 'x',
      captures,
    });
    expect(doc.captures).toHaveLength(EMOTION_PROFILE_MAX_CAPTURES);
    expect(doc.source).toBe('');
    expect(doc.createdAt).toBeUndefined();
    expect(
      normalizeEmotionProfileDoc({ id: 'p', projectId: 'x' }).captures
    ).toEqual([]);
  });
});

describe('normalizeEmotions', () => {
  it('keeps well-formed entries with unique ids and usable targets', () => {
    expect(normalizeEmotions(null)).toEqual([]);
    expect(
      normalizeEmotions([
        {
          id: 'happy',
          label: 'Happy',
          targets: [
            { key: 'happy' },
            { key: '' },
            null,
            { key: 'joy', weight: 0.5 },
            { key: 'x', weight: NaN },
          ],
        },
        { id: 'happy', targets: [] },
        { id: '', targets: [] },
        null,
        { id: 'sad', enabled: false, label: 3, targets: 'no' },
      ])
    ).toEqual([
      {
        id: 'happy',
        label: 'Happy',
        targets: [
          { key: 'happy', weight: 1 },
          { key: 'joy', weight: 0.5 },
          { key: 'x', weight: 1 },
        ],
      },
      { id: 'sad', enabled: false, targets: [] },
    ]);
  });
});

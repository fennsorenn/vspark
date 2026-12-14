import { describe, expect, it } from 'vitest';
import {
  POSE_WAIT,
  SETTLE_SECONDS,
  SETTLE_STEP,
  SpringSettler,
  isJump,
  settleSpringBones,
} from '../src/components/editor/springSettle';

const at = (x: number, y = 0, z = 0) => ({ x, y, z });

function fakeBones() {
  const calls: (number | 'reset')[] = [];
  return {
    calls,
    reset: () => void calls.push('reset'),
    update: (d: number) => void calls.push(d),
  };
}

describe('settleSpringBones', () => {
  it('runs the settle time in fixed steps', () => {
    const b = fakeBones();
    settleSpringBones(b);
    expect(b.calls).toHaveLength(Math.round(SETTLE_SECONDS / SETTLE_STEP));
    expect(new Set(b.calls)).toEqual(new Set([SETTLE_STEP]));
  });

  it('resets the joints first when asked', () => {
    const b = fakeBones();
    settleSpringBones(b, { reset: true, seconds: SETTLE_STEP * 3 });
    expect(b.calls).toEqual(['reset', SETTLE_STEP, SETTLE_STEP, SETTLE_STEP]);
  });
});

describe('isJump', () => {
  it('is a jump only beyond the threshold', () => {
    expect(isJump(null, at(10))).toBe(false);
    expect(isJump(at(0), at(0.3))).toBe(false);
    expect(isJump(at(0), at(0, 0, 2))).toBe(true);
  });
});

describe('SpringSettler', () => {
  const dt = 1 / 60;

  it('settles on the first frame after a load, then updates normally', () => {
    const s = new SpringSettler();
    s.loaded();
    expect(s.next(at(0), true, dt)).toEqual({ reset: false });
    expect(s.next(at(0), true, dt)).toBeNull();
  });

  it('settles again when the first pose source takes over soon after load', () => {
    const s = new SpringSettler();
    s.loaded();
    expect(s.next(at(0), false, dt)).toEqual({ reset: false });
    expect(s.next(at(0), false, dt)).toBeNull();
    expect(s.next(at(0), true, dt)).toEqual({ reset: false });
    expect(s.next(at(0), true, dt)).toBeNull();
  });

  it('does not snap when tracking starts long after the load', () => {
    const s = new SpringSettler();
    s.loaded();
    s.next(at(0), false, dt);
    s.next(at(0), false, POSE_WAIT + 1);
    expect(s.next(at(0), true, dt)).toBeNull();
  });

  it('settles with a reset after a jump, not on the frame after a load', () => {
    const s = new SpringSettler();
    s.loaded();
    s.next(at(0), true, dt);
    expect(s.next(at(5), true, dt)).toEqual({ reset: true });
    expect(s.next(at(5.01), true, dt)).toBeNull();
    s.loaded(); // a new model at a new place is not a jump
    expect(s.next(at(-20), true, dt)).toEqual({ reset: false });
  });

  it('settles once on the frame after a resume from rest', () => {
    const s = new SpringSettler();
    s.loaded();
    s.next(at(0), true, dt);
    s.resumed();
    // The resume frame's delta spans the whole rest: settle instead.
    expect(s.next(at(0.1), true, 30)).toEqual({ reset: false });
    expect(s.next(at(0.1), true, dt)).toBeNull();
  });

  it('a resume after the avatar moved far settles with a reset, once', () => {
    const s = new SpringSettler();
    s.loaded();
    s.next(at(0), true, dt);
    s.resumed();
    expect(s.next(at(4), true, 30)).toEqual({ reset: true });
    expect(s.next(at(4), true, dt)).toBeNull();
  });

  it('a resume before the first frame leaves the load settle in charge', () => {
    const s = new SpringSettler();
    s.loaded();
    s.resumed();
    expect(s.next(at(0), true, dt)).toEqual({ reset: false });
    expect(s.next(at(0), true, dt)).toBeNull();
  });
});

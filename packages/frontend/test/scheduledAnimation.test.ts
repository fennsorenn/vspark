/**
 * scheduledAnimation.test.ts — which clip an avatar's timeline plays at a
 * time, including a repeating queue (api_controller loopMode 'queue'): every
 * entry carries one cycle, and its current pass is placed by
 * (now - cycleStart) mod cycleMs, with no timer rewriting the timeline.
 */
import { describe, it, expect } from 'vitest';
import {
  resolveAvatarAnimation,
  resolveScheduledAnimation,
  scheduledOccurrence,
} from '../src/scheduledAnimation';
import type {
  AnimationClipMeta,
  ScheduledAnimation,
} from '../src/store/editorTypes';
import { asDoc } from '../../shared/test/helpers/docs';

const T0 = 1_700_000_000_000;
const clip = (id: string, duration: number): AnimationClipMeta => ({
  id,
  sourceFilePath: `/uploads/${id}.fbx`,
  duration,
});
const CLIPS = { a: clip('a', 2), b: clip('b', 1.5) };

/** A two-clip queue starting at `start`, as the api_controller writes it. */
function queue(
  start: number,
  mode: 'none' | 'last' | 'queue'
): ScheduledAnimation[] {
  const cycle =
    mode === 'queue'
      ? { cycleStart: start, cycleMs: 3500 }
      : { cycleStart: null, cycleMs: null };
  return [
    {
      id: 'e1',
      avatarNodeId: 'av',
      clipId: 'a',
      startEpoch: start,
      speed: 1,
      loop: false,
      ...cycle,
    },
    {
      id: 'e2',
      avatarNodeId: 'av',
      clipId: 'b',
      startEpoch: start + 2000,
      speed: 1,
      loop: mode === 'last',
      ...cycle,
    },
  ].map((e) => asDoc('scheduled_animation', e));
}

describe('scheduledOccurrence', () => {
  const e = {
    startEpoch: T0 + 2000,
    cycleStart: T0,
    cycleMs: 3500,
  };

  it('has not started before its first start', () => {
    expect(scheduledOccurrence(e, T0 + 1999)).toEqual({
      start: null,
      next: T0 + 2000,
    });
  });

  it('starts at its offset in every pass', () => {
    expect(scheduledOccurrence(e, T0 + 2000)).toEqual({
      start: T0 + 2000,
      next: T0 + 5500,
    });
    // Second pass, before this entry's offset: still the first pass's start.
    expect(scheduledOccurrence(e, T0 + 3600).start).toBe(T0 + 2000);
    // Second pass, at its offset.
    expect(scheduledOccurrence(e, T0 + 5500)).toEqual({
      start: T0 + 5500,
      next: T0 + 9000,
    });
    // Many passes later.
    expect(scheduledOccurrence(e, T0 + 100 * 3500 + 2100).start).toBe(
      T0 + 100 * 3500 + 2000
    );
  });

  it('without a cycle starts once', () => {
    const once = { startEpoch: T0, cycleStart: null, cycleMs: null };
    expect(scheduledOccurrence(once, T0 + 99_999)).toEqual({
      start: T0,
      next: null,
    });
    // A cycle with no length counts as none.
    expect(
      scheduledOccurrence(
        { startEpoch: T0, cycleStart: T0, cycleMs: 0 },
        T0 + 5
      )
    ).toEqual({ start: T0, next: null });
    // Docs from before migration 070 have no cycle fields at all.
    expect(scheduledOccurrence({ startEpoch: T0 }, T0 + 5)).toEqual({
      start: T0,
      next: null,
    });
  });
});

describe('resolveScheduledAnimation — loopMode queue', () => {
  const sched = queue(T0, 'queue');
  const at = (now: number) =>
    resolveScheduledAnimation('av', sched, CLIPS, now);

  it('plays the list in order in the first pass', () => {
    const r1 = at(T0 + 500);
    expect(r1.url).toBe('/uploads/a.fbx');
    expect(r1.layer).toEqual({ startEpoch: T0, speed: 1, loop: false });
    expect(r1.endsAtMs).toBe(T0 + 2000);
    expect(r1.nextStartMs).toBe(T0 + 2000);
    const r2 = at(T0 + 2500);
    expect(r2.url).toBe('/uploads/b.fbx');
    expect(r2.endsAtMs).toBe(T0 + 3500);
  });

  it('wraps to the first clip after the last one', () => {
    const r = at(T0 + 3500);
    expect(r.url).toBe('/uploads/a.fbx');
    expect(r.layer?.startEpoch).toBe(T0 + 3500);
    expect(r.endsAtMs).toBe(T0 + 5500);
    // Later passes too, with the playhead anchored to this pass.
    const late = at(T0 + 10 * 3500 + 2600);
    expect(late.url).toBe('/uploads/b.fbx');
    expect(late.layer?.startEpoch).toBe(T0 + 10 * 3500 + 2000);
  });

  it('always has a next change, so the tab re-resolves at the wrap', () => {
    const r = at(T0 + 3000);
    expect(r.endsAtMs).toBe(T0 + 3500);
    expect(r.nextStartMs).toBe(T0 + 3500);
  });

  it('is the same on a tab whose clock runs ahead, once the entries are translated', () => {
    // The mesh moves startEpoch and cycleStart (both clock fields) onto the
    // reader's clock by the same offset; the reader's now is offset too.
    const SKEW = 7000;
    const skewed = queue(T0 + SKEW, 'queue');
    for (const t of [500, 2500, 3500, 9100]) {
      const here = at(T0 + t);
      const there = resolveScheduledAnimation(
        'av',
        skewed,
        CLIPS,
        T0 + SKEW + t
      );
      expect(there.url).toBe(here.url);
      expect(there.layer!.startEpoch - SKEW).toBe(here.layer!.startEpoch);
    }
  });

  it('resolveAvatarAnimation follows the same passes over the idle', () => {
    const idle = { url: '/uploads/idle.fbx', speed: 1 };
    const r = resolveAvatarAnimation('av', idle, sched, CLIPS, T0 + 4000);
    expect(r.url).toBe('/uploads/a.fbx');
    expect(r.layer?.startEpoch).toBe(T0 + 3500);
    expect(r.msUntilNext).toBe(1500);
  });
});

describe('resolveScheduledAnimation — other modes unchanged', () => {
  it("'none' plays the list once and then nothing", () => {
    const sched = queue(T0, 'none');
    expect(resolveScheduledAnimation('av', sched, CLIPS, T0 + 2500).url).toBe(
      '/uploads/b.fbx'
    );
    const after = resolveScheduledAnimation('av', sched, CLIPS, T0 + 3500);
    expect(after.url).toBeNull();
    expect(after.nextStartMs).toBeNull();
  });

  it("'last' keeps looping the final clip", () => {
    const sched = queue(T0, 'last');
    const r = resolveScheduledAnimation('av', sched, CLIPS, T0 + 60_000);
    expect(r.url).toBe('/uploads/b.fbx');
    expect(r.layer).toEqual({ startEpoch: T0 + 2000, speed: 1, loop: true });
    expect(r.endsAtMs).toBeNull();
  });

  it('falls back to the idle loop when nothing is scheduled', () => {
    const r = resolveAvatarAnimation(
      'av',
      { url: '/uploads/idle.fbx', speed: 1 },
      [],
      CLIPS,
      T0
    );
    expect(r.url).toBe('/uploads/idle.fbx');
    expect(r.layer).toEqual({ startEpoch: 0, speed: 1, loop: true });
  });
});

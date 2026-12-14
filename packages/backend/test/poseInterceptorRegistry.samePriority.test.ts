/**
 * Two pose interceptors with the same priority both run. The chain used to
 * advance to "the first entry with a LOWER priority", so the second of two
 * equal-priority interceptors (two Manual Calibration behaviors on one avatar)
 * was skipped and its edits never reached the avatar.
 */
import { describe, it, expect } from 'vitest';
import { poseInterceptorRegistry } from '../src/signal/pose_interceptor_registry.js';
import { blendshapeInterceptorRegistry } from '../src/signal/blendshape_interceptor_registry.js';

describe('interceptor chains', () => {
  it('run every pose interceptor of equal priority, in order', () => {
    const ran: string[] = [];
    const node = 'n-same-prio';
    const mk = (name: string, prio: number) =>
      poseInterceptorRegistry.register(node, {
        priority: prio,
        fire: (id, pose, p) => {
          ran.push(name);
          poseInterceptorRegistry.advance(id, p, pose, () => ran.push('out'));
        },
      });
    const offs = [mk('a', 5), mk('b', 5), mk('c', 2)];
    expect(poseInterceptorRegistry.start(node, {} as never)).toBe(true);
    expect(ran).toEqual(['a', 'b', 'c', 'out']);
    offs.forEach((off) => off());
  });

  it('run every blendshape interceptor of equal priority', () => {
    const ran: string[] = [];
    const node = 'n-same-prio-bs';
    const mk = (name: string) =>
      blendshapeInterceptorRegistry.register(node, {
        priority: 3,
        fire: (id, bs, p) => {
          ran.push(name);
          blendshapeInterceptorRegistry.advance(id, p, bs, () =>
            ran.push('out')
          );
        },
      });
    const offs = [mk('a'), mk('b')];
    blendshapeInterceptorRegistry.start(node, {} as never);
    expect(ran).toEqual(['a', 'b', 'out']);
    offs.forEach((off) => off());
  });
});

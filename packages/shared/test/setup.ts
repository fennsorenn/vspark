/**
 * Every document the mesh hands out carries the ref of its parent in a symbol
 * slot (`parentOf`, @fennsorenn/mesh), which `toEqual` compares. A test that
 * means to check it puts it on the expected object too (`withParent`, or
 * `asDoc` in helpers/docs.ts); one that compares with a plain literal checks the
 * fields alone.
 */
import { expect } from 'vitest';

const PARENT = Symbol.for('mesh.parent');
const has = (x: unknown): x is object =>
  typeof x === 'object' && x !== null && Object.hasOwn(x, PARENT);

expect.addEqualityTesters([
  function (
    this: { equals: (a: unknown, b: unknown, t?: unknown[]) => boolean },
    a: unknown,
    b: unknown,
    testers: unknown[]
  ) {
    if (has(a) === has(b) || typeof a !== 'object' || typeof b !== 'object')
      return undefined;
    const bare = (x: unknown): unknown => {
      if (!has(x)) return x;
      const out = Object.assign(Object.create(Object.getPrototypeOf(x)), x);
      delete out[PARENT];
      return out;
    };
    return this.equals(bare(a), bare(b), testers);
  } as never,
]);

/**
 * The order keys migrations 037 and 052 write: frozen here, so that a migration
 * keeps doing what it did whatever becomes of the app's order keys.
 */

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BASE = DIGITS.length; // 62
const di = (c: string): number => DIGITS.indexOf(c);

/** Digit string strictly between fractions `a` and `b` (base-62, as `0.<digits>`).
 *  `a === null` ⇒ lower bound 0; `b === null` ⇒ upper bound 1 ("top"). */
function midpoint(a: string | null, b: string | null): string {
  let result = '';
  let i = 0;
  let bTop = b === null;
  for (;;) {
    const ad = a !== null && i < a.length ? di(a[i]) : 0; // a padded with 0
    const bd = bTop ? BASE : b !== null && i < b.length ? di(b[i]) : 0;
    if (ad === bd) {
      // shared digit — copy and descend
      result += DIGITS[ad];
      i += 1;
      continue;
    }
    if (bd - ad > 1) {
      // room between the digits — place the middle one and stop
      return result + DIGITS[Math.floor((ad + bd) / 2)];
    }
    // adjacent digits (bd === ad + 1): keep a's digit; from here the upper bound
    // is "top", so the next non-max digit of a yields a gap to split.
    result += DIGITS[ad];
    bTop = true;
    i += 1;
  }
}

/** A key strictly between `a` and `b` (lexicographically). `null` = open end.
 *  Throws if `a >= b`. The result never ends in `'0'`. */
function keyBetween(a: string | null, b: string | null): string {
  if (a !== null && b !== null && a >= b)
    throw new Error(`keyBetween: keys disordered ('${a}' >= '${b}')`);
  return midpoint(a, b);
}

/** n evenly-spread keys for seeding an initial ordered list. */
export function keysBetween(
  a: string | null,
  b: string | null,
  n: number
): string[] {
  if (n <= 0) return [];
  if (n === 1) return [keyBetween(a, b)];
  // bisect recursively so all n keys are distinct and ordered
  const mid = keyBetween(a, b);
  const left = Math.floor((n - 1) / 2);
  return [
    ...keysBetween(a, mid, left),
    mid,
    ...keysBetween(mid, b, n - 1 - left),
  ];
}

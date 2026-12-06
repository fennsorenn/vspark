/**
 * `${field}` text templating shared by the nodes that render user-written
 * messages (`overlive_send_chat`, `text_format`).
 *
 * A placeholder is `${name}` where `name` is one or more word characters
 * (`[A-Za-z0-9_]`), optionally followed by `.key` segments that read into a
 * record (`${payload.song}`). Each one is replaced with
 * `String(lookup(name))`; a lookup that yields `null` or `undefined` renders
 * as the empty string. Anything that is not a well-formed
 * placeholder is left as written.
 */
const PLACEHOLDER = /\$\{(\w+(?:\.\w+)*)\}/g;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * A lookup over named values: `head` resolves through `get`, each further
 * `.key` reads into the record found so far (own keys only).
 */
export function pathLookup(get: (head: string) => unknown): (name: string) => unknown {
  return (name) => {
    const [head, ...rest] = name.split('.');
    let v = get(head!);
    for (const k of rest) {
      if (!isRecord(v) || !Object.prototype.hasOwnProperty.call(v, k)) return undefined;
      v = v[k];
    }
    return v;
  };
}

/**
 * A number from an arithmetic expression: numbers, `+ - * / %`, unary minus
 * and parentheses (no names, no calls). `null` when it is not one, or the
 * result is not finite (division by zero).
 */
export function evalArithmetic(src: string): number | null {
  const s = src.trim();
  if (s === '') return null;
  let i = 0;
  const ws = () => {
    while (i < s.length && /\s/.test(s[i]!)) i++;
  };
  const num = (): number | null => {
    ws();
    if (s[i] === '(') {
      i++;
      const v = sum();
      ws();
      if (v === null || s[i] !== ')') return null;
      i++;
      return v;
    }
    if (s[i] === '-' || s[i] === '+') {
      const neg = s[i] === '-';
      i++;
      const v = num();
      return v === null ? null : neg ? -v : v;
    }
    const m = /^\d+(?:\.\d+)?|^\.\d+/.exec(s.slice(i));
    if (!m) return null;
    i += m[0].length;
    return Number(m[0]);
  };
  const product = (): number | null => {
    let v = num();
    for (;;) {
      ws();
      const op = s[i];
      if (v === null || (op !== '*' && op !== '/' && op !== '%')) return v;
      i++;
      const r = num();
      if (r === null) return null;
      v = op === '*' ? v * r : op === '/' ? v / r : v % r;
    }
  };
  const sum = (): number | null => {
    let v = product();
    for (;;) {
      ws();
      const op = s[i];
      if (v === null || (op !== '+' && op !== '-')) return v;
      i++;
      const r = product();
      if (r === null) return null;
      v = op === '+' ? v + r : v - r;
    }
  };
  const v = sum();
  ws();
  return v !== null && i === s.length && Number.isFinite(v) ? v : null;
}

export function renderTemplate(
  template: string,
  lookup: (name: string) => unknown
): string {
  return template.replace(PLACEHOLDER, (_m, name: string) => {
    const v = lookup(name);
    return v === null || v === undefined ? '' : String(v);
  });
}

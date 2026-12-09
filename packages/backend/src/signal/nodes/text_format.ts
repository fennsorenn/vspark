import { SignalNode } from '@vspark/shared/signal';
import { Node } from '@vspark/shared/node';
import { valueIn, valueOut } from '@vspark/shared/node_decorators';
import { evalArithmetic, pathLookup, renderTemplate } from '../textTemplate.js';

interface TextFormatConfig {
  /** User-defined field NAMES (+ order). Each becomes a labeled value-in port
   *  whose current value is substituted for `${name}` (see `inferTextFormat`). */
  fields?: string[];
  /** `text_format`: characters a backslash is put before in each substituted
   *  text value (backslashes too), e.g. `[]` (a step input's `escape`). */
  escape?: string;
}

/** `value` with a backslash before each of `chars` and before backslashes. */
export function escapeChars(value: string, chars: string): string {
  const set = new Set([...chars, '\\']);
  let out = '';
  for (const ch of value) out += set.has(ch) ? `\\${ch}` : ch;
  return out;
}

/**
 * Base of the formatters (`text_format`, `format_number`, `format_record`):
 * the values `${name}` resolves against — the like-named labeled input when
 * declared and set, else the field of the `values` record; then `.key`
 * segments read into the record found (`${payload.song}`).
 */
abstract class Formatter extends Node {
  protected lookup(rawValues: unknown): (name: string) => unknown {
    const cfg = (this.config ?? {}) as TextFormatConfig;
    const fields = new Set((cfg.fields ?? []).filter((f) => f.length > 0));
    const values =
      rawValues !== null && typeof rawValues === 'object' && !Array.isArray(rawValues)
        ? (rawValues as Record<string, unknown>)
        : {};
    return pathLookup((name) => {
      const v = fields.has(name) ? this.input(name) : undefined;
      if (v !== undefined && v !== null) return v;
      return Object.prototype.hasOwnProperty.call(values, name)
        ? values[name]
        : undefined;
    });
  }
}

/**
 * Pure text templating: `text` is `template` with each `${name}` replaced —
 * the same syntax as `overlive_send_chat`, through the same renderer. A name
 * resolves to the like-named labeled input port when one is declared and
 * yields a value, otherwise to the field of that name in the optional
 * `values` record (e.g. a regex node's `groups`); `.key` segments read into
 * a record (`${payload.song}`). Unresolved names render as the empty string.
 */
@SignalNode({
  label: 'Format Text',
  description:
    'Builds text from a template with ${name} placeholders, filled from the node’s labeled inputs and from the fields of an optional values record.',
  tags: ['utility'],
  color: '#3a5a6a',
})
export class TextFormat extends Formatter {
  static readonly kind = 'text_format';

  @valueIn('template', 'String') template!: () => unknown;
  @valueIn('values', 'Any') values!: () => unknown;

  @valueOut('text', 'String') text = (): string => {
    const tpl = this.template();
    if (typeof tpl !== 'string' || tpl.length === 0) return '';
    const lookup = this.lookup(this.values());
    const escape = (this.config as TextFormatConfig | undefined)?.escape;
    if (typeof escape !== 'string' || !escape) return renderTemplate(tpl, lookup);
    return renderTemplate(tpl, (name) => {
      const v = lookup(name);
      return v === null || v === undefined ? v : escapeChars(String(v), escape);
    });
  };
}

/**
 * A number from an arithmetic expression over placeholders: the template is
 * rendered like `text_format`, then evaluated (`+ - * / %`, parentheses).
 * `${message} - 1` with message "3" gives 2. Not a number → no value.
 */
@SignalNode({
  label: 'Format Number',
  description:
    'Evaluates an arithmetic expression (+ - * / %, parentheses) with ${name} placeholders, filled like Format Text. Outputs nothing when the result is not a number.',
  tags: ['utility', 'math'],
  color: '#3a5a6a',
})
export class FormatNumber extends Formatter {
  static readonly kind = 'format_number';

  @valueIn('template', 'String') template!: () => unknown;
  @valueIn('values', 'Any') values!: () => unknown;

  @valueOut('value', 'Float') value = (): number | null => {
    const tpl = this.template();
    if (typeof tpl === 'number') return Number.isFinite(tpl) ? tpl : null;
    if (typeof tpl !== 'string') return null;
    return evalArithmetic(renderTemplate(tpl, this.lookup(this.values())));
  };
}

/**
 * A record from rows of `{ key, value }` templates, each rendered like
 * `text_format`. With `forward` on, the rows go over the `base` record (a
 * received payload); a non-record base is forwarded as is when there are no
 * rows.
 */
@SignalNode({
  label: 'Format Record',
  description:
    'Builds a record from rows of key → template (${name} placeholders, filled like Format Text). With forward on, the rows are merged over the base record.',
  tags: ['utility'],
  color: '#3a5a6a',
})
export class FormatRecord extends Formatter {
  static readonly kind = 'format_record';

  @valueIn('templates', 'Any') templates!: () => unknown;
  @valueIn('base', 'Any') base!: () => unknown;
  @valueIn('forward', 'Bool') forward!: () => unknown;
  @valueIn('values', 'Any') values!: () => unknown;

  @valueOut('record', 'Any') record = (): unknown => {
    const lookup = this.lookup(this.values());
    const rows = Array.isArray(this.templates()) ? (this.templates() as unknown[]) : [];
    const out: Record<string, unknown> = {};
    for (const r of rows) {
      if (r === null || typeof r !== 'object') continue;
      const { key, value } = r as { key?: unknown; value?: unknown };
      if (typeof key !== 'string' || key.trim() === '') continue;
      out[key.trim()] = typeof value === 'string' ? renderTemplate(value, lookup) : '';
    }
    if (this.forward() !== true) return out;
    const base = this.base();
    if (base !== null && typeof base === 'object' && !Array.isArray(base))
      return { ...(base as Record<string, unknown>), ...out };
    return Object.keys(out).length ? out : (base ?? out);
  };
}

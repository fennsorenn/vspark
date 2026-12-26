/**
 * Plain-language text for a wire the graph refused.
 *
 * The shared inference (`InferGraph.tryAddEdge`) explains a refusal in type
 * notation — "type mismatch: Event<Float> is not assignable to Bool" — which is
 * exact but means nothing to someone who isn't a programmer. This turns the two
 * port types into words ("a moment with a number", "a yes/no value") and the
 * refusal into a sentence; the raw reason stays available as a tooltip.
 */
import type { ResolvedType } from '@vspark/shared/signal_types';

/** A `t` bound to the signalGraph namespace. */
type T = (key: string, opts?: Record<string, unknown>) => string;

/** Primitive type names with their own wording; others show their name. */
const PRIMITIVE_KEYS = new Set([
  'Float',
  'Bool',
  'String',
  'Trigger',
  'SceneNode',
  'ComposeLayer',
  'SceneEntity',
  'BoneRotations',
  'Blendshapes',
  'ArkitBlendshapes',
  'PoseFrame',
  'Quaternion',
]);

/** A type in words: "a number", "a moment with a number", "a list of text". */
export function typePhrase(type: ResolvedType, t: T): string {
  switch (type.kind) {
    case 'primitive':
      return PRIMITIVE_KEYS.has(type.name)
        ? t(`canvas.type.${type.name}`)
        : type.name;
    case 'event':
      // An event with nothing in it is just "something happened".
      if (type.payload.kind === 'primitive' && type.payload.name === 'Trigger')
        return t('canvas.type.Trigger');
      return t('canvas.type.event', { payload: typePhrase(type.payload, t) });
    case 'list':
      return t('canvas.type.list', { element: typePhrase(type.element, t) });
    case 'record':
      return t('canvas.type.record');
    case 'unknown':
      return t('canvas.type.any');
  }
}

/** The sentence to show for a refused wire. `src`/`dst` are the two ports'
 *  types (when known); `reason` is the inference's own text. */
export function refusalText(
  src: ResolvedType | undefined,
  dst: ResolvedType | undefined,
  reason: string,
  t: T
): string {
  if (reason.startsWith('type mismatch') && src && dst)
    return t('canvas.refused.mismatch', {
      from: typePhrase(src, t),
      to: typePhrase(dst, t),
    });
  if (reason.startsWith('downstream conflict'))
    return t('canvas.refused.downstream');
  return t('canvas.refused.other');
}

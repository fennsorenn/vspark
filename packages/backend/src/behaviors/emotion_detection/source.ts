import { getDb } from '../../db/index.js';
import { guestDoc } from '../../mesh/activation.js';

const kinds = new Map<string, string>();

/**
 * The kind of a behavior (e.g. `mediapipe_tracker`), to tell which tracker a
 * raw ARKit frame came from. `undefined` when the behavior is unknown. A
 * behavior never changes its kind, so the answer is kept.
 */
export function behaviorKindOf(
  behaviorId: string | undefined
): string | undefined {
  if (!behaviorId) return undefined;
  const known = kinds.get(behaviorId);
  if (known !== undefined) return known;
  try {
    const row = getDb()
      .prepare('SELECT kind FROM behaviors WHERE id = ?')
      .get(behaviorId) as { kind: string } | undefined;
    const kind =
      row?.kind ??
      (guestDoc('behavior', behaviorId)?.kind as string | undefined);
    if (kind) kinds.set(behaviorId, kind);
    return kind;
  } catch {
    return undefined;
  }
}

import { getDb } from '../../db/index.js';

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
    if (row) kinds.set(behaviorId, row.kind);
    return row?.kind;
  } catch {
    return undefined;
  }
}

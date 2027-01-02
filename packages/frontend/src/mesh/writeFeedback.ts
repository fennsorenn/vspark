/**
 * Turning a mesh write's outcome into something the user can see.
 *
 * Every committed write is optimistic: the value lands in the replica (and so
 * on screen) before the deciding home has agreed to it. When it refuses — a
 * backend guard throws, a descriptor is unrunnable, a grant was revoked — the
 * peer restores the pre-write state and the UI snaps back. Without a notice,
 * that is indistinguishable from a bug in the editor.
 *
 * One observer on the tab's peer ({@link observeOutcomes}) hears of every write
 * that didn't stand, so a write needs no wiring of its own to be reported. A
 * write the user didn't ask for (a clip stopping at its end) is made `quiet`.
 *
 * Text is translated HERE rather than at the call site: this runs outside React,
 * where no `t` binding is in scope, so it reads the i18n instance directly.
 */
import type {
  MeshPeer,
  ReportedOutcome,
  WriteInfo,
  WriteOutcome,
} from '@fennsorenn/mesh';
import i18n from '../i18n';
import { pushToast } from '../store/toastStore';

const tr = (key: string, vars?: Record<string, unknown>): string =>
  i18n.t(key, { ns: 'misc', ...vars }) as string;

/** What the user calls the thing that failed to save. An rtype is an internal
 *  word — "scene_node" in a message would be worse than saying nothing. */
export function actionLabel(rtype: string): string {
  return tr(`write.subject.${rtype}`, {
    defaultValue: tr('write.subject.doc'),
  });
}

/** Refusal reasons the mesh itself gives (not a guard), each a code rather
 *  than words, so they are translated here. Any other reason is shown as is. */
const MESH_REASONS: Record<string, string> = {
  // Content would move out of its server's tree, or into another server's.
  'cross-home': 'write.reason.crossHome',
  // The writer's way to the deciding home is down, so nobody could decide.
  'authority-offline': 'write.reason.authorityOffline',
};

/** The text to show for a refusal reason: a translation for the mesh's own
 *  codes, the reason itself otherwise. */
export function reasonText(reason: string): string {
  const key = MESH_REASONS[reason];
  return key ? tr(key) : reason;
}

/** An error the user has already been told about. Helpers that throw when a
 *  write is refused throw this, so a caller's catch can use `notifyError`
 *  without a second toast for the same gesture (see {@link ../lib/notify}). */
export class ReportedError extends Error {
  readonly reported = true;
}

/** Whether `err` has already been reported to the user. */
export function isReported(err: unknown): boolean {
  return err instanceof ReportedError;
}

/** Does the write stand? Telling the user when it doesn't is the observer's
 *  job ({@link observeOutcomes}). */
export const stands = (o: WriteOutcome): boolean =>
  o.status !== 'rejected' && o.status !== 'reverted';

/** Do all writes of an action stand? */
export async function allStand(
  acks: readonly Promise<WriteOutcome>[]
): Promise<boolean> {
  return (await Promise.all(acks)).every(stands);
}

/** What didn't stand, in words. `what`: the writes that ended the same way. */
function message(outcome: ReportedOutcome, what: WriteInfo[]): string {
  const rtypes = new Set(what.map((w) => w.rtype));
  // An action over several kinds of document is named after none of them.
  const subject = actionLabel(rtypes.size === 1 ? what[0].rtype : 'doc');
  if (outcome.status !== 'rejected') return tr('write.failed', { subject });
  const reason = outcome.reason && reasonText(outcome.reason);
  const replay = what[0].replay;
  if (replay)
    return reason
      ? tr(`write.${replay}RefusedWithReason`, { reason })
      : tr(`write.${replay}Refused`);
  return reason
    ? tr('write.rejectedWithReason', { subject, reason })
    : tr('write.rejected', { subject });
}

/** Tell the user about every write of this tab that is refused, or that its
 *  home never answered. A set of writes is refused whole and each of them is
 *  reported, all at once: that is one notice, as it was one action. */
export function observeOutcomes(peer: Pick<MeshPeer, 'onOutcome'>): () => void {
  let batch: Map<
    string,
    { outcome: ReportedOutcome; what: WriteInfo[] }
  > | null = null;
  return peer.onOutcome((outcome, write) => {
    // The home changed the value and the document shows it: nothing was lost.
    if (outcome.status === 'corrected') return;
    // A gesture still going on: the write that ends it is told about.
    if (write.channel === 'preview') return;
    if (!batch) {
      const now = (batch = new Map());
      queueMicrotask(() => {
        batch = null;
        for (const { outcome, what } of now.values())
          pushToast('error', message(outcome, what));
      });
    }
    const why = outcome.status === 'rejected' ? outcome.reason : '';
    const key = `${outcome.status}|${write.replay ?? ''}|${why ?? ''}`;
    const same = batch.get(key);
    if (same) same.what.push(write);
    else batch.set(key, { outcome, what: [write] });
  });
}

/**
 * One-line error and notice reporting for UI actions — the replacement for the
 * native `alert()` boxes.
 *
 *   } catch (e) {
 *     notifyError(t('nodes.failCreate'), e);
 *   }
 *
 * The caller supplies a translated headline ("Couldn't create the node"); this
 * module adds a translated reason when the error is one it recognises (a known
 * server error code, an unreachable server, a too-large upload) and keeps the
 * raw technical text behind the toast's "Details" toggle. A raw backend message
 * is never the headline: it is usually English and written for developers.
 *
 * Errors that have already been reported (a mesh write the authority refused —
 * see {@link ../mesh/writeFeedback}) are skipped, so a refused create does not
 * produce two toasts for one gesture.
 */
import i18n from '../i18n';
import { ApiError } from '../api/client';
import { isReported, reasonText } from '../mesh/writeFeedback';
import { pushToast, type ToastOptions } from '../store/toastStore';

const tr = (key: string, vars?: Record<string, unknown>): string =>
  i18n.t(key, { ns: 'misc', ...vars }) as string;

/** Server error codes (`ApiError.code`, or the lowercase codes mesh commands
 *  reply with) that have a plain-language reason. */
const CODE_KEYS: Record<string, string> = {
  NOT_FOUND: 'errors.reason.notFound',
  not_found: 'errors.reason.notFound',
  CLIP_NOT_FOUND: 'errors.reason.notFound',
  VALIDATION_ERROR: 'errors.reason.invalid',
  NOT_READY: 'errors.reason.notReady',
  not_ready: 'errors.reason.notReady',
  missing_file: 'errors.reason.missingFile',
  too_large: 'errors.reason.tooLarge',
  MULTIPLAYER_DISABLED: 'errors.reason.multiplayerDisabled',
};

export interface ErrorDescription {
  /** A translated, plain-language reason, when the error is recognised. */
  reason?: string;
  /** The raw technical text (for the "Details" toggle). */
  detail?: string;
}

/** Make sense of a thrown value: a translated reason when we know one, and
 *  the raw message as detail. */
export function describeError(err: unknown): ErrorDescription {
  if (err == null) return {};
  if (typeof err === 'string') return describeMessage(err);
  if (err instanceof ApiError) {
    const key =
      CODE_KEYS[err.code] ??
      (err.status === 413
        ? 'errors.reason.tooLarge'
        : err.status >= 500
          ? 'errors.reason.server'
          : undefined);
    return {
      reason: key ? tr(key) : undefined,
      detail: `${err.message} (${err.code}, ${err.status})`,
    };
  }
  // `fetch` rejects with a TypeError when the server cannot be reached at all.
  if (err instanceof TypeError && /fetch|network/i.test(err.message))
    return { reason: tr('errors.reason.offline'), detail: err.message };
  if (err instanceof Error) return describeMessage(err.message);
  return { detail: String(err) };
}

function describeMessage(message: string): ErrorDescription {
  const key = CODE_KEYS[message];
  if (key) return { reason: tr(key), detail: message };
  // The mesh's own refusal codes ('cross-home', 'authority-offline').
  const mesh = reasonText(message);
  if (mesh !== message) return { reason: mesh, detail: message };
  return { detail: message || undefined };
}

/** The toast text and options for a failure, without raising it — for
 *  surfaces that show the error inline instead of as a toast. */
export function errorMessage(
  headline: string,
  err?: unknown
): { message: string; detail?: string } {
  const { reason, detail } = describeError(err);
  return {
    message: reason ? tr('errors.withReason', { headline, reason }) : headline,
    detail: detail && detail !== headline ? detail : undefined,
  };
}

/** Report a failed action. `headline` is already translated; `err` is what
 *  was caught (optional). Errors already reported elsewhere are skipped. */
export function notifyError(
  headline: string,
  err?: unknown,
  opts?: Pick<ToastOptions, 'sticky'>
): void {
  if (isReported(err)) return;
  const { message, detail } = errorMessage(headline, err);
  pushToast('error', message, { ...opts, detail });
}

/** Report something the user should know that is not a failure. */
export function notifyInfo(message: string): void {
  pushToast('info', message);
}

/**
 * What plugins show beside their form fields: statuses (`ctx.status`, a
 * circle — a download's progress) published as `plugin_status` mesh
 * documents, and commands (`ctx.commands`) that field buttons and status
 * circles run through `plugin_command` `run` requests. Audio a command
 * returns is held as a mesh blob and sent back to the requesting tab only.
 * See dev-notes/modules/plugins.md#field-controls.
 */
import type { PluginFieldStatus } from '@vspark/shared/actions';
import type { PluginCommand, PluginCommandReply } from '@vspark/shared/types';
import { setPluginStatusDoc } from '../mesh/pluginCatalog.js';
import { mediaControlManager } from '../media_control/manager.js';

export interface CommandContext {
  projectId: string;
  /** The editor's language (`en`, `de`), if it sent one. */
  locale?: string;
}

export interface CommandResult {
  /** Audio for the clicking tab to play (not the project's other tabs). */
  audio?: { data: Uint8Array; mime: string; volume?: number };
  /** Why it failed: an i18n key in the plugin's namespace, or text. */
  error?: string;
}

export type CommandHandler = (
  values: Record<string, unknown>,
  ctx: CommandContext
) => CommandResult | void | Promise<CommandResult | void>;

const STATES = new Set(['missing', 'busy', 'ready', 'error']);
const ID_RE = /^[A-Za-z0-9_.:-]{1,200}$/;

/** `<pluginId>\n<command>` → handler. */
const handlers = new Map<string, CommandHandler>();
/** Plugin id → its published status ids. */
const statuses = new Map<string, Set<string>>();

/** Register a command; returns its removal. */
export function registerPluginCommand(
  pluginId: string,
  id: string,
  fn: CommandHandler
): () => void {
  if (!ID_RE.test(id)) throw new Error(`invalid command id "${id}"`);
  const key = `${pluginId}\n${id}`;
  if (handlers.has(key))
    throw new Error(`command "${id}" is already registered`);
  handlers.set(key, fn);
  return () => {
    if (handlers.get(key) === fn) handlers.delete(key);
  };
}

/** Publish a status (or remove it with `undefined`). */
export function setPluginStatus(
  pluginId: string,
  statusId: string,
  status: PluginFieldStatus | undefined
): void {
  if (!ID_RE.test(statusId)) throw new Error(`invalid status id "${statusId}"`);
  const id = `${pluginId}:${statusId}`;
  const ids = statuses.get(pluginId) ?? new Set<string>();
  statuses.set(pluginId, ids);
  if (!status) {
    ids.delete(statusId);
    setPluginStatusDoc(id, undefined);
    return;
  }
  if (!STATES.has(status.state))
    throw new Error(`invalid status state "${String(status.state)}"`);
  const p = status.progress;
  ids.add(statusId);
  setPluginStatusDoc(id, {
    id,
    pluginId,
    statusId,
    state: status.state,
    ...(typeof p === 'number' && Number.isFinite(p)
      ? { progress: Math.max(0, Math.min(1, p)) }
      : {}),
    ...(typeof status.action === 'string' && status.action
      ? { action: status.action }
      : {}),
    ...(typeof status.message === 'string' && status.message
      ? { message: status.message }
      : {}),
  });
}

/** Forget a plugin's commands and statuses (it was disposed). */
export function clearPluginFieldControls(pluginId: string): void {
  for (const key of [...handlers.keys()])
    if (key.startsWith(`${pluginId}\n`)) handlers.delete(key);
  for (const statusId of statuses.get(pluginId) ?? [])
    setPluginStatusDoc(`${pluginId}:${statusId}`, undefined);
  statuses.delete(pluginId);
}

/** Answer a `run` request. Never throws. */
export async function runPluginCommand(
  cmd: Extract<PluginCommand, { action: 'run' }>
): Promise<PluginCommandReply> {
  const fn = handlers.get(`${cmd.pluginId}\n${cmd.command}`);
  if (!fn) return { ok: false, error: 'unknown_command' };
  try {
    const values =
      cmd.values && typeof cmd.values === 'object' ? cmd.values : {};
    const out = await fn(values, {
      projectId: cmd.projectId,
      ...(typeof cmd.locale === 'string' ? { locale: cmd.locale } : {}),
    });
    if (out?.error) return { ok: false, error: out.error };
    if (!out?.audio) return { ok: true };
    const { data, mime, volume } = out.audio;
    const buf = Buffer.isBuffer(data)
      ? data
      : Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    const audio = mediaControlManager.holdAudio(buf, mime);
    if (!audio) return { ok: false, error: 'offline' };
    return {
      ok: true,
      audio,
      ...(typeof volume === 'number' && Number.isFinite(volume)
        ? { volume: Math.max(0, Math.min(1, volume)) }
        : {}),
    };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

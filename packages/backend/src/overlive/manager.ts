/**
 * OverliveManager — one shared OverliveKit per loaded project.
 *
 * Responsibilities:
 *  - On project load, instantiate a kit and register one adapter per
 *    configured overlive_accounts row (Twitch via app_credential, SE via JWT).
 *  - Wire token-refresh callbacks back to the DB so rotated refresh tokens
 *    persist; surface adapter state changes as updates to the
 *    overlive_accounts.status / status_reason / status_message columns,
 *    published as an `overlive_account` status document (mesh/status.ts).
 *  - Route inbound events into project graphs by walking every running
 *    logic and firing the event into any overlive_<eventType> node
 *    whose `account` input matches the source account id and whose
 *    `channel` filter is empty or matches.
 *
 * The kit is created lazily — the first time the project gets either an
 * account or a project-graph reference. Accounts can be added/removed at
 * runtime; refresh() reconciles.
 *
 * Credentials are read/written plaintext from `overlive_accounts.credentials`
 * (JSON). Encryption-at-rest is required before multi-user — flagged in
 * ARCHITECTURE.md.
 */
import { isProjectActive } from '../projects/activation.js';
import { OverliveKit, type AdapterStateSnapshot } from '@overlive/core';
import { TwitchAdapter } from '@overlive/twitch';
import { SEAdapter } from '@overlive/se';
import { revokeAccessToken } from '@overlive/twitch-oauth';
import type {
  AdapterEmittedEvent,
  ChatMessageEvent,
  GoalEvent,
} from '@overlive/core';
import { tokensToHtml } from '@overlive/emotes';
import { mkEvent } from '@vspark/shared/signal';
import { getDb } from '../db/index.js';
import { logicManager } from '../logic/manager.js';
import type { WSSync } from '../ws/index.js';
import { publishStatus } from '../mesh/status.js';
import {
  ShoutoutQueue,
  outcomeOfError,
  type SendOutcome,
  type ShoutoutOptions,
} from './shoutoutQueue.js';

/**
 * One accumulated chat message in the overlive chat ring-buffer. Mirrors the
 * `overlive_chat_message` node's per-message output, plus `id` (stable React
 * key), `channel`, and `timestamp` for the feed/template layer. This shape is
 * what `overlive_chat_feed.messages` emits and what `set_data` publishes when
 * wired to a chat channel — the template interpolates whichever of these fields
 * it references.
 */
export interface ChatFeedItem {
  /** Platform message id — stable key for per-item CSS enter/exit + scroll. */
  id: string;
  channel: string;
  /** Epoch ms the message was received. */
  timestamp: number;
  username: string;
  displayName: string;
  text: string;
  /** XSS-safe HTML with inline emote <img>s (sanitised again on the frontend). */
  html: string;
  color: string;
  isMod: boolean;
  isSub: boolean;
  isBroadcaster: boolean;
  isAction: boolean;
  isHighlighted: boolean;
  cheerAmount: number;
}

/** Hard upper bound on retained messages per account ring-buffer. Bounded so a
 *  long-running session doesn't grow without limit; each `overlive_chat_feed`
 *  node trims this snapshot to its own (smaller) configured `maxLength`. */
const CHAT_BUFFER_MAX = 500;

/** Valid Twitch announcement colors; anything else falls back to `primary`. */
const ANNOUNCE_COLORS = ['blue', 'green', 'orange', 'purple', 'primary'] as const;
type AnnounceColor = (typeof ANNOUNCE_COLORS)[number];
function coerceColor(color?: string): AnnounceColor {
  const c = (color ?? '').toLowerCase();
  return (ANNOUNCE_COLORS as readonly string[]).includes(c) ? (c as AnnounceColor) : 'primary';
}

// ─── Row shapes (mirror the routes/overlive-accounts.ts types) ────────────────

interface AccountRow {
  id: string;
  project_id: string;
  platform: string;
  label: string;
  app_credential_id: string | null;
  credentials: string;
  broadcaster_id: string | null;
  broadcaster_login: string | null;
  status: string;
  status_reason: string | null;
  status_message: string | null;
}

interface AppCredentialRow {
  id: string;
  project_id: string;
  client_id: string;
  client_secret: string;
  redirect_uri: string;
}

// ─── Manager ──────────────────────────────────────────────────────────────────

interface ProjectEntry {
  kit: OverliveKit;
  /** Set of account ids currently registered as adapter instances on the kit. */
  registered: Set<string>;
}

export class OverliveManager {
  private readonly projects = new Map<string, ProjectEntry>();
  /** projectId -> account id currently marked is_default = 1. Cached lookup,
   *  read on every overlive event for projects where some node has an empty
   *  `account` config; invalidated on every refreshProject (called by REST
   *  account mutations including set-default). */
  private readonly defaultAccountByProject = new Map<string, string | null>();
  /** Set of project ids we've already warned "no default account" for; avoids
   *  spamming the log when a project has overlive nodes but no accounts. */
  private readonly warnedNoDefault = new Set<string>();
  /** accountId (sourceInstanceId) → bounded chat ring-buffer. Durable history
   *  lives here (not in graph node state, which is per-instance + rebuilt on
   *  reconcile); `overlive_chat_feed` is a thin view over this buffer. */
  private readonly chatBuffers = new Map<string, ChatFeedItem[]>();
  /** Shoutouts per account, with Twitch's limits (see shoutoutQueue.ts). */
  private readonly shoutouts = new ShoutoutQueue({
    send: (accountId, targetId) => this.trySendShoutout(accountId, targetId),
  });

  constructor(private readonly ws?: WSSync) {}

  /** Look up the project's default account id (the row with is_default = 1).
   *  Cached; invalidated on `refreshProject`. */
  getDefaultAccountId(projectId: string): string | null {
    if (this.defaultAccountByProject.has(projectId))
      return this.defaultAccountByProject.get(projectId) ?? null;
    const row = getDb()
      .prepare(
        'SELECT id FROM overlive_accounts WHERE project_id = ? AND is_default = 1 LIMIT 1'
      )
      .get(projectId) as { id: string } | undefined;
    const id = row?.id ?? null;
    this.defaultAccountByProject.set(projectId, id);
    return id;
  }

  /** Per-project one-shot warn so a misconfigured graph doesn't spam logs. */
  warnNoDefaultOnce(projectId: string): void {
    if (this.warnedNoDefault.has(projectId)) return;
    this.warnedNoDefault.add(projectId);
    console.warn(
      `[Overlive] project ${projectId} has an overlive node with no \`account\` set, and no default account is marked. Set a default in the Accounts modal or pick an explicit account on the node.`
    );
  }

  // ─── Public lifecycle ─────────────────────────────────────────────────────

  /**
   * Boot-time entry — load every project that already has accounts and
   * start their kits. Called once after the DB is initialised.
   */
  async startAll(): Promise<void> {
    const projectIds = (
      getDb()
        .prepare('SELECT DISTINCT project_id FROM overlive_accounts')
        .all() as Array<{ project_id: string }>
    ).map((r) => r.project_id);
    for (const id of projectIds) {
      try {
        await this.refreshProject(id);
      } catch (e) {
        console.error(`[Overlive] Failed to start project ${id}:`, e);
      }
    }
  }

  /**
   * Reconcile a project's kit with its current overlive_accounts rows.
   * Idempotent — call after any account row mutation.
   */
  async refreshProject(projectId: string): Promise<void> {
    // Drop the cached default and warn state so subsequent events re-query.
    this.defaultAccountByProject.delete(projectId);
    this.warnedNoDefault.delete(projectId);
    // An inactive project connects nothing (projects/activation.ts).
    const rows = isProjectActive(projectId) ? this.loadAccounts(projectId) : [];
    if (rows.length === 0) {
      // No accounts (or switched off) → tear down kit if it exists.
      const entry = this.projects.get(projectId);
      if (entry) {
        await entry.kit.disconnect();
        this.projects.delete(projectId);
      }
      return;
    }
    const entry = await this.ensureProject(projectId);

    const desiredIds = new Set(rows.map((r) => r.id));

    // Remove adapters no longer present.
    for (const accId of [...entry.registered]) {
      if (!desiredIds.has(accId)) {
        try {
          await entry.kit.remove(accId);
        } catch {
          /* ignore */
        }
        entry.registered.delete(accId);
      }
    }

    // Add adapters for new rows.
    for (const row of rows) {
      if (entry.registered.has(row.id)) continue;
      try {
        const adapter = this.makeAdapter(row);
        if (!adapter) continue;
        entry.kit.use(adapter, row.id);
        entry.registered.add(row.id);
        // Best-effort connect; surface errors via state.
        adapter.connect().catch((e: unknown) => {
          console.error(`[Overlive] connect failed for ${row.label}:`, e);
        });
      } catch (e) {
        console.error(`[Overlive] Failed to register account ${row.label}:`, e);
        this.persistStatus(
          row.id,
          'error',
          'unknown',
          e instanceof Error ? e.message : String(e)
        );
      }
    }
  }

  /**
   * Revoke an account's tokens (Twitch) and remove its adapter from the kit.
   * Caller deletes the DB row afterwards via the standard REST handler.
   */
  async beforeAccountDelete(accountId: string): Promise<void> {
    const row = getDb()
      .prepare('SELECT * FROM overlive_accounts WHERE id = ?')
      .get(accountId) as unknown as AccountRow | undefined;
    if (!row) return;
    const entry = this.projects.get(row.project_id);
    if (entry?.registered.has(accountId)) {
      try {
        await entry.kit.remove(accountId);
      } catch {
        /* ignore */
      }
      entry.registered.delete(accountId);
    }
    if (row.platform === 'twitch' && row.app_credential_id) {
      const app = this.getAppCredential(row.app_credential_id);
      const creds = safeJson(row.credentials) as { accessToken?: string };
      if (app && creds.accessToken) {
        try {
          await revokeAccessToken({
            clientId: app.client_id,
            accessToken: creds.accessToken,
          });
        } catch {
          /* ignore — best effort */
        }
      }
    }
  }

  async close(): Promise<void> {
    this.shoutouts.close();
    for (const [id, entry] of this.projects) {
      try {
        await entry.kit.disconnect();
      } catch {
        /* ignore */
      }
      this.projects.delete(id);
    }
  }

  /**
   * Send a chat message as the given account. Used by the outbound
   * `overlive_send_chat` signal node. `channel` is accepted for symmetry with
   * the inbound nodes but is currently advisory — the Twitch adapter always
   * posts to its own broadcaster channel. Best-effort: failures are logged and
   * swallowed so a misconfigured graph never throws out of the node fire path.
   */
  async sendChat(
    accountId: string,
    _channel: string | undefined,
    text: string
  ): Promise<void> {
    const message = text.trim();
    if (!accountId || message.length === 0) return;
    const row = getDb()
      .prepare(
        'SELECT project_id, platform FROM overlive_accounts WHERE id = ?'
      )
      .get(accountId) as { project_id: string; platform: string } | undefined;
    if (!row) {
      console.error(`[Overlive] sendChat: unknown account ${accountId}`);
      return;
    }
    const entry = this.projects.get(row.project_id);
    const adapter = entry?.kit.adapter(accountId);
    if (!adapter) {
      console.error(
        `[Overlive] sendChat: account ${accountId} has no live adapter`
      );
      return;
    }
    if (!(adapter instanceof TwitchAdapter)) {
      console.error(
        `[Overlive] sendChat: ${row.platform} accounts cannot send chat`
      );
      return;
    }
    try {
      await adapter.sendChatMessage(message);
    } catch (e) {
      console.error(`[Overlive] sendChat failed for ${accountId}:`, e);
    }
  }

  // ─── Creator goals ──────────────────────────────────────────────────────────

  private goalWarned = new Set<string>();

  /**
   * Fetch the account's active creator goals and route each into the
   * project's `overlive_goal` nodes as a `progress` goal event. Called when an
   * account connects and when a goal node starts or is refreshed. Quiet for
   * accounts that can't have goals (not Twitch, not connected yet — connecting
   * fetches anyway); a failed fetch (e.g. the token predates the
   * `channel:read:goals` scope) is logged once per account.
   */
  async refreshGoals(accountId: string): Promise<void> {
    if (!accountId) return;
    const row = getDb()
      .prepare(
        'SELECT project_id, platform, broadcaster_login, broadcaster_id FROM overlive_accounts WHERE id = ?'
      )
      .get(accountId) as
      | Pick<AccountRow, 'project_id' | 'platform' | 'broadcaster_login' | 'broadcaster_id'>
      | undefined;
    if (!row || row.platform !== 'twitch') return;
    const adapter = this.projects.get(row.project_id)?.kit.adapter(accountId);
    if (!(adapter instanceof TwitchAdapter)) return;
    let goals;
    try {
      goals = await adapter.rest.getGoals();
    } catch (e) {
      if (!this.goalWarned.has(accountId)) {
        this.goalWarned.add(accountId);
        console.warn(
          `[Overlive] could not fetch goals for ${accountId} (reconnect the account to grant goal access):`,
          e instanceof Error ? e.message : e
        );
      }
      return;
    }
    this.goalWarned.delete(accountId);
    for (const g of goals) {
      const event: GoalEvent = {
        id: `goal-fetch-${g.id}-${Date.now()}`,
        type: 'goal',
        platform: 'twitch',
        sourceInstanceId: accountId,
        channel: row.broadcaster_login ?? '',
        ...(row.broadcaster_id ? { channelId: row.broadcaster_id } : {}),
        timestamp: new Date(),
        raw: g,
        data: {
          goalId: g.id,
          kind: g.kind,
          description: g.description,
          current: g.current,
          target: g.target,
          phase: 'progress',
          achieved: false,
          ...(g.startedAt ? { startedAt: g.startedAt } : {}),
        },
      };
      this.routeEvent(row.project_id, event);
    }
  }

  // ─── Outbound actions ───────────────────────────────────────────────────────
  //
  // One method per Twitch action, each driven by a signal node. All are
  // best-effort: an unknown account, dead adapter, non-Twitch platform, or a
  // failed Helix call is logged and swallowed so a misconfigured graph never
  // throws out of a node's fire path. Twitch is the only platform exposing
  // outbound actions today.

  /** Resolve a live Twitch adapter for an account, or log why not + return null. */
  private twitchAdapter(accountId: string, action: string): TwitchAdapter | null {
    if (!accountId) return null;
    const row = getDb()
      .prepare('SELECT project_id, platform FROM overlive_accounts WHERE id = ?')
      .get(accountId) as { project_id: string; platform: string } | undefined;
    if (!row) {
      console.error(`[Overlive] ${action}: unknown account ${accountId}`);
      return null;
    }
    const adapter = this.projects.get(row.project_id)?.kit.adapter(accountId);
    if (!adapter) {
      console.error(`[Overlive] ${action}: account ${accountId} has no live adapter`);
      return null;
    }
    if (!(adapter instanceof TwitchAdapter)) {
      console.error(`[Overlive] ${action}: ${row.platform} accounts do not support ${action}`);
      return null;
    }
    return adapter;
  }

  /** Run `fn` against the account's Twitch adapter, swallowing + logging errors. */
  private async run(
    accountId: string,
    action: string,
    fn: (a: TwitchAdapter) => Promise<void>
  ): Promise<void> {
    const adapter = this.twitchAdapter(accountId, action);
    if (!adapter) return;
    try {
      await fn(adapter);
    } catch (e) {
      console.error(`[Overlive] ${action} failed for ${accountId}:`, e);
    }
  }

  // — Chat —

  async sendAnnouncement(accountId: string, message: string, color?: string): Promise<void> {
    const m = message.trim();
    if (!m) return;
    await this.run(accountId, 'announce', (a) => a.sendAnnouncement(m, coerceColor(color)));
  }

  /** A shoutout by broadcaster user id, sent once (`overlive_shoutout`).
   *  Goes through the queue without waiting, so the queue knows about it. */
  async sendShoutout(accountId: string, toBroadcasterId: string): Promise<void> {
    if (!accountId || !toBroadcasterId) return;
    await this.shoutouts.shoutout(
      accountId,
      { id: toBroadcasterId, name: toBroadcasterId },
      { queue: false }
    );
  }

  /** A shoutout by channel name (`overlive_shoutout_user`, the Shoutout
   *  action step): the name is looked up, then the queue decides when. */
  async shoutoutUser(accountId: string, user: string, opts: ShoutoutOptions): Promise<void> {
    const login = user.trim().replace(/^@/, '').toLowerCase();
    if (!login) return;
    const adapter = this.twitchAdapter(accountId, 'shoutout');
    if (!adapter) return;
    let found: { id: string; login: string; displayName: string } | null;
    try {
      found = await adapter.rest.getUser(login);
    } catch (e) {
      console.error(`[Overlive] shoutout: looking up ${login} failed:`, e);
      return;
    }
    if (!found?.id) {
      console.warn(`[Overlive] shoutout: no Twitch channel named ${login}`);
      return;
    }
    await this.shoutouts.shoutout(
      accountId,
      { id: found.id, name: found.displayName || found.login },
      opts
    );
  }

  private async trySendShoutout(accountId: string, targetId: string): Promise<SendOutcome> {
    const adapter = this.twitchAdapter(accountId, 'shoutout');
    if (!adapter) return 'refused';
    try {
      await adapter.sendShoutout(targetId);
      return 'sent';
    } catch (e) {
      const outcome = outcomeOfError(e);
      if (outcome === 'refused') console.error(`[Overlive] shoutout failed for ${accountId}:`, e);
      return outcome;
    }
  }

  async updateChatColor(accountId: string, color: string): Promise<void> {
    if (!color) return;
    await this.run(accountId, 'chatColor', (a) => a.updateChatColor(color));
  }

  // — Channel —

  async updateChannel(
    accountId: string,
    update: { title?: string; categoryName?: string; language?: string }
  ): Promise<void> {
    const u: { title?: string; categoryName?: string; language?: string } = {};
    if (update.title) u.title = update.title;
    if (update.categoryName) u.categoryName = update.categoryName;
    if (update.language) u.language = update.language;
    if (Object.keys(u).length === 0) return;
    await this.run(accountId, 'updateChannel', (a) => a.updateChannel(u));
  }

  async createStreamMarker(accountId: string, description?: string): Promise<void> {
    await this.run(accountId, 'marker', (a) => a.createStreamMarker(description || undefined));
  }

  async startCommercial(accountId: string, lengthSec: number): Promise<void> {
    if (!Number.isFinite(lengthSec) || lengthSec <= 0) return;
    await this.run(accountId, 'commercial', (a) => a.startCommercial(Math.round(lengthSec)));
  }

  async snoozeAd(accountId: string): Promise<void> {
    await this.run(accountId, 'snoozeAd', (a) => a.snoozeAd());
  }

  // — Channel points —

  async updateRedemptionStatus(
    accountId: string,
    rewardId: string,
    redemptionId: string,
    status: string
  ): Promise<void> {
    if (!rewardId || !redemptionId) return;
    const s = status.toUpperCase() === 'CANCELED' ? 'CANCELED' : 'FULFILLED';
    await this.run(accountId, 'redemption', (a) => a.updateRedemptionStatus(rewardId, redemptionId, s));
  }

  // — Moderation —

  async banUser(accountId: string, userId: string, durationSec?: number, reason?: string): Promise<void> {
    if (!userId) return;
    const options: { durationSec?: number; reason?: string } = {};
    if (Number.isFinite(durationSec) && (durationSec as number) > 0) options.durationSec = Math.round(durationSec as number);
    if (reason) options.reason = reason;
    await this.run(accountId, 'ban', (a) => a.banUser(userId, options));
  }

  async unbanUser(accountId: string, userId: string): Promise<void> {
    if (!userId) return;
    await this.run(accountId, 'unban', (a) => a.unbanUser(userId));
  }

  async deleteChatMessage(accountId: string, messageId?: string): Promise<void> {
    await this.run(accountId, 'deleteMessage', (a) => a.deleteChatMessage(messageId || undefined));
  }

  async updateChatSettings(
    accountId: string,
    settings: {
      emoteOnly?: boolean;
      followersOnly?: boolean | number;
      slowMode?: boolean | number;
      subscribersOnly?: boolean;
      uniqueChat?: boolean;
    }
  ): Promise<void> {
    if (Object.keys(settings).length === 0) return;
    await this.run(accountId, 'chatSettings', (a) => a.updateChatSettings(settings));
  }

  async warnUser(accountId: string, userId: string, reason: string): Promise<void> {
    if (!userId || !reason) return;
    await this.run(accountId, 'warn', (a) => a.warnUser(userId, reason));
  }

  async manageAutoMod(accountId: string, messageId: string, action: string): Promise<void> {
    if (!messageId) return;
    const act = action.toUpperCase() === 'DENY' ? 'DENY' : 'ALLOW';
    await this.run(accountId, 'automod', (a) => a.manageAutoModMessage(messageId, act));
  }

  // — Roles —

  async addVip(accountId: string, userId: string): Promise<void> {
    if (!userId) return;
    await this.run(accountId, 'addVip', (a) => a.addVip(userId));
  }
  async removeVip(accountId: string, userId: string): Promise<void> {
    if (!userId) return;
    await this.run(accountId, 'removeVip', (a) => a.removeVip(userId));
  }
  async addModerator(accountId: string, userId: string): Promise<void> {
    if (!userId) return;
    await this.run(accountId, 'addMod', (a) => a.addModerator(userId));
  }
  async removeModerator(accountId: string, userId: string): Promise<void> {
    if (!userId) return;
    await this.run(accountId, 'removeMod', (a) => a.removeModerator(userId));
  }

  // — Interactive —

  async createPoll(
    accountId: string,
    title: string,
    choices: string[],
    durationSec: number,
    channelPointsPerVote?: number
  ): Promise<void> {
    const cleaned = choices.map((c) => c.trim()).filter((c) => c.length > 0);
    if (!title.trim() || cleaned.length < 2 || !Number.isFinite(durationSec) || durationSec <= 0) return;
    const spec: { title: string; choices: string[]; durationSec: number; channelPointsPerVote?: number } = {
      title: title.trim(),
      choices: cleaned,
      durationSec: Math.round(durationSec),
    };
    if (Number.isFinite(channelPointsPerVote) && (channelPointsPerVote as number) > 0) {
      spec.channelPointsPerVote = Math.round(channelPointsPerVote as number);
    }
    await this.run(accountId, 'createPoll', (a) => a.createPoll(spec));
  }

  async endPoll(accountId: string, pollId: string, status: string): Promise<void> {
    if (!pollId) return;
    const s = status.toUpperCase() === 'ARCHIVED' ? 'ARCHIVED' : 'TERMINATED';
    await this.run(accountId, 'endPoll', (a) => a.endPoll(pollId, s));
  }

  async createPrediction(
    accountId: string,
    title: string,
    outcomes: string[],
    windowSec: number
  ): Promise<void> {
    const cleaned = outcomes.map((o) => o.trim()).filter((o) => o.length > 0);
    if (!title.trim() || cleaned.length < 2 || !Number.isFinite(windowSec) || windowSec <= 0) return;
    await this.run(accountId, 'createPrediction', (a) =>
      a.createPrediction({ title: title.trim(), outcomes: cleaned, windowSec: Math.round(windowSec) })
    );
  }

  async endPrediction(
    accountId: string,
    predictionId: string,
    status: string,
    winningOutcomeId?: string
  ): Promise<void> {
    if (!predictionId) return;
    const up = status.toUpperCase();
    const s = up === 'CANCELED' ? 'CANCELED' : up === 'LOCKED' ? 'LOCKED' : 'RESOLVED';
    await this.run(accountId, 'endPrediction', (a) => a.endPrediction(predictionId, s, winningOutcomeId || undefined));
  }

  async startRaid(accountId: string, toBroadcasterId: string): Promise<void> {
    if (!toBroadcasterId) return;
    await this.run(accountId, 'startRaid', (a) => a.startRaid(toBroadcasterId));
  }

  async cancelRaid(accountId: string): Promise<void> {
    await this.run(accountId, 'cancelRaid', (a) => a.cancelRaid());
  }

  // — Direct messages —

  async sendWhisper(accountId: string, toUserId: string, message: string): Promise<void> {
    const m = message.trim();
    if (!toUserId || !m) return;
    await this.run(accountId, 'whisper', (a) => a.sendWhisper(toUserId, m));
  }

  // ─── Internals ────────────────────────────────────────────────────────────

  private async ensureProject(projectId: string): Promise<ProjectEntry> {
    const existing = this.projects.get(projectId);
    if (existing) return existing;

    const kit = new OverliveKit({ debug: false });

    // Subscribe to adapter state changes → persist + broadcast over WS.
    kit.on('adapter.state', (snap: AdapterStateSnapshot) => {
      // The kit's instanceId is the account row id (we register it that way).
      const accountId = snap.instanceId;
      const status =
        snap.state === 'connected'
          ? 'connected'
          : snap.state === 'connecting'
            ? 'connecting'
            : snap.state === 'reconnecting'
              ? 'reconnecting'
              : snap.state === 'error'
                ? snap.reason === 'token_revoked' ||
                  snap.reason === 'scope_missing'
                  ? 'needs_reauth'
                  : 'error'
                : 'disconnected';
      this.persistStatus(
        accountId,
        status,
        snap.reason ?? null,
        snap.message ?? null
      );
      // Goals only arrive as events when they change; fetch where they
      // stand now so goal nodes show them straight away.
      if (status === 'connected') void this.refreshGoals(accountId);
    });

    // Subscribe to every event type so the manager can route them into
    // project graphs. Wildcard subscription via onAny.
    kit.onAny((event) => {
      this.routeEvent(
        projectId,
        event as AdapterEmittedEvent & { sourceInstanceId: string }
      );
    });

    const entry: ProjectEntry = { kit, registered: new Set() };
    this.projects.set(projectId, entry);
    return entry;
  }

  private makeAdapter(row: AccountRow): TwitchAdapter | SEAdapter | null {
    const creds = safeJson(row.credentials);
    if (row.platform === 'twitch') {
      if (!row.app_credential_id) return null;
      const app = this.getAppCredential(row.app_credential_id);
      if (!app) return null;
      if (!row.broadcaster_id) return null;
      const accessToken = String(creds['accessToken'] ?? '');
      const refreshToken = String(creds['refreshToken'] ?? '');
      if (!accessToken || !refreshToken) return null;
      return new TwitchAdapter({
        clientId: app.client_id,
        accessToken,
        broadcasterId: row.broadcaster_id,
        clientSecret: app.client_secret,
        refreshToken,
        onTokenRefreshed: async (tokens) => {
          this.persistRefreshedTokens(row.id, tokens);
        },
      });
    }
    if (row.platform === 'streamelements') {
      const jwt = String(creds['jwt'] ?? '');
      const channelId = String(creds['channelId'] ?? '');
      if (!jwt || !channelId) return null;
      return new SEAdapter({ jwt, channelId });
    }
    return null;
  }

  private routeEvent(
    projectId: string,
    event: AdapterEmittedEvent & { sourceInstanceId: string }
  ): void {
    // Walk every running project graph and find overlive_* nodes whose
    // accountId matches the source. Per-node filters (channel, kind-specific)
    // are evaluated inside the node's execute() — here we just deliver into
    // the `event` input port.
    // Chat messages also accumulate into the durable ring-buffer that feeds
    // overlive_chat_feed nodes — independent of whether any plain
    // overlive_chat_message node exists.
    if (event.type === 'chat.message') {
      this.pushChatAndNotifyFeed(
        projectId,
        event as ChatMessageEvent & { sourceInstanceId: string }
      );
    }

    // Queued shoutouts end with the stream.
    if (event.type === 'stream.offline') this.shoutouts.streamOffline(event.sourceInstanceId);

    const expectedKind = OVERLIVE_KIND_BY_EVENT[event.type];
    if (!expectedKind) return;
    let delivered = 0;
    let candidates = 0;
    for (const {
      graphId,
      node,
      projectId: gpId,
    } of logicManager.iterateNodes()) {
      if (gpId !== projectId) continue;
      if (node.kind !== expectedKind) continue;
      candidates++;
      const cfg = routingConfig(graphId, node);
      if (!this.nodeAcceptsEvent(projectId, cfg, event)) continue;
      // Fire as an event on the node's `event` input port. The node helpers
      // unwrap `inputs.event.payload`, so wrap the overlive event in the
      // engine's Event envelope rather than passing it raw.
      logicManager.fire(graphId, node.id, 'event', mkEvent(event));
      delivered++;
    }
    if (candidates > 0 && delivered === 0) {
      console.log(
        `[Overlive] ${event.type} matched ${candidates} ${expectedKind} node(s) but none accepted (account/channel filters). source=${event.sourceInstanceId} channel=${event.channel}`
      );
    }
  }

  /**
   * Resolve a node's `account` / `channel` (see {@link routingConfig}) against
   * an incoming event. Empty or an unresolved `__preset:*` placeholder both fall
   * back to the project's default account; with no default we warn once and
   * reject rather than fanning out to every account.
   */
  private nodeAcceptsEvent(
    projectId: string,
    cfg: Record<string, unknown>,
    event: AdapterEmittedEvent & { sourceInstanceId: string }
  ): boolean {
    const rawAccount = typeof cfg['account'] === 'string' ? cfg['account'] : '';
    const isUnresolved =
      rawAccount === '' || rawAccount.startsWith('__preset:');
    const wantAccount = isUnresolved
      ? this.getDefaultAccountId(projectId)
      : rawAccount;
    if (!wantAccount) {
      this.warnNoDefaultOnce(projectId);
      return false;
    }
    if (wantAccount !== event.sourceInstanceId) return false;
    const wantChannel =
      typeof cfg['channel'] === 'string'
        ? cfg['channel'].trim().toLowerCase()
        : '';
    if (wantChannel && wantChannel !== event.channel) return false;
    return true;
  }

  /**
   * Append a chat message to the per-account ring-buffer, then notify every
   * matching `overlive_chat_feed` node with the current buffer snapshot (newest
   * last). Channel filtering on the feed node restricts the delivered slice.
   */
  private pushChatAndNotifyFeed(
    projectId: string,
    event: ChatMessageEvent & { sourceInstanceId: string }
  ): void {
    const accountId = event.sourceInstanceId;
    const item: ChatFeedItem = {
      id: event.data.messageId,
      channel: event.channel,
      timestamp:
        event.timestamp instanceof Date
          ? event.timestamp.getTime()
          : Date.now(),
      username: event.data.username,
      displayName: event.data.displayName,
      text: event.data.text,
      html: tokensToHtml(event.data.tokens ?? [], event.data.text),
      color: event.data.color ?? '',
      isMod: event.data.isMod,
      isSub: event.data.isSub,
      isBroadcaster: event.data.isBroadcaster,
      isAction: event.data.isAction,
      isHighlighted: event.data.isHighlighted,
      cheerAmount: event.data.cheerAmount ?? 0,
    };
    let buf = this.chatBuffers.get(accountId);
    if (!buf) {
      buf = [];
      this.chatBuffers.set(accountId, buf);
    }
    buf.push(item);
    if (buf.length > CHAT_BUFFER_MAX)
      buf.splice(0, buf.length - CHAT_BUFFER_MAX);

    for (const {
      graphId,
      node,
      projectId: gpId,
    } of logicManager.iterateNodes()) {
      if (gpId !== projectId) continue;
      if (node.kind !== 'overlive_chat_feed') continue;
      const cfg = routingConfig(graphId, node);
      if (!this.nodeAcceptsEvent(projectId, cfg, event)) continue;
      // Deliver the buffer slice this node cares about. An empty channel filter
      // means "all channels for this account"; otherwise restrict to the match.
      const wantChannel =
        typeof cfg['channel'] === 'string'
          ? cfg['channel'].trim().toLowerCase()
          : '';
      const slice = wantChannel
        ? buf.filter((m) => m.channel === wantChannel)
        : buf.slice();
      logicManager.fire(graphId, node.id, 'event', mkEvent(slice));
    }
  }

  private persistStatus(
    accountId: string,
    status: string,
    reason: string | null,
    message: string | null
  ): void {
    try {
      getDb()
        .prepare(
          `UPDATE overlive_accounts SET
           status         = ?,
           status_reason  = ?,
           status_message = ?,
           updated_at     = datetime('now')
         WHERE id = ?`
        )
        .run(status, reason, message, accountId);
      publishStatus('overlive_account', accountId, {
        accountId,
        status,
        reason,
        message,
      });
    } catch (e) {
      console.error(`[Overlive] Failed to persist status for ${accountId}:`, e);
    }
  }

  private persistRefreshedTokens(
    accountId: string,
    tokens: { accessToken: string; refreshToken: string; expiresIn: number }
  ): void {
    try {
      const row = getDb()
        .prepare('SELECT credentials FROM overlive_accounts WHERE id = ?')
        .get(accountId) as { credentials: string } | undefined;
      if (!row) return;
      const creds = safeJson(row.credentials);
      creds['accessToken'] = tokens.accessToken;
      creds['refreshToken'] = tokens.refreshToken;
      creds['expiresAt'] = Date.now() + tokens.expiresIn * 1000;
      getDb()
        .prepare(
          "UPDATE overlive_accounts SET credentials = ?, updated_at = datetime('now') WHERE id = ?"
        )
        .run(JSON.stringify(creds), accountId);
    } catch (e) {
      console.error(
        `[Overlive] Failed to persist refreshed tokens for ${accountId}:`,
        e
      );
    }
  }

  // ─── DB helpers ────────────────────────────────────────────────────────────

  private loadAccounts(projectId: string): AccountRow[] {
    return getDb()
      .prepare('SELECT * FROM overlive_accounts WHERE project_id = ?')
      .all(projectId) as unknown as AccountRow[];
  }

  private getAppCredential(id: string): AppCredentialRow | undefined {
    return getDb()
      .prepare(
        'SELECT id, project_id, client_id, client_secret, redirect_uri FROM overlive_app_credentials WHERE id = ?'
      )
      .get(id) as unknown as AppCredentialRow | undefined;
  }
}

const ROUTING_PORTS = ['account', 'channel'] as const;

/** A trigger node's `account` / `channel` as the node would pull them: a wired
 *  port (e.g. a `settings` node reading an Action's account) wins, an unwired
 *  one falls back to the inline config — the engine's ordinary value-input
 *  resolution (`SignalGraph.pullInput`, as the HotkeyManager does for combos).
 *  Falls back to the descriptor config when the graph is not running. */
function routingConfig(
  graphId: string,
  node: { id: string; defaultConfig?: Record<string, unknown> }
): Record<string, unknown> {
  const cfg = { ...((node.defaultConfig ?? {}) as Record<string, unknown>) };
  for (const port of ROUTING_PORTS) {
    const v = logicManager.pullInput(graphId, node.id, port);
    if (v !== undefined) cfg[port] = v;
  }
  return cfg;
}

// Event-type → node-kind table. Keep in sync with Phase H node implementations.
const OVERLIVE_KIND_BY_EVENT: Record<string, string> = {
  redemption: 'overlive_redemption',
  subscription: 'overlive_subscription',
  gift_bomb: 'overlive_gift_bomb',
  raid: 'overlive_raid',
  follow: 'overlive_follow',
  'chat.message': 'overlive_chat_message',
  'chat.command': 'overlive_chat_command',
  'chat.delete': 'overlive_chat_delete',
  'ad.start': 'overlive_ad_start',
  'ad.end': 'overlive_ad_end',
  ban: 'overlive_ban',
  'stream.online': 'overlive_stream_online',
  'stream.offline': 'overlive_stream_offline',
  goal: 'overlive_goal',
};

function safeJson(raw: string): Record<string, unknown> {
  try {
    return JSON.parse(raw || '{}') as Record<string, unknown>;
  } catch {
    return {};
  }
}

// Singleton wired in src/index.ts.
let _instance: OverliveManager | null = null;
export function initOverliveManager(ws?: WSSync): OverliveManager {
  if (_instance) return _instance;
  _instance = new OverliveManager(ws);
  return _instance;
}
export function getOverliveManager(): OverliveManager {
  if (!_instance) throw new Error('OverliveManager not initialised');
  return _instance;
}

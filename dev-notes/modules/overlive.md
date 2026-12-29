# Overlive Integration

**Status: Implemented.** Branch `feature/overlive-integration`.

**Shoutout queue implemented (2026-12-26, branch `feature/raid-shoutout-action`,
commit `fda04917`; not yet in `dev`):** a per-account shoutout queue in
`OverliveManager`, the `overlive_shoutout_user` node and a `fromUserId` output
on `overlive_raid`, for the Shoutout action step — see
[Shoutout queue](#shoutout-queue) and
[actions.md](actions.md#raid--shoutout).

Integrates the [`overlive`](https://github.com/) SDK (`~/projects/overlive`) into vspark so signal graphs can react to live-stream events from Twitch and StreamElements (subs, bits, chat, redemptions, raids, follows, ads, ban, stream online/offline, etc.).

Depends on [project-graphs.md](project-graphs.md): the 14 Overlive event nodes are intended for project-scoped logic (they need no behavior context) and consume the `Account` port type.

## Overlive packages consumed

- `@overlive/core` — shared kit / event bus (`OverliveKit`, `AdapterStateSnapshot`, `AdapterEmittedEvent`); `^0.4.0` adds creator goals: `GoalEvent` (`type: 'goal'`, `phase` `begin | progress | end`), `Goal`, `GoalKind`, `UnifiedRestClient.getGoals()`
- `@overlive/twitch` — Twitch EventSub / IRC adapter (`TwitchAdapter`); `0.3.0` added the `PlatformActions` capability interface that backs the outbound action nodes (see below); `^0.4.0` subscribes to `channel.goal.begin|progress|end` and adds `TwitchRestClient.getGoals()` (`GET /helix/goals`; Helix's goal type `follower` is normalized to `follow`)
- `@overlive/twitch-oauth` — OAuth code flow, refresh, `revokeAccessToken`, `buildAuthorizeUrl`, `exchangeCode`, `fetchAuthorizedUser`, `DEFAULT_SCOPES`; `^0.3.0` adds `channel:read:goals` to `DEFAULT_SCOPES`
- `@overlive/se` — StreamElements adapter (`SEAdapter`, JWT-authenticated)

All four are published to npm and pinned via standard semver ranges in `packages/backend/package.json`. CI installs from the registry like any other dep.

## Local development against a local overlive checkout

When you want vspark to consume your local `~/projects/overlive/` working tree instead of the published packages — for cross-repo edits — use `pnpm link --global`. Do **not** edit `package.json` to point at the local path; it'll get committed and break CI.

One-time per overlive package you want linked:

```bash
cd ~/projects/overlive/packages/core && pnpm link --global
cd ~/projects/overlive/packages/twitch && pnpm link --global
cd ~/projects/overlive/packages/twitch-oauth && pnpm link --global
cd ~/projects/overlive/packages/se && pnpm link --global
cd ~/projects/overlive/packages/emotes && pnpm link --global
```

Then in vspark:

```bash
cd ~/projects/vspark
pnpm link --global @overlive/core @overlive/twitch @overlive/twitch-oauth @overlive/se @overlive/emotes
```

Gotchas:
- `pnpm install` (any kind) wipes the links. You have to re-run the second command after every install.
- Overlive's TS sources are linked directly; vspark will type-check against the local source, not the published `.d.ts`. Mismatches between published version and your local can mask compile errors until you publish.
- To go back to the published versions: `pnpm unlink --global @overlive/core ...` then `pnpm install`.

## Concepts

| Concept | Description |
|---------|-------------|
| App credential | Per-project Twitch dev-app: `client_id` + `client_secret` + `redirect_uri`. Stored plaintext (single-user assumption — see ARCHITECTURE Future Features). |
| Account | A logged-in identity: Twitch channel (OAuth) or SE connection (JWT). Owned by a project. Twitch rows reference an `app_credential_id`; SE rows leave it NULL. |
| OverliveManager | Backend singleton (init'd in `src/index.ts`). Owns one shared `OverliveKit` **per loaded project**, registers one adapter per account row, fans inbound events into running project-scoped logic (via `logicManager`). |
| `Account` port | Signal-graph value port (`Account` in `SignalTypeMap`, colour `#9146ff` in `SIGNAL_TYPE_COLORS`). Resolves to an account row id at runtime; consumed by every Overlive event node. |

## DB

Two migrations, both per-project, both cascade on project delete.

### `overlive_app_credentials` — migration 012

| Column | Notes |
|---|---|
| `id`, `project_id`, `label` | |
| `client_id`, `client_secret` | Plaintext today. |
| `redirect_uri` | Whatever the user registered at dev.twitch.tv (may be a tunnel domain, not this backend's origin). |
| `created_at`, `updated_at` | |

### `overlive_accounts` — migration 013

| Column | Notes |
|---|---|
| `id`, `project_id`, `label` | |
| `platform` | `twitch` | `streamelements` |
| `app_credential_id` | FK to `overlive_app_credentials(id)` ON DELETE SET NULL. NULL for SE rows. |
| `credentials` | JSON. Shape depends on platform: Twitch `{ accessToken, refreshToken, scopes[], expiresAt? }`, SE `{ jwt, channelId }`. |
| `broadcaster_id`, `broadcaster_login` | Twitch user_id + login, or SE channel id (login NULL). |
| `status` | Last known: `connected | connecting | reconnecting | disconnected | error | needs_reauth`. |
| `status_reason` | `AdapterStateReason` (e.g. `token_revoked`, `scope_missing`) when error/needs_reauth. |
| `status_message` | Free-form. |

## REST surface

### `routes/overlive-accounts.ts` — CRUD

| Method + path | Purpose |
|---|---|
| `GET  /api/projects/:projectId/overlive-app-credentials` | List apps. |
| `POST /api/projects/:projectId/overlive-app-credentials` | Register an app (`label`, `clientId`, `clientSecret`, `redirectUri`). |
| `PUT  /api/overlive-app-credentials/:id` | Patch any field. |
| `DELETE /api/overlive-app-credentials/:id` | Delete app (referencing accounts have `app_credential_id` nulled by the FK). |
| `POST /api/projects/:projectId/overlive-app-credentials/copy-from/:sourceProjectId` | Copy all apps from another project (new ids, original labels). UX shortcut so users don't re-enter the same dev.twitch.tv app per project. |
| `GET  /api/projects/:projectId/overlive-accounts` | List accounts. |
| `POST /api/projects/:projectId/overlive-accounts` | Manual create — rarely used for Twitch (prefer OAuth flow); the only way to add SE (`{ platform: 'streamelements', label, credentials: { jwt, channelId } }`). |
| `PUT  /api/overlive-accounts/:id` | Patch label / credentials / status fields. Triggers `OverliveManager.refreshProject()`. |
| `DELETE /api/overlive-accounts/:id` | Calls `OverliveManager.beforeAccountDelete()` first (revokes Twitch tokens, removes adapter), then deletes the row, then reconciles the kit. |

### `routes/overlive-auth.ts` — OAuth

| Method + path | Purpose |
|---|---|
| `GET /api/auth/twitch/start?projectId=&appCredentialId=[&accountId=]` | Mint CSRF state, return `{ authorizeUrl }` for the popup to navigate to. `forceVerify` is set only when `accountId` is present (reconnect flow). |
| `GET /api/auth/twitch/callback?code=&state=` | Verify state, exchange code → tokens, fetch user identity, insert (or update if `accountId` was carried in state) the row, return an HTML page that posts to `window.opener` and auto-closes. |

OAuth flow shape:

- CSRF state is held in an **in-memory map** with 10-minute TTL (`pendingStates`, gc'd lazily). Multi-instance backends would need a shared store — flagged.
- Callback HTML posts `{ source: 'overlive-oauth', payload: { ok, accountId?, login?, displayName?, message? } }` to `window.opener` and `window.close()`s on success.
- **Reconnect** uses the same endpoint with an `accountId` query param. The callback updates the row in place — **id stays stable** so any signal graph referencing the account by id keeps working.

## OverliveManager — `overlive/manager.ts`

One `OverliveKit` per loaded project, lazily instantiated on first account or first project-scoped-logic reference. Account row id is the kit's adapter `instanceId`.

Lifecycle hooks:

- `startAll()` — boot-time. Loads `DISTINCT project_id FROM overlive_accounts` and calls `refreshProject(id)` for each, so the adapters register and connect at boot. (It previously only called `ensureProject`, which creates the kit and wires the event listener but never registers/connects any adapter — so on a fresh boot no adapter ever connected, no EventSub subscriptions were made, and no events arrived. Fixed by routing through `refreshProject`.)
- `refreshProject(projectId)` — reconciles registered adapters with the current account rows. Idempotent. Called after every account mutation. Tears down the kit if no accounts remain or the project is inactive ([projects.md](projects.md)).
- `beforeAccountDelete(accountId)` — removes adapter from the kit; for Twitch rows with an app credential, calls `revokeAccessToken({ clientId, accessToken })` from `@overlive/twitch-oauth` (best-effort) before the row is dropped.
- `close()` — stops the shoutout queue's timers, then disconnects all kits.

State + token persistence:

- `kit.on('adapter.state', snap => ...)` translates `AdapterStateSnapshot.state` (+`reason`) into the column-shaped `status` and writes `status` / `status_reason` / `status_message` back to `overlive_accounts`. Then publishes an `overlive_account` status document (`server_status`, `{ accountId, status, reason, message }`; see [mesh.md](mesh.md#runtime-state-the-runtime-channel)), which the frontend feeder applies to the account list.
- `onTokenRefreshed` callback on `TwitchAdapter` persists rotated `{ accessToken, refreshToken, expiresAt }` back to `credentials` so refresh survives restarts.

Event routing:

- `kit.onAny(event => routeEvent(projectId, event))`.
- `routeEvent` walks `logicManager.iterateNodes()`, skips logic from other projects, matches `node.kind` against the `OVERLIVE_KIND_BY_EVENT` table (e.g. `chat.message` → `overlive_chat_message`), then filters by the node's `account` (must match `event.sourceInstanceId`; empty or an unresolved `__preset:*` placeholder = the project's default account) and optional `channel` (lowercased, empty = any). Both are resolved as the node would pull them (`routingConfig` → `logicManager.pullInput`): a wired port wins — e.g. a `settings` node reading an Action's `account` setting — else the inline `defaultConfig` value, the same rule the HotkeyManager applies to combos. (Before the Actions chat kinds, routing read `defaultConfig` only, so a wired account was ignored.) Matching nodes get the event fired into their `event` input port via `logicManager.fire(graphId, nodeId, 'event', mkEvent(event))` (the `graphId` param keeps its substrate name).
- The event MUST be wrapped with `mkEvent(event)` from `@vspark/shared/signal` before firing. The node helper `_helpers.ts handleOverliveEvent` reads `inputs.event.payload` (the signal engine's `Event<T>` envelope). Firing the raw overlive event (which has no `.payload`) made every node see `undefined` and emit empty outputs — the bug that `mkEvent` fixes.
- Per-event filtering on top of this (command name, reward id, tier, etc.) happens inside the node's `execute()`.

Creator goals (`refreshGoals(accountId)`):

- Goal events only arrive when a goal changes, so the manager also fetches the account's active goals (`adapter.rest.getGoals()`) and routes each into the project's `overlive_goal` nodes as a synthetic `goal` event with `phase: 'progress'`. This runs when an account's state becomes `connected`, and when an `overlive_goal` node binds (graph start) or its `refresh` input fires.
- Quiet for non-Twitch accounts and adapters not registered yet. A failed fetch — e.g. a token issued before `channel:read:goals` was in `DEFAULT_SCOPES` — is warned once per account (until a fetch succeeds); the fix is to reconnect the account.
- On the EventSub side, overlive's scope pre-flight skips the `channel.goal.*` subscriptions for tokens without the scope, so older accounts keep working and simply get no goal events until reconnected.

## Signal node kinds (14)

All live under `signal/nodes/overlive/`. Every node shares the same port shape:

- **Value inputs**: `account: Account`, `channel: String`, plus event-specific filters where applicable.
- **Event input**: `event: Any` — entry point used by `OverliveManager.routeEvent`.
- **Outputs**: `event: Trigger` (fires on a matching delivery) + typed value ports for payload fields.

The shared `handleOverliveEvent(...)` helper in `signal/nodes/overlive/_helpers.ts` is the standard wrapper: on the `event` trigger path it unwraps the payload, runs the optional `matches` predicate, stores `setState(out)` and emits, on the pull path it returns the last-known state (or supplied empties).

| Kind | Source event | Filter inputs (beyond account/channel) | Notable outputs |
|---|---|---|---|
| `overlive_redemption` | Bits / channel points / tip / superchat | `currencyKind`, `rewardId` | `username`, `displayName`, `currencyKind`, `amount`, `rewardTitle`, `rewardId`, `redemptionId` (channel points: the event id, i.e. Twitch's redemption id), `message`, `data` (all outputs as one record) |
| `overlive_subscription` | New / resub | `tier`, `isGift`, `resub` (`''` any / `new` / `resub`), `minMonths` | `username`, `tier`, `months`, `streak`, `isGift`, `gifterDisplayName`, `message`, `data` (all outputs as one record) |
| `overlive_gift_bomb` | Multi-gift sub | `tier`, `size` (`single` / `multiple`), `minCount` | `gifterUsername`, `gifterDisplayName`, `count`, `tier`, `totalGifts`, `anonymous`, `data` (all outputs as one record, plus `username` / `displayName` aliases of the gifter) |
| `overlive_raid` | Incoming raid | — | `fromUsername`, `fromDisplayName`, `fromUserId` (raider's Twitch user id; empty when the event has none), `viewerCount`, `data` (all outputs as one record, plus `username` / `displayName` aliases of the raider) |
| `overlive_follow` | New follow | — | `username`, `displayName`, `data` (all outputs as one record) |
| `overlive_chat_message` | Chat message | (user/contains/badges via downstream nodes) | `username`, `displayName`, `text`, `html`, `color`, `isMod`, `isSub`, `isVip` (from badges), `isBroadcaster`, `isAction`, `isHighlighted`, `cheerAmount`, `data` (all outputs as one record) |
| `overlive_chat_command` | Chat message starting with the prefix | `command` (case-insensitive, no prefix; empty = any) | `command`, `args` (space-joined), `text`, `isMod`/`isSub`/`isVip`/`isBroadcaster` |
| `overlive_chat_delete` | Message deletion | — | `messageId`, `username` |
| `overlive_ad_start` | Ad break started | — | `durationSeconds`, `isAutomatic` |
| `overlive_ad_end` | Ad break ended | — | — |
| `overlive_ban` | User banned/timed out | — | `username`, `isPermanent`, `duration` |
| `overlive_stream_online` | EventSub `stream.online` | — | `startedAt` |
| `overlive_stream_offline` | EventSub `stream.offline` | — | — |
| `overlive_goal` | Twitch creator goal begin / progress / end, plus fetched current goals (see `refreshGoals` above) | `kind` (`follow`, `subscription`, `subscription_count`, `new_subscription`, `new_subscription_count`, `new_bit`, `new_cheerer`; empty = any); `refresh` event input re-fetches | `description`, `current`, `target`, `progress` (0–1), `active`, `achieved`, `kind`, `data`. An `end` for a different goal than the one shown doesn't clear it. |

`overlive_*` event currency-kind / reward-id / command / tier / `isGift` / `resub` / `minMonths` / `size` / `minCount` filters are read from `config.<field>` on `execute()` and short-circuit before `setState`/emit. See `chat_command.ts` for the canonical pattern.

The `Account` port type is registered in `packages/shared/src/signal/ports.ts` (`SignalTypeMap.Account: string`; colour `#9146ff` in `SIGNAL_TYPE_COLORS`, `signal/nodeClass.ts`). It is set today via the inline account dropdown in `SignalNodeCard` (the dropdown is data-bound to the editor store's `overliveAccounts`). The port type accepts a connected source, but there is no literal `account_value` node yet — connections from another node's `Account` output are the only non-inline source.

## Outbound actions

The integration is no longer inbound-only — outbound action nodes drive the
Twitch channel from a signal graph. They come in two flavours:

- **`overlive_send_chat`** — the original template-driven chat sender with
  dynamic value ports (described next).
- **24 fixed-port action nodes** (`actions_*.ts`) — the broad Twitch action
  surface backed by `@overlive/twitch` `0.3.0`'s `PlatformActions` capability
  (described in the "Twitch action nodes" subsection below).

### `overlive_send_chat`

`signal/nodes/overlive/send_chat.ts`
sends a chat message on `fire`. Its design mirrors `set_data`: a `template`
String input (config fallback `config.template`) plus user-defined labeled value
ports from `config.fields: string[]` — the dynamic-port shape is computed by
`inferSendChat` in `packages/shared/src/infer_nodes.ts` (registered under
`INFER_BY_KIND['overlive_send_chat']`, same `TRAILING_SLOT` mechanism). On fire
it substitutes each `${field}` in the template with the current value of the
like-named input (unknown placeholders → empty string), skips an empty result,
then calls `OverliveManager.sendChat(accountId, channel, text)`. The account
is the `account` port, else `config.account`, else — when both are empty — the
project's default account (`acctOrDefault` in `_actions.ts`, using the injected
`_projectId`); with no default account nothing is sent. Ports:
`fire` (Trigger), `account` (Account), `channel` (String), `template` (String),
N dynamic fields, output `sent` (Trigger).

`OverliveManager.sendChat` resolves the account row → project entry → live
adapter via the new `OverliveKit.adapter(instanceId)` accessor, and (Twitch only)
calls `adapter.sendChatMessage(text)` → Helix `POST /helix/chat/messages`
(`sender_id === broadcaster_id`). Best-effort: send errors are logged, never
thrown out of the node. `channel` is accepted for symmetry but is advisory today
(the Twitch adapter always posts to its own broadcaster channel).

Requires the **`user:write:chat`** Twitch scope, now included in
`@overlive/twitch-oauth` `DEFAULT_SCOPES`. Accounts connected before this scope
was added must be **reconnected** once (the existing Reconnect button) to grant
send permission. Implemented in `@overlive/twitch` (`TwitchRestClient.post` +
`sendChatMessage`, `TwitchAdapter.sendChatMessage`) and `@overlive/core`
(`OverliveKit.adapter`) — these require a published version bump before vspark CI
installs them from the registry.

### Twitch action nodes (26)

Backed by the `PlatformActions` capability interface introduced on the Twitch
adapter in `@overlive/twitch` `0.3.0`. Each node is a simple **fire-triggered**
node — `fire` (Trigger) in → `done` (Trigger) out — that reads its destination
`account` (port → `config.account` fallback via `acct()` in `_actions.ts`;
`overlive_redemption_status` alone also falls back to the project's default
account via `acctOrDefault`, like `overlive_send_chat` — the two nodes the
Actions templates send through; the others keep "no account → do nothing"),
coerces its remaining value ports, and calls the matching best-effort
`OverliveManager.<action>()` method. Action methods resolve the account's live
Twitch adapter (`OverliveKit.adapter(instanceId)`) and call the SDK; **errors are
logged and swallowed** (shared `run(accountId, action, fn)` helper in
`manager.ts`), so a misconfigured graph never throws out of the fire path. The
nodes have **no payload outputs** beyond `done`.

Source files group related actions; node labels/descriptions come from the
`@SignalNode` decorator (these nodes carry **no per-node i18n**):

| File | Kinds |
|---|---|
| `actions_chat.ts` | `overlive_announce`, `overlive_shoutout` (by broadcaster id), `overlive_shoutout_user` (by channel name, queued — see [Shoutout queue](#shoutout-queue)), `overlive_chat_color` |
| `actions_channel.ts` | `overlive_update_channel`, `overlive_stream_marker`, `overlive_commercial`, `overlive_snooze_ad` |
| `actions_points.ts` | `overlive_redemption_status` |
| `actions_moderation.ts` | `overlive_ban_user`, `overlive_unban`, `overlive_delete_message`, `overlive_chat_settings`, `overlive_warn`, `overlive_automod` |
| `actions_roles.ts` | `overlive_add_vip`, `overlive_remove_vip`, `overlive_add_moderator`, `overlive_remove_moderator` |
| `actions_interactive.ts` | `overlive_poll_create`, `overlive_poll_end`, `overlive_prediction_create`, `overlive_prediction_end`, `overlive_raid_start`, `overlive_raid_cancel` |
| `actions_dm.ts` | `overlive_whisper` |

Shared port-coercion helpers live in `signal/nodes/overlive/_actions.ts`
(`acct`, `strOf`, `numOf`, `toggle`, `durationSetting`, `splitList`). All 26 are
registered in `signal/registry.ts`. Tests:
`packages/backend/test/nodes.overlive.actions.test.ts` (20 tests).

> The ban **action** node is `overlive_ban_user` — deliberately distinct from the
> existing inbound `overlive_ban` **event** node, which would otherwise collide.

**Extending — add a new outbound action:** mirror an existing `actions_*.ts`
node. Define a `Node` subclass with the `fire`/`done` ports plus typed value
inputs, decorate it with `@SignalNode` (label + description live there, no i18n
key), add a best-effort `OverliveManager.<action>()` method wrapping the SDK call
in `run`, and register the class in `registry.ts`. Fixed-port action nodes
need **no `INFER_BY_KIND` entry** (only the dynamic `overlive_send_chat` does).

### Shoutout queue

`overlive/shoutoutQueue.ts` (`ShoutoutQueue`, one instance in
`OverliveManager`, state per account). Twitch allows one shoutout every 2 min
(`SHOUTOUT_GAP_MS`) and the same channel once every 60 min
(`SHOUTOUT_SAME_CHANNEL_MS`); a shoutout sent too soon is refused with HTTP
429. Twitch does not report when the last shoutout was, so the queue only
knows the shoutouts vspark sent.

Entry points in `manager.ts`:

- `shoutoutUser(accountId, user, { queue, maxWaitMs })` — used by
  `overlive_shoutout_user` (the Shoutout action step). Trims the name, strips
  a leading `@`, lower-cases it, looks it up with `adapter.rest.getUser(login)`;
  an unknown channel or a failed lookup is logged and sends nothing. Then it
  hands `{ id, name: displayName || login }` to the queue.
- `sendShoutout(accountId, toBroadcasterId)` — used by `overlive_shoutout` (by
  id). Goes through the queue with `queue: false` (one attempt, no waiting),
  so the queue records it for the next allowed time.
- `trySendShoutout` (the queue's `send`) calls `adapter.sendShoutout(id)` and
  maps errors with `outcomeOfError`: `Twitch API error: 429` → `too_soon`,
  anything else → `refused` (logged).
- `routeEvent`: a `stream.offline` event calls
  `shoutouts.streamOffline(event.sourceInstanceId)`, dropping that account's
  queue.

`overlive_shoutout_user` node: inputs `account`, `user` (String), `queue`
(Bool, default true), `maxWait` (Float, minutes, default 30; ≤ 0 or not a
number = no limit), each port → `config` fallback; `fire` → `done`. Empty
account or user does nothing. The manager call is not awaited (`done` emits
at once).

**Decided** (user, 2026-12-26; recorded in the file header and in
[actions.md](actions.md#raid--shoutout)): a too-soon shoutout waits in a
per-account queue for the next allowed time; queued shoutouts go out one at a
time; the queue is a step setting, default on (off: a refused shoutout is
skipped); queued shoutouts are dropped when the stream goes offline and each
after its maximum wait; the same channel queued twice is sent once; retries
and drops are only logged.

How it works (the file header marks these as inferred from the decisions,
not decided):

- A shoutout is sent at once when nothing is known against it. Its next
  allowed time is the latest of 2 min after the account's last shoutout,
  60 min after the last one to the same channel, and a `notBefore` time.
- With the queue on, the pump picks the pending shoutout allowed first (ties:
  the one queued first), so a channel waiting out its 60 min does not hold
  back others. It arms one timer for that time, or for the earliest deadline
  if sooner; expired entries are dropped (logged) on each pass.
- When Twitch answers 429 to one the queue expected to be allowed (a shoutout
  given outside vspark, e.g. `/shoutout` in chat), `notBefore` is set 2 min
  ahead and it retries then. Any other refusal (not live, unknown channel)
  drops it.
- With the queue off, one attempt is made (even if the queue knows it is too
  soon); a 429 is logged as skipped.
- The queue is in memory: a backend restart empties it. `close()` clears
  every timer.

Tests: `test/overlive.shoutoutQueue.test.ts` (the queue with injected clock
and timers), `test/overlive.shoutouts.test.ts` (through `OverliveManager`).

## Frontend — `components/editor/AccountsPanel.tsx`

The Accounts tab of the Settings window (formerly the standalone `OverliveAccountsModal.tsx`; see [frontend.md](frontend.md#settings-window--componentseditorsettingswindowtsx)). Opened via the top-bar Settings button or `windowsStore.openAccounts(provider)`. Two sections:

1. **Twitch Apps** — list with delete; `+ Register App` opens a sub-dialog with a 4-step walkthrough to dev.twitch.tv plus a "Copy from another project" picker.
2. **Accounts** — list with status pills (`Connected` / `Connecting…` / `Reconnecting…` / `Disconnected` / `Error` / `Needs Reauth`) colour-coded; `+ Twitch` launches OAuth (auto-picks the only registered app, or opens a picker dialog when multiple exist); `+ StreamElements` opens a JWT form. Each row has a `Reconnect` button when status is `error` or `needs_reauth` (Twitch only — fires the OAuth start endpoint with the existing `accountId`).

The panel mirrors its local `accounts` state into `catalogStore.overliveAccounts` so the signal-graph `Account` port dropdowns refresh without waiting for the next Editor mount. It also listens for `window` `message` events from the OAuth popup (`source: 'overlive-oauth'`) and refreshes the account list immediately on success.

## Chat history → feed overlay

Beyond the per-event `overlive_chat_message` node (latest message only),
`OverliveManager` keeps a bounded per-account **chat ring-buffer** and exposes it
through the `overlive_chat_feed` node (`update` event + `messages` list). This is
the chat-specific front of the generic data-channel / template-feed pipeline —
see [data-channels.md](data-channels.md).

## Security note

App secrets, OAuth refresh tokens, and SE JWTs are stored plaintext in SQLite under the current single-user assumption. See ARCHITECTURE.md "Future Features / Planned → Multi-user usage" — this MUST become encrypted-at-rest before any multi-user mode lands.

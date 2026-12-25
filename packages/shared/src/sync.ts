/**
 * vspark's legacy envelope bus: the wire envelope of the pre-mesh sync layer
 * (still used by the backend sync router, the multiplayer relay and the
 * frontend sync projections), its resource classes, and the legacy
 * SubscriptionHub.
 *
 * The mesh model (HLC, participant ids, addressing keys, grants,
 * subscriptions, the containment index) comes from `@fennsorenn/mesh`; import
 * it from there.
 *
 * Design: dev-notes/plans/unified-sync-layer.md
 */
import {
  parseKey,
  subscriptionMatches,
  type Grant,
  type HLC,
  type IsDescendant,
  type Subscription,
} from '@fennsorenn/mesh';

/** How a resource is delivered/persisted. See the design doc's "Delivery classes".
 *
 *  `event` is retained for back-compat but **deprecated**: the live-mesh design
 *  folds events into temporal `field` state — a retained, keyed
 *  "started at timestamp X" anchor (`TemporalAnchor`, @fennsorenn/mesh) that late
 *  joiners render in sync rather than a fire-and-forget command. New temporal
 *  state should use `field`. See dev-notes/plans/live-mesh.md. */
export type ResourceClass = 'document' | 'field' | 'stream' | 'event';

/** Mutation verbs carried on the wire. Not every class uses every op:
 *  document → upsert/remove · field → patch/remove · stream → frame · event → event. */
export type SyncOp = 'upsert' | 'remove' | 'patch' | 'frame' | 'event';

/** The one message shape for all synced state. */
export interface SyncEnvelope {
  /** resource type, e.g. 'scene_node' | 'override' | 'vmc_pose' */
  rtype: string;
  op: SyncOp;
  /** routing key for selective fan-out + snapshot grouping (e.g. sceneId). */
  scope?: string;
  /** entity id, composite field key, or stream key (see addressing helpers). */
  key: string;
  /** canonical DTO / value / frame. Omitted for `remove`. */
  data?: unknown;
  /** ordering/convergence stamp (Phase 4+; omitted for streams). */
  v?: HLC;
  /** originating peer id — echo + loop suppression (Phase 4+). */
  origin?: string;
  /** Fan-out routing hint for `remove` ops: the deleted entity's ancestor id
   *  chain (self first, up to the tree root), captured *before* deletion so
   *  subtree-scoped subscribers can still be resolved once the row is gone.
   *  Ignored by consumers that route by key. */
  route?: string[];
}

/** WS message kind that wraps every unified-sync envelope, so it coexists with
 *  the legacy bespoke message kinds during the migration. */
export const SYNC_MESSAGE_KIND = 'sync';

/** Single-node monotonic HLC source. Guarantees strictly increasing (t,c) even
 *  if the wall clock stalls or jumps backwards. Multi-peer merge (folding a
 *  remote stamp's time in) arrives with the server mesh (Phase 5). */
export function makeHlcClock(peerId: string): () => HLC {
  let lastT = 0;
  let lastC = 0;
  return () => {
    const now = Date.now();
    if (now > lastT) {
      lastT = now;
      lastC = 0;
    } else {
      lastC += 1;
    }
    return { t: lastT, c: lastC, n: peerId };
  };
}

/** Prefix-subscription match: is `key` covered by `prefix`?
 *  `''` / `'**'` match everything; a trailing `.*` / `.**` / `*` is treated as
 *  "this segment and below". Plain prefixes match by exact or `prefix:`/`prefix.`
 *  boundary so `scene_node:ab` doesn't accidentally match `scene_node:abc`. */
export function keyMatches(key: string, prefix: string): boolean {
  if (prefix === '' || prefix === '*' || prefix === '**') return true;
  const base = prefix.replace(/[.:]?\*+$/, '');
  if (key === base) return true;
  return key.startsWith(base + ':') || key.startsWith(base + '.');
}

/** Does a read grant cover an *entire* subscription, so it can be admitted
 *  once and never rechecked per write? Used by the legacy SubscriptionHub; a
 *  subscription without a root is never fully covered. */
export function grantCoversSubscription(
  g: Grant,
  sub: Subscription,
  isDescendant: IsDescendant
): boolean {
  if (!g.rights.read || !sub.root) return false;
  if (!sub.types.every((t) => g.types.includes(t))) return false;
  return (
    sub.root.id === g.root.id ||
    isDescendant(sub.root.rtype, sub.root.id, g.root.id)
  );
}

function sameSubscription(a: Subscription, b: Subscription): boolean {
  if (a.types.length !== b.types.length) return false;
  if (!a.types.every((t) => b.types.includes(t))) return false;
  if (!a.root || !b.root) return !a.root && !b.root;
  return a.root.rtype === b.root.rtype && a.root.id === b.root.id;
}

/** Holds admitted subscriptions per participant and routes writes to them.
 *  `grantsFor` + `isDescendant` are injected (the server's grant store + the
 *  containment index), keeping this reusable and unit-testable. */
export class SubscriptionHub {
  private readonly subs = new Map<string, Subscription[]>();

  constructor(
    private readonly grantsFor: (participant: string) => Grant[],
    private readonly isDescendant: IsDescendant
  ) {}

  /** Admit a subscription iff a read grant covers it. Returns whether admitted. */
  subscribe(participant: string, sub: Subscription): boolean {
    const grants = this.grantsFor(participant);
    if (!grants.some((g) => grantCoversSubscription(g, sub, this.isDescendant)))
      return false;
    const list = this.subs.get(participant) ?? [];
    if (!list.some((s) => sameSubscription(s, sub))) list.push(sub);
    this.subs.set(participant, list);
    return true;
  }

  unsubscribe(participant: string, sub: Subscription): void {
    const list = this.subs.get(participant);
    if (!list) return;
    const next = list.filter((s) => !sameSubscription(s, sub));
    if (next.length) this.subs.set(participant, next);
    else this.subs.delete(participant);
  }

  removeParticipant(participant: string): void {
    this.subs.delete(participant);
  }

  /** Participants who should receive a write to `key` (pure interest match).
   *  Legacy path (backend/src/sync/meshRouter.ts): its keys are
   *  `scene_node:<uuid>[:<subPath>]` and the ids hold no `:`, so `parseKey`
   *  splits them correctly. Mesh grant matching never parses keys. */
  route(key: string): string[] {
    const { rtype, id } = parseKey(key);
    const out: string[] = [];
    for (const [p, list] of this.subs)
      if (
        list.some((s) => subscriptionMatches(s, rtype, id, this.isDescendant))
      )
        out.push(p);
    return out;
  }

  /** Re-check a participant's admitted subscriptions against current grants;
   *  evict any no longer covered. Returns the dropped subscriptions. */
  revalidate(participant: string): Subscription[] {
    const list = this.subs.get(participant);
    if (!list) return [];
    const grants = this.grantsFor(participant);
    const kept: Subscription[] = [];
    const dropped: Subscription[] = [];
    for (const s of list)
      (grants.some((g) => grantCoversSubscription(g, s, this.isDescendant))
        ? kept
        : dropped
      ).push(s);
    if (kept.length) this.subs.set(participant, kept);
    else this.subs.delete(participant);
    return dropped;
  }

  subscriptionsOf(participant: string): Subscription[] {
    return [...(this.subs.get(participant) ?? [])];
  }

  /** Participants holding at least one admitted subscription. */
  participants(): string[] {
    return [...this.subs.keys()];
  }
}

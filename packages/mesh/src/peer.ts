/**
 * MeshPeer — the orchestrator. Owns the collections, the containment index,
 * the grant store, incoming subscriptions (routing), outgoing subscriptions
 * (interest), pending guarded writes (acks), and the transport links.
 *
 * Identical on every peer. Who decides a write is the home of the document's
 * tree (`deciderFor`); durability is app-side hydration/persistence taps.
 * See dev-notes/plans/mesh-sync-refactor.md §8.
 */
import {
  ContainmentIndex,
  isClientParticipant,
  participantServer,
  subscriptionMatches,
  compareHLC,
  evaluateAccess,
  granteeCandidates,
  randomUUID,
  type Grant,
  type GrantInput,
  type HLC,
  type Right,
} from '@vspark/shared/sync';
import {
  applyChains,
  GrantStore,
  grantOverlapsSubscription,
} from './grants.js';
import { ChannelRegistry, type ChannelProps } from './channels.js';
import { HlcClock } from './clock.js';
import { HOME_MODEL, HOME_RTYPE, type HomeDoc } from './home.js';
import {
  Collection,
  type CollectionConfig,
  type ModelDecl,
  type LocalWrite,
  type PeerCore,
  type RequestOutcome,
  type StoreView,
  type TxOp,
  type ValidateContext,
  type WriteHandle,
  type WriteOutcome,
} from './collection.js';
import { deepEqual, flattenToLeaves, getPath, setPath } from './paths.js';
import type { AppliedChange, DocState } from './replica.js';
import type { MeshTransport, PeerDirectory, PeerLink } from './transport.js';
import type {
  AckMsg,
  DeliveredGrant,
  DocOp,
  VersionMsg,
  MeshMessage,
  OpEnvelope,
  PongMsg,
  SignalMsg,
  SnapshotDoc,
  SnapshotTombstone,
  SubOkMsg,
  SubscribeMsg,
  SubscriptionRequest,
} from './wire.js';
import { MESH_PROTOCOL } from './wire.js';

import {
  BlobService,
  MemoryBlobStore,
  type BlobStore,
  type Hasher,
  type MeshBlobs,
} from './blobs.js';

export interface MeshPeerConfig {
  identity: { peerId: string; displayName?: string };
  /** Document types, declared once and shared by every peer (typically from
   *  app-wide shared code). `collection(rtype)` opens a declared type; what a
   *  peer passes there is added on top (its own checks, hooks). */
  models?: Record<string, ModelDecl<any>>;
  /** Channels beyond the built-in four, declared once like the models. */
  channels?: Record<string, ChannelProps>;
  transports?: MeshTransport[];
  /** Version of the application's models (and channels), declared next to
   *  them and bumped by hand on any change an older peer would misread. Both
   *  ends of a link must state the same one, like the mesh protocol; peers
   *  upgrade together. Default `'0'`. */
  modelsVersion?: string | number;
  /** Guarded-write ack timeout (ms) before the recency-gated local revert. */
  ackTimeoutMs?: number;
  /** Outgoing-subscription handshake timeout (ms). */
  subscribeTimeoutMs?: number;
  /** How long a new link waits for its first clock sample before we
   *  subscribe over it anyway (ms, default 1000). */
  clockHandshakeTimeoutMs?: number;
  /** Wall-clock source for the peer-clock sampler and write stamps (tests
   *  inject skew). */
  now?: () => number;
  /** Undo/redo log config. `depth` caps the per-peer stack (default 100);
   *  `policy` 'guarded' (default) skips an inverse when the doc's current
   *  committed value diverged from what this peer last left it at (a
   *  collaborator edited it since), 'naive' always applies (last-writer-wins). */
  undo?: { depth?: number; policy?: UndoPolicy };
  /** Where this peer keeps blob bytes (default: in memory, 256 MB, LRU). */
  blobStore?: BlobStore;
  /** Largest blob this peer stores or fetches (default 4 GiB). */
  maxBlobBytes?: number;
  /** Incremental SHA-256 for streamed blobs (default: @noble/hashes; a Node
   *  host may pass node:crypto). */
  hasher?: () => Hasher;
  /** Runs the taps of one set this peer decides as a unit: call `apply`
   *  inside a store transaction; if `apply` throws, roll the transaction
   *  back and rethrow. Default: `apply()`. Sets nest (the writes a tap
   *  issues join the set it runs in), so a host uses savepoints, not
   *  BEGIN. */
  commitSet?: (apply: () => void) => void;
}

export type UndoPolicy = 'guarded' | 'naive';

/** Kind of committed action recorded in the undo-log. */
export type UndoOp = 'created' | 'removed' | 'modified';

/** One reversible committed action on one document (per-peer undo-log entry).
 *  `before`/`after` are the committed (retained-channel, overlay-free) doc
 *  values around the action — `before === undefined` ⇒ created,
 *  `after === undefined` ⇒ removed. */
export interface UndoEntry {
  rtype: string;
  id: string;
  op: UndoOp;
  before: unknown;
  after: unknown;
}

/** A step of an undo action that is not a document write this peer made —
 *  e.g. files a server copied on this peer's request. Undo calls `undo`,
 *  redo calls `redo`; neither is checked against the guarded policy. They
 *  run while the inverse is replayed, so any committed write they make
 *  synchronously is not logged as a new action. */
export interface UndoStep {
  undo: () => void;
  redo: () => void;
}

export interface UndoStatus {
  canUndo: boolean;
  canRedo: boolean;
}

/** One user-level action: the committed writes {@link MeshPeer.batch} grouped
 *  together, undone/redone as a unit. A write made outside a batch is its own
 *  group of one. `placed` flips when the group reaches the undo stack — a batch
 *  whose writes are all rejected never lands there.
 *
 *  Membership is fixed when the write is issued, not when it is logged: with a
 *  remote decider the entry is only pushed on ack, so acks that arrive late
 *  or out of order still land in the right group. */
interface UndoGroup {
  entries: (UndoEntry | UndoStep)[];
  placed: boolean;
}

/** One applied write of an open set, kept to roll the set back. */
interface SetEntry {
  col: AnyCollection;
  id: string;
  pre: DocState<Record<string, unknown>>;
  channel: string;
  /** Pending ack of a write a remote home decides (a local set). */
  opId?: string;
  /** The index had no entry for `id` before this write: a rollback that
   *  leaves no document takes the entry out again. */
  unplace?: boolean;
}

/** A set of committed writes decided whole by one home: what one `batch`
 *  issues (also `removeTree`, an undo or redo), one incoming `tx`, or a
 *  single write; the writes a tap issues while a set this peer decides
 *  commits join that set (see `batch`). */
interface OpenSet {
  /** Who decides the set: that of its first guarded write. */
  decider?: string;
  /** Why the set was refused, once it was. */
  failed?: string;
  /** Applied writes, in order. */
  entries: SetEntry[];
  /** Local writes this peer decides: their outcomes, given out when the
   *  set closes. */
  settles: {
    resolve: (o: WriteOutcome) => void;
    outcome: WriteOutcome;
    undo?: UndoEntry;
    undoGroup?: UndoGroup | null;
  }[];
  /** `afterCommit` callbacks: run once the set is in, dropped if refused. */
  after: (() => void)[];
  /** How much of `txOut` was there when the set opened (see txMark). */
  mark: Map<string, number> | null;
  /** The envelopes of the set's own writes: what a refusal takes back out
   *  of `txOut` (the runtime and hydrate writes queued beside them stay). */
  envs: Set<OpEnvelope>;
}

/** Thrown out of `MeshPeerConfig.commitSet`'s `apply` to roll a refused
 *  set back. */
class SetRefused extends Error {}

/** A linked peer we don't talk to: its mesh protocol or models version
 *  differs from ours (see VersionMsg). */
export interface MeshIncompatible {
  id: string;
  /** `protocol`: another mesh version (or one from before the version message);
   *  `models`: same mesh, other application models. */
  reason: 'protocol' | 'models';
  /** What it said, when it said anything. */
  theirs?: { protocol: number; models: string };
}

export interface MeshStatus {
  peers: { id: string }[];
  /** Linked peers whose versions differ from ours: nothing is exchanged with
   *  them until one side upgrades. */
  incompatible: MeshIncompatible[];
  pendingAcks: number;
  /** Each subscription and the peers serving it right now: its path. */
  subscriptions: { sub: SubscriptionRequest; sources: string[] }[];
  /** Per participant whose server we are: who it gets data from directly. */
  direct: Record<string, string[]>;
}

export interface MeshSubscription {
  readonly sub: SubscriptionRequest;
  /** The peers currently serving this subscription. */
  sources(): string[];
  unsubscribe(): void;
}

type AnyCollection = Collection<Record<string, unknown>>;

interface PendingAck {
  col: AnyCollection;
  id: string;
  /** single-path patch target (corrections re-apply here). */
  path?: string;
  stamp: HLC;
  pre: DocState<Record<string, unknown>>;
  timer: ReturnType<typeof setTimeout>;
  resolve: (o: WriteOutcome) => void;
  /** Pending undo-log entry: pushed onto the undo stack only once the write is
   *  confirmed (acked/corrected), discarded on reject/timeout, so a rolled-back
   *  optimistic write never leaves a bogus undo action. */
  undo?: UndoEntry;
  /** The action this write belongs to (see `MeshPeer.batch`). */
  undoGroup?: UndoGroup | null;
}

/** One `subscribe()` call: what the caller wants, served by every source
 *  that holds it (see `sourcesFor`). The set of sources follows the grants
 *  and links this peer has; the caller keeps one handle throughout. */
interface Interest {
  id: string;
  sub: SubscriptionRequest;
  legs: Map<string, OutSub>;
  handle: MeshSubscription;
  /** Resolves the `subscribe()` promise once the first source answers. */
  resolve?: (s: MeshSubscription) => void;
}

/** The subscription as sent to one source. `waiting`: the source holds it
 *  until a grant covers it. */
interface OutSub {
  subId: string;
  peer: string;
  sub: SubscriptionRequest;
  interest: Interest;
  status: 'pending' | 'waiting' | 'active';
  timer?: ReturnType<typeof setTimeout>;
  /** Our clock when the subscription went out: anything held here with a
   *  newer stamp changed after it, so the snapshot cannot know about it
   *  (see dropAbsentRuntime). */
  sentAt: HLC;
}

interface InSub {
  subId: string;
  sub: SubscriptionRequest;
}

interface ClockState {
  seq: number;
  samples: { offset: number; rtt: number }[];
  offset: number;
  rtt: number | undefined;
  /** The link took part in the connect handshake: its first clock sample
   *  landed (or the wait for it timed out). Only then do we subscribe over
   *  it, so the first snapshot's clock fields are translated with a measured
   *  offset instead of the 0 fallback. */
  ready: boolean;
  timers: (ReturnType<typeof setTimeout> | ReturnType<typeof setInterval>)[];
}

/** Connect-time convergence burst: N extra pings, this many ms apart. */
const CLOCK_BURST = 4;
/** How long a new link waits for its first clock sample before subscribing
 *  anyway (a peer that never answers pings must still get data). */
const CLOCK_HANDSHAKE_TIMEOUT_MS = 1000;
const CLOCK_BURST_MS = 250;
/** Steady-state drift-tracking cadence. */
const CLOCK_INTERVAL_MS = 10_000;
/** Sliding sample window for the minimum-delay filter. */
const CLOCK_WINDOW = 8;

const uuid = (): string => randomUUID();

/** Does `g` let its grantee write document (rtype, id) in any way? The
 *  grantor checks the right a write needs itself; this only says whether
 *  writes to the document are its to decide. */
function writesEntity(
  g: Grant,
  rtype: string,
  id: string,
  isDescendant: (rtype: string, id: string, ancestor: string) => boolean
): boolean {
  return (
    (g.rights.update === true ||
      g.rights.create === true ||
      g.rights.delete === true) &&
    g.types.includes(rtype) &&
    (id === g.root.id || isDescendant(rtype, id, g.root.id))
  );
}

/** Do two grants (issued or to issue) say the same? Ids are compared too. */
function sameGrant(a: Grant | GrantInput, b: Grant | GrantInput): boolean {
  return (
    a.id === b.id &&
    a.grantee === b.grantee &&
    a.root.rtype === b.root.rtype &&
    a.root.id === b.root.id &&
    a.narrows === b.narrows &&
    a.types.length === b.types.length &&
    a.types.every((t) => b.types.includes(t)) &&
    (['read', 'update', 'create', 'delete'] as Right[]).every(
      (r) => !!a.rights[r] === !!b.rights[r]
    )
  );
}

export class MeshPeer implements PeerCore {
  readonly id: string;
  readonly clock: HlcClock;
  readonly channels = new ChannelRegistry();

  private readonly cfg: MeshPeerConfig;
  private readonly collections = new Map<string, AnyCollection>();
  // A participant's home counts as below its server's home: a walk that
  // reaches a participant address goes on at its server (coverage only).
  private readonly index = new ContainmentIndex(
    () => ({
      parentField: 'p',
      parentTypes: [],
      canBeRoot: true,
    }),
    {
      outerParent: (id) =>
        isClientParticipant(id) ? participantServer(id) : undefined,
    }
  );
  private readonly grantStore: GrantStore;
  /** Removed id → [id, ...ancestors] as they were at removal. The containment
   *  index forgets a removed entity; grants scoped to a subtree still need to
   *  know whether a tombstone falls inside it. */
  private readonly tombChains = new Map<string, string[]>();
  private readonly links = new Map<string, PeerLink>();
  /** participant → admitted incoming subscriptions (what we fan out to them). */
  private readonly inSubs = new Map<string, InSub[]>();
  /** Subscription legs we sent, by subId. */
  private readonly outSubs = new Map<string, OutSub>();
  private readonly interests = new Map<string, Interest>();
  /** Subscriptions we hold until a grant covers them, by sender. */
  private readonly pendingIn = new Map<string, SubscribeMsg[]>();
  /** Grants delivered to us, by the peer that delivered them. */
  private readonly received = new Map<string, DeliveredGrant[]>();
  /** Acks we wait for on behalf of the writer we forwarded a write for. */
  private readonly forwardedAcks = new Map<
    string,
    { to: string; timer: ReturnType<typeof setTimeout> }
  >();
  private readonly pendingAcks = new Map<string, PendingAck>();
  private readonly statusObservers: ((s: MeshStatus) => void)[] = [];
  private readonly transports: MeshTransport[];
  /** Per-link clock-sync state (offset/rtt estimates + sampler timers). */
  private readonly clocks = new Map<string, ClockState>();
  /** Presence documents we decide, by `rtype\0id`: the participant that
   *  wrote each (see ModelDecl.presence). */
  private readonly presenceOwners = new Map<string, string>();
  /** Our own presence documents, by `rtype\0id`: what we publish again when
   *  the link to the peer that decides them comes back. */
  private readonly heldPresence = new Map<
    string,
    { col: AnyCollection; id: string; doc: unknown }
  >();
  /** Links our held presence was published over since they came up. */
  private readonly presenceSent = new Set<string>();
  private readonly now: () => number;

  /** Unstamped-op identity: this instance's epoch + a running sequence. */
  private readonly epoch = Date.now() * 1000 + Math.floor(Math.random() * 1000);
  private seq = 0;
  /** Per origin: the (epoch, seq) window already applied (see alreadySeen). */
  private readonly seen = new Map<
    string,
    { qe: number; max: number; ids: Set<number> }
  >();
  /** Per participant whose server we are: who it reaches directly. */
  private readonly directLinks = new Map<string, Set<string>>();
  /** Rosters delivered to us, by sender (see RosterMsg). */
  private readonly rosters = new Map<string, string[]>();
  /** What we last told each peer, so an unchanged roster isn't resent. */
  private readonly rosterSent = new Map<string, string>();
  private readonly wantedObservers = new Set<(peers: string[]) => void>();
  private readonly signalObservers = new Set<
    (from: string, data: unknown) => void
  >();
  /** Requests awaiting a reply, by request id. */
  private readonly pendingRequests = new Map<
    string,
    {
      to: string;
      resolve: (o: RequestOutcome) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();

  /** Per-peer undo/redo log (committed writes only), one entry per action. */
  private readonly undoStack: UndoGroup[] = [];
  private readonly redoStack: UndoGroup[] = [];
  /** The batch currently open on this peer, if any (see `batch`). */
  private currentGroup: UndoGroup | null = null;
  private readonly undoDepth: number;
  private readonly undoPolicy: UndoPolicy;
  /** While replaying an inverse (undo) or forward (redo), local committed
   *  writes are NOT recorded — the stacks are moved explicitly instead. */
  private replayMode: 'none' | 'undo' | 'redo' = 'none';
  private readonly undoObservers: ((s: UndoStatus) => void)[] = [];
  private readonly blobService: BlobService;

  /** Links up whose version message we haven't matched yet: ours is sent, theirs not
   *  yet seen (see VersionMsg). Nothing else is sent or accepted on them. */
  private readonly opening = new Map<string, PeerLink>();
  /** A version message that arrived before the transport reported its link. */
  private readonly earlyVersion = new Map<string, VersionMsg>();
  /** Links whose versions differ from ours; kept unused. */
  private readonly incompatible = new Map<string, MeshIncompatible>();
  /** While a tx scope is open (see `txScope`): the stamped ops to send, per
   *  recipient, in issue order. */
  private txOut: Map<string, OpEnvelope[]> | null = null;
  /** While a tx is being applied: observer notifications, held until all of
   *  it is in (see `notifyLater`). */
  private heldNotes: (() => void)[] | null = null;
  /** Writes whose set the `beforeTx` hooks already saw (`removeTree` shows
   *  its whole set first), by `rtype\0id`. */
  private hooked: Set<string> | null = null;
  /** id → the rtype its declared parent names: how a walk up the index
   *  recognises a home it doesn't hold (see homeOf). */
  private readonly parentTypes = new Map<string, string>();
  /** The set being written or committed on this peer (see OpenSet). */
  private currentSet: OpenSet | null = null;
  /** While an incoming set this peer doesn't decide is applied: the
   *  `afterCommit` callbacks to run once it is in. */
  private afterQueue: (() => void)[] | null = null;
  /** Documents whose cached home was ambiguous, already warned about. */
  private readonly warnedHomes = new Set<string>();

  constructor(cfg: MeshPeerConfig) {
    this.cfg = cfg;
    this.id = cfg.identity.peerId;
    this.clock = new HlcClock(this.id, () => this.now());
    this.now = cfg.now ?? (() => Date.now());
    this.undoDepth = cfg.undo?.depth ?? 100;
    this.undoPolicy = cfg.undo?.policy ?? 'guarded';
    this.grantStore = new GrantStore(this.id, () => this.grantsChanged(), uuid);
    this.blobService = new BlobService(
      {
        id: this.id,
        upstream: () => this.upstream,
        linked: (p) => this.links.has(p),
        send: (p, m) => this.transmit(p, m),
        sendBinary: (p, frame) => {
          const link = this.links.get(p);
          if (!link?.sendBinary) return false;
          link.sendBinary(frame);
          return true;
        },
        // A peer that granted us a write on the document gets our writes whole
        // (see egress), so it may fetch what they reference too.
        canRead: (p, rtype, id) =>
          this.grantorOfWrite(p, rtype, id) || this.readable(p, rtype, id),
        retained: (ch) => this.channels.get(ch)?.retained ?? false,
        now: () => this.now(),
        uuid,
      },
      cfg.blobStore ?? new MemoryBlobStore(),
      { maxBlobBytes: cfg.maxBlobBytes, hasher: cfg.hasher }
    );
    for (const [name, props] of Object.entries(cfg.channels ?? {}))
      this.channels.define(name, props);
    // This peer's own home: the root of its tree. Put like a hydrate, before
    // any transport starts, so nothing is sent.
    if (
      cfg.models &&
      Object.prototype.hasOwnProperty.call(cfg.models, HOME_RTYPE)
    )
      throw new Error(`'${HOME_RTYPE}' is a built-in mesh type`);
    const displayName = cfg.identity.displayName;
    this.collection<HomeDoc>(HOME_RTYPE).put(
      {
        id: this.id,
        kind: participantServer(this.id) === this.id ? 'server' : 'client',
        ...(displayName ? { displayName } : {}),
      },
      { v: this.clock.tick() }
    );
    this.transports = [];
    for (const t of cfg.transports ?? []) this.addTransport(t);
  }

  /** The id of this peer's home document: its own address. */
  get homeId(): string {
    return this.id;
  }

  /** This peer's home document (see home.ts). */
  home(): HomeDoc {
    return this.collection<HomeDoc>(HOME_RTYPE).get(this.id)!;
  }

  /** Attach (and start) an additional transport — for links that only come up
   *  after peer creation (e.g. the WebRTC server mesh once signaling is configured). */
  addTransport(t: MeshTransport): void {
    this.transports.push(t);
    t.start({
      peerConnected: (peerId, link) => this.onPeerConnected(peerId, link),
      peerDisconnected: (peerId) => this.onPeerDisconnected(peerId),
      message: (peerId, msg) => this.onMessage(peerId, msg),
      binary: (peerId, frame) => {
        if (this.links.has(peerId)) this.blobService.handleFrame(peerId, frame);
      },
      directory: this.directory,
    });
  }

  /** What a dialing transport needs from us (see PeerDirectory). */
  private get directory(): PeerDirectory {
    return {
      self: this.id,
      wanted: () => this.wanted(),
      onWanted: (cb) => {
        this.wantedObservers.add(cb);
        return () => this.wantedObservers.delete(cb);
      },
      signal: (to, data) =>
        this.routeSignal({ t: 'signal', to, from: this.id, data }),
      onSignal: (cb) => {
        this.signalObservers.add(cb);
        return () => this.signalObservers.delete(cb);
      },
    };
  }

  // --- public API ----------------------------------------------------------------

  channel(name: string, props: ChannelProps): void {
    this.channels.define(name, props);
  }

  /** Content-addressed bytes on the mesh links (see blobs.ts). */
  get blobs(): MeshBlobs {
    return this.blobService;
  }

  /** The collection for `rtype`, opening it on first use. A type declared in
   *  `models` brings its declaration; `local` adds what only this peer
   *  contributes, and can only be given when the collection is opened. A
   *  local `validate` runs after the declared one, on its result. */
  collection<T extends object>(
    rtype: string,
    local?: CollectionConfig<T>
  ): Collection<T> {
    const open = this.collections.get(rtype);
    if (open) {
      if (local) throw new Error(`collection '${rtype}' already defined`);
      return open as unknown as Collection<T>;
    }
    local ??= {};
    // `home` is the mesh's own type (see home.ts), never an app model.
    const model = (
      rtype === HOME_RTYPE ? HOME_MODEL : this.cfg.models?.[rtype]
    ) as ModelDecl<T> | undefined;
    const cfg: CollectionConfig<T> = { ...model, ...local };
    if (model?.validate && local.validate) {
      const shared = model.validate;
      const own = local.validate;
      cfg.validate = (doc, ctx) => own(shared(doc, ctx), ctx);
    }
    const col = new Collection<T>(this, rtype, cfg);
    this.collections.set(rtype, col as unknown as AnyCollection);
    return col;
  }

  /** Single-cell sugar: a one-document collection of `{ id, value }` docs. */
  value<V>(
    rtype: string,
    id: string,
    cfg: CollectionConfig<{ id: string; value: V }> = {}
  ): MeshValue<V> {
    let col = this.collections.get(rtype) as
      | Collection<{ id: string; value: V }>
      | undefined;
    if (!col) col = this.collection<{ id: string; value: V }>(rtype, cfg);
    return new MeshValue(col, id);
  }

  /** The whitelist. Nothing is readable or writable by another participant
   *  without a grant (principle 9). */
  readonly grants = {
    /** Issue a grant (issuer: this peer). A grant with the id of one already
     *  issued replaces it. Returns the id. */
    grant: (g: GrantInput): string => {
      let id = '';
      this.batchGrants(() => {
        id = this.grantStore.add(g);
        this.renarrowForTabs();
      });
      return id;
    },
    revoke: (id: string): void => {
      this.batchGrants(() => {
        if (this.grantStore.remove(id)) this.renarrowForTabs();
      });
    },
    list: (): Grant[] => this.grantStore.list(),
    observe: (cb: (grants: Grant[]) => void): (() => void) =>
      this.grantStore.observe(cb),
  };

  /** Declare interest in what `sub` selects. The mesh serves it from every
   *  peer that granted us read on it — over the most direct link there is —
   *  and keeps doing so as grants and links change. Resolves once the first
   *  source has sent its snapshot; a subscription no grant covers yet waits.
   *
   *  `opts.signal` ends the interest when aborted, at once, also while it
   *  still waits for its first source (the handle only exists after that):
   *  a snapshot that arrives later is not applied. The promise then resolves
   *  with the ended handle. */
  subscribe(
    sub: SubscriptionRequest,
    opts?: { signal?: AbortSignal }
  ): Promise<MeshSubscription> {
    const id = uuid();
    return new Promise<MeshSubscription>((resolve) => {
      const interest: Interest = {
        id,
        sub,
        legs: new Map(),
        resolve,
        handle: {
          sub,
          sources: () =>
            [...interest.legs.values()]
              .filter((l) => l.status === 'active')
              .map((l) => l.peer),
          unsubscribe: () => {
            this.interests.delete(id);
            for (const leg of interest.legs.values()) this.dropLeg(leg, true);
          },
        },
      };
      const signal = opts?.signal;
      if (signal) {
        const end = () => {
          interest.handle.unsubscribe();
          interest.resolve = undefined;
          resolve(interest.handle);
        };
        if (signal.aborted) return end();
        signal.addEventListener('abort', end, { once: true });
      }
      this.interests.set(id, interest);
      this.reconcileInterest(interest);
    });
  }

  /** Bring an interest's legs in line with its current sources. */
  private reconcileInterest(interest: Interest): void {
    const want = this.sourcesFor(interest.sub);
    for (const leg of [...interest.legs.values()])
      if (!want.has(leg.peer)) this.dropLeg(leg, true);
    for (const peer of want) {
      if (interest.legs.has(peer)) continue;
      const leg: OutSub = {
        subId: uuid(),
        peer,
        sub: interest.sub,
        interest,
        status: 'pending',
        sentAt: this.clock.tick(),
      };
      leg.timer = setTimeout(
        () => this.dropLeg(leg, true),
        this.cfg.subscribeTimeoutMs ?? 10_000
      );
      interest.legs.set(peer, leg);
      this.outSubs.set(leg.subId, leg);
      this.transmit(peer, { t: 'sub', subId: leg.subId, sub: leg.sub });
    }
  }

  private reconcileInterests(): void {
    for (const interest of this.interests.values())
      this.reconcileInterest(interest);
  }

  private dropLeg(leg: OutSub, tellSource: boolean): void {
    clearTimeout(leg.timer);
    this.outSubs.delete(leg.subId);
    leg.interest.legs.delete(leg.peer);
    if (tellSource) this.transmit(leg.peer, { t: 'unsub', subId: leg.subId });
  }

  /** The linked peers that can serve `sub`: those that granted us read on any
   *  of it, and their own participants (who serve on their server's behalf
   *  over a direct link). Never another tab of our own server: we meet those
   *  through it. */
  private sourcesFor(sub: SubscriptionRequest): Set<string> {
    const out = new Set<string>();
    const ownServer = participantServer(this.id);
    // A root we don't hold yet can't be placed here: see subCovered.
    for (const g of this.receivedGrants()) {
      if (!this.subCovered([g], sub)) continue;
      for (const peer of this.links.keys()) {
        if (peer === this.id) continue;
        // Not before the link's first clock sample (see ClockState.ready).
        if (!this.clocks.get(peer)?.ready) continue;
        if (peer === g.issuer) out.add(peer);
        else if (
          participantServer(peer) === g.issuer &&
          participantServer(peer) !== ownServer
        )
          out.add(peer);
      }
    }
    return out;
  }

  status(): MeshStatus {
    return {
      peers: [...this.links.keys()].map((id) => ({ id })),
      incompatible: [...this.incompatible.values()],
      pendingAcks: this.pendingAcks.size,
      subscriptions: [...this.interests.values()].map((i) => ({
        sub: i.sub,
        sources: i.handle.sources(),
      })),
      direct: Object.fromEntries(
        [...this.directLinks].map(([p, peers]) => [p, [...peers]])
      ),
    };
  }

  // --- direct links: who may dial whom ----------------------------------------
  //
  // A participant links directly to the participants of servers its server
  // shares with (principle 8). Servers know their own participants (their
  // links); they tell each other, and their own participants, in RosterMsg.

  /** Does a grant connect us with server `peer`, either way? */
  private sharesWith(peer: string): boolean {
    if (this.grantStore.for(peer).length) return true;
    return (this.received.get(peer) ?? []).some((g) => g.kind === 'yours');
  }

  /** The roster `peer` gets from us: our own participants if it is a server
   *  we share with; everyone the servers we share with reported if it is one
   *  of our participants; nothing otherwise. */
  private rosterFor(peer: string): string[] {
    if (peer === this.id || this.upstream) return [];
    if (participantServer(peer) === this.id) {
      const out = new Set<string>();
      for (const [server, list] of this.rosters)
        if (this.links.has(server) && this.sharesWith(server))
          for (const p of list) if (participantServer(p) === server) out.add(p);
      return [...out].sort();
    }
    if (participantServer(peer) !== peer || !this.sharesWith(peer)) return [];
    return [...this.links.keys()]
      .filter((p) => p !== this.id && participantServer(p) === this.id)
      .sort();
  }

  private sendRosters(): void {
    for (const peer of this.links.keys()) {
      const peers = this.rosterFor(peer);
      const key = peers.join('\n');
      if (this.rosterSent.get(peer) === key) continue;
      this.rosterSent.set(peer, key);
      this.transmit(peer, { t: 'roster', peers });
    }
  }

  private handleRoster(senderId: string, peers: string[]): void {
    this.rosters.set(senderId, peers);
    if (senderId === this.upstream) this.notifyWanted();
    else this.sendRosters();
  }

  /** Who we may link to directly: what our server reported. */
  private wanted(): string[] {
    const up = this.upstream;
    return up ? (this.rosters.get(up) ?? []) : [];
  }

  private notifyWanted(): void {
    const peers = this.wanted();
    for (const cb of [...this.wantedObservers]) cb(peers);
  }

  /** Pass link-setup data toward `msg.to`. Only the participant itself or its
   *  own server vouches for `from`; our own server is trusted to have checked. */
  private routeSignal(msg: SignalMsg, senderId?: string): void {
    if (senderId !== undefined) {
      const vouched =
        senderId === msg.from ||
        senderId === participantServer(msg.from) ||
        senderId === this.upstream;
      if (!vouched) return;
    }
    if (msg.to === this.id) {
      for (const cb of [...this.signalObservers]) cb(msg.from, msg.data);
      return;
    }
    const hop = this.nextHop(msg.to, senderId);
    if (hop) this.transmit(hop, msg);
  }

  // --- undo / redo ------------------------------------------------------------
  //
  // Per-peer, committed-only. Every committed write this peer authors logs a
  // { before, after } entry (see localWrite). `undo()` re-emits the inverse as
  // a fresh committed write — so propagation, persistence, and collaboration-
  // safety fall out of the normal write path + HLC LWW, with no bespoke
  // protocol. Preview/ephemeral writes are never logged (the commit is the
  // action boundary), so gizmo-drag coalescing is a non-issue.

  /** Run `fn`, grouping every committed write it issues into ONE set: one
   *  undo action, one message per recipient, decided whole by one home.
   *
   *  For edits that are conceptually single but structurally several — deleting
   *  a node and its descendants, or reparenting a node's children before
   *  removing it — so the user undoes the action, not its individual writes.
   *  Nested batches join the outer one.
   *
   *  The home of the set's documents decides it whole (see `deciderFor`):
   *  every write of it is accepted, or none is, and the handles settle
   *  together. A write that would take the set to a second home refuses all
   *  of it at once (`cross-home`): what was applied of it is rolled back here
   *  and none of it is sent. So does any other refusal of one of its writes
   *  on this peer (a check, a hook, a missing grant, an unreachable home, a
   *  tap that throws where this peer decides). Unstamped writes (previews,
   *  commands) and runtime writes are not part of the decision: they go out
   *  as they are issued and a refusal doesn't recall them.
   *
   *  If `fn` throws, what it issued before the throw is committed as a set,
   *  then the error is rethrown. Only what `fn` issues synchronously is in
   *  the set: a write after an `await` is a set of its own. */
  batch<T>(fn: () => T): T {
    const run = (): T => {
      if (this.currentGroup) return fn(); // nested: join the open action
      const group: UndoGroup = { entries: [], placed: false };
      this.currentGroup = group;
      try {
        return fn();
      } finally {
        this.currentGroup = null;
      }
    };
    return this.currentSet ? run() : this.runLocalSet(run);
  }

  /** Run `fn` with a local set open (see `batch`), inside a tx scope and
   *  `MeshPeerConfig.commitSet`: close it — or roll it back — when `fn`
   *  returns, then run its `afterCommit` callbacks. */
  private runLocalSet<T>(fn: () => T): T {
    let after: (() => void)[] = [];
    try {
      return this.txScope(() => {
        const set: OpenSet = {
          entries: [],
          settles: [],
          after: [],
          mark: this.txMark(),
          envs: new Set(),
        };
        const outer = this.currentSet;
        this.currentSet = set;
        let result: T | undefined;
        let threw = false;
        let error: unknown;
        try {
          this.commitSet(() => {
            try {
              result = fn();
            } catch (e) {
              threw = true;
              error = e;
            }
            if (set.failed) throw new SetRefused(set.failed);
          });
        } catch (e) {
          if (!(e instanceof SetRefused)) this.failSet(set, errMsg(e));
        } finally {
          this.currentSet = outer;
        }
        if (!set.failed) after = this.closeSet(set);
        if (threw) throw error;
        return result as T;
      });
    } finally {
      for (const f of after) this.runAfter(f);
    }
  }

  private commitSet(apply: () => void): void {
    if (this.cfg.commitSet) this.cfg.commitSet(apply);
    else apply();
  }

  /** A set is in: give out the outcomes of its local writes this peer
   *  decided (logging their undo entries). Returns its `afterCommit`
   *  callbacks. */
  private closeSet(set: OpenSet): (() => void)[] {
    for (const s of set.settles) {
      if (s.undo) this.pushUndo(s.undo, s.undoGroup);
      s.resolve(s.outcome);
    }
    set.settles = [];
    return set.after;
  }

  /** Refuse an open set: roll back every write of it applied here (newest
   *  first), drop its pending acks, take what it queued in `txOut` back out,
   *  and settle its local writes `rejected` with `reason`. Later writes of
   *  the set are refused as they come. */
  private failSet(set: OpenSet, reason: string): void {
    if (set.failed !== undefined) return;
    set.failed = reason;
    const pending: PendingAck[] = [];
    for (let i = set.entries.length - 1; i >= 0; i--) {
      const e = set.entries[i];
      if (e.opId !== undefined) {
        const p = this.pendingAcks.get(e.opId);
        if (p) {
          clearTimeout(p.timer);
          this.pendingAcks.delete(e.opId);
          pending.push(p);
        }
      }
      this.restoreEntry(e);
    }
    for (const p of pending.reverse())
      p.resolve({ status: 'rejected', reason, current: p.col.get(p.id) });
    for (const s of set.settles) s.resolve({ status: 'rejected', reason });
    set.entries = [];
    set.settles = [];
    set.after = [];
    this.txTruncate(set.mark, set.envs);
    set.envs.clear();
  }

  /** Put a document back as it was before a write of a refused set. */
  private restoreEntry(e: SetEntry): void {
    const restored = e.col.replica.restoreState(e.id, e.pre, {
      origin: this.id,
      channel: e.channel,
    });
    const doc = e.col.replica.raw(e.id);
    if (doc !== undefined)
      this.indexUpsert(e.col.rtype, e.id, e.col.cfg.parent?.(doc) ?? null);
    else if (e.unplace && this.index.rtypeOf(e.id) === e.col.rtype)
      this.indexRemove(e.id);
    this.notifyLater(() => e.col.notify(restored));
  }

  /** Run `fn` once the set being committed on this peer is in (all of its
   *  taps succeeded); dropped if the set is refused. Outside a set, runs at
   *  once. For side effects of a write that must not happen for a write
   *  that doesn't stand (see ValidateContext.afterCommit). */
  afterCommit(fn: () => void): void {
    const q = this.currentSet?.after ?? this.afterQueue;
    if (q) q.push(fn);
    else this.runAfter(fn);
  }

  private runAfter(fn: () => void): void {
    try {
      fn();
    } catch (e) {
      console.error('[mesh] afterCommit callback failed:', e);
    }
  }

  /** Run `fn`, holding back every stamped op it sends; when it returns, each
   *  recipient gets its ops in order — as ONE `tx` when there are several, as a
   *  single op otherwise. Nested scopes join
   *  the outer one. Writes still apply locally as they are issued, and
   *  unstamped ops (previews, commands) still go out at once. Only what `fn`
   *  issues synchronously is held: a write after an `await` goes on its own. */
  private txScope<T>(fn: () => T): T {
    if (this.txOut) return fn();
    const out = new Map<string, OpEnvelope[]>();
    this.txOut = out;
    try {
      return fn();
    } finally {
      this.txOut = null;
      for (const [peer, ops] of out)
        if (ops.length > 1) this.transmit(peer, { t: 'tx', ops });
        else for (const op of ops) this.transmit(peer, op);
    }
  }

  /** How much is queued in the open tx scope, per recipient. */
  private txMark(): Map<string, number> | null {
    if (!this.txOut) return null;
    return new Map([...this.txOut].map(([peer, ops]) => [peer, ops.length]));
  }

  /** Take back out of the open tx scope the envelopes in `envs` that were
   *  queued after `mark`; what else was queued since stays. */
  private txTruncate(
    mark: Map<string, number> | null,
    envs: Set<OpEnvelope>
  ): void {
    if (!this.txOut || !envs.size) return;
    for (const [peer, ops] of [...this.txOut]) {
      const keep = mark?.get(peer) ?? 0;
      const rest = ops.slice(keep).filter((env) => !envs.has(env));
      ops.length = keep;
      ops.push(...rest);
      if (!ops.length) this.txOut.delete(peer);
    }
  }

  /** PeerCore: run an observer notification now, or once the tx being
   *  applied is all in. */
  notifyLater(fn: () => void): void {
    if (this.heldNotes) this.heldNotes.push(fn);
    else fn();
  }

  /** Show a set of committed writes to the `beforeTx` hooks of the
   *  collections it touches (each hook sees the whole set). Throws what a
   *  hook throws. Returns the subtree roots the hooks asked to evict
   *  (see {@link TxVerdict}). */
  private runTxHooks(ops: TxOp[]): string[] {
    const rtypes = new Set(ops.map((o) => o.rtype));
    const ran = new Set<NonNullable<CollectionConfig<object>['beforeTx']>>();
    const evict: string[] = [];
    const tx = {
      evict: (rootId: string) => {
        if (!evict.includes(rootId)) evict.push(rootId);
      },
    };
    for (const rtype of rtypes) {
      const hook = this.collections.get(rtype)?.cfg.beforeTx;
      if (!hook || ran.has(hook)) continue;
      ran.add(hook);
      hook(ops, tx);
    }
    return evict;
  }

  /** `roots` and everything under them, as the index places it now. */
  private subtreesOf(roots: readonly string[]): Set<string> {
    const ids = new Set<string>();
    for (const root of roots)
      for (const id of this.postOrder(root)) ids.add(id);
    return ids;
  }

  /** `rootId` and everything under it in the (cross-type) containment tree,
   *  children before parents. */
  private postOrder(rootId: string): string[] {
    const order: string[] = [];
    const seen = new Set<string>();
    const walk = (id: string): void => {
      if (seen.has(id)) return;
      seen.add(id);
      for (const c of this.index.childrenOf(id)) walk(c);
      order.push(id);
    };
    walk(rootId);
    return order;
  }

  /** Drop `rootId` and everything under it from THIS peer's replica without
   *  removing it anywhere: the documents, their stamps and any tombstones
   *  for them go, as if this peer had never held them. Nothing is sent
   *  toward whoever decides them, so they live on there, and a later
   *  subscription or mount brings them back with nothing here to out-stamp
   *  them.
   *
   *  Observers see a `remove` change marked `evicted` (no stamp); the
   *  persistence taps get it too, so a durable peer drops its stored copy —
   *  and writes no tombstone. This peer's own participants (its tabs) are
   *  told to evict the same documents.
   *  Undo history is left alone. Returns the evicted ids, children first.
   *
   *  A `beforeTx` hook asks for this instead of a set's writes with
   *  `tx.evict(rootId)` (see TxVerdict in collection.ts). */
  evict(rootId: string): string[] {
    const docs: { rtype: string; id: string }[] = [];
    for (const id of this.postOrder(rootId)) {
      const rtype = this.index.rtypeOf(id);
      if (rtype) docs.push({ rtype, id });
    }
    this.evictDocs(docs);
    return docs.map((d) => d.id);
  }

  private evictDocs(docs: readonly { rtype: string; id: string }[]): void {
    for (const { rtype, id } of docs) {
      const col = this.collections.get(rtype);
      const chain = col ? col.ancestorChain(id) : [id];
      const had = col?.replica.evict(id) ?? false;
      this.indexRemove(id);
      this.tombChains.delete(id);
      if (!col || !had) continue;
      const change: AppliedChange<Record<string, unknown>> = {
        op: 'remove',
        id,
        origin: this.id,
        channel: col.retainedChannel ?? '',
        ancestors: chain.slice(1),
        evicted: true,
      };
      this.notifyLater(() => col.notify(change, chain));
      try {
        col.runTaps(change);
      } catch (e) {
        console.error(`[mesh] tap failed evicting ${rtype}:${id}:`, e);
      }
    }
    if (!docs.length) return;
    for (const p of this.links.keys())
      if (p !== this.id && participantServer(p) === this.id)
        this.transmit(p, { t: 'evict', docs: [...docs] });
  }

  /** Our server told us to evict documents (see EvictMsg). */
  private handleEvict(
    senderId: string,
    docs: { rtype: string; id: string }[]
  ): void {
    if (senderId !== this.upstream || !Array.isArray(docs)) return;
    this.evictDocs(
      docs.filter(
        (d) => d && typeof d.rtype === 'string' && typeof d.id === 'string'
      )
    );
  }

  private hasTxHooks(): boolean {
    for (const col of this.collections.values())
      if (col.cfg.beforeTx) return true;
    return false;
  }

  /** Remove `rootId` and every document under it in the (cross-type)
   *  containment tree — children before parents — as ONE undo action.
   *
   *  Behaviors, effects, clips and graphs hang off the node they belong to, so
   *  removing a node through this removes them too, each with its own
   *  tombstone, and a single undo brings the whole tree back. Removing only
   *  the root would leave its dependents alive in every replica with nothing
   *  to delete them.
   *
   *  Only document collections take part (a retained channel with authority
   *  acks); runtime state is cleaned up by whoever authored it. A root this
   *  peer no longer holds is skipped, so this also sweeps the dependents of a
   *  document that was just removed. */
  removeTree(rootId: string, opts?: { undo?: boolean }): WriteHandle[] {
    const order = this.postOrder(rootId);
    let removals: { col: AnyCollection; id: string }[] = [];
    for (const id of order) {
      const rtype = this.index.rtypeOf(id);
      const col = rtype ? this.collections.get(rtype) : undefined;
      if (!col?.retainedChannel || !col.replica.has(id)) continue;
      if (!this.channels.get(col.retainedChannel)?.ack) continue;
      removals.push({ col, id });
    }
    if (!removals.length) return [];
    // The hooks see the whole removal before any of it happens.
    const outer = this.hooked;
    const hooked = new Set(outer ?? []);
    const evicted: WriteHandle[] = [];
    if (this.hasTxHooks()) {
      const fresh = removals.filter(
        ({ col, id }) => !hooked.has(`${col.rtype}\0${id}`)
      );
      let evict: string[] = [];
      if (fresh.length)
        try {
          evict = this.runTxHooks(
            fresh.map(({ col, id }) => ({
              rtype: col.rtype,
              op: 'remove',
              id,
              origin: this.id,
            }))
          );
        } catch (e) {
          // Part of an open set: the refusal refuses all of it.
          if (this.currentSet) this.failSet(this.currentSet, errMsg(e));
          return removals.map(() =>
            done({ status: 'rejected', reason: errMsg(e) })
          );
        }
      // Evicted instead of removed: those removals are not made.
      if (evict.length) {
        const gone = this.subtreesOf(evict);
        for (const r of removals)
          if (gone.has(r.id)) evicted.push(done({ status: 'acked' }));
        removals = removals.filter((r) => !gone.has(r.id));
        for (const root of evict) this.evict(root);
      }
    }
    for (const { col, id } of removals) hooked.add(`${col.rtype}\0${id}`);
    this.hooked = hooked;
    try {
      return this.batch(() => {
        const handles: WriteHandle[] = [...evicted];
        // An earlier removal's side effects may have taken one already.
        for (const { col, id } of removals)
          if (col.replica.has(id))
            handles.push(
              col.remove(id, opts?.undo === false ? { undo: false } : undefined)
            );
        return handles;
      });
    } finally {
      this.hooked = outer;
    }
  }

  /** Log a step that isn't a document write (see {@link UndoStep}) into the
   *  open batch's action, or as an action of its own. */
  recordUndoStep(step: UndoStep): void {
    this.pushUndo(step, this.currentGroup);
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  undoStatus(): UndoStatus {
    return { canUndo: this.canUndo(), canRedo: this.canRedo() };
  }

  /** Re-emit the inverse of this peer's last committed action as a fresh
   *  committed write. Returns false when there's nothing to undo, the target
   *  collection is gone, or (guarded policy) a collaborator has since changed
   *  the doc — in which case the action is consumed without applying. */
  undo(): boolean {
    const group = this.undoStack.pop();
    if (!group) return false;
    // All-or-nothing: a partially applied action would leave the graph in a
    // state the user never authored (half a deleted subtree restored).
    const resolved = group.entries.map(resolveEntry(this.collections));
    // Policy is checked on the action's NET effect, not every write: an action that
    // touched one doc twice leaves only its final value on that doc, and the
    // intermediate state it passed through was never the committed state.
    const ok = this.groupPolicyAllows(resolved, 'last');
    if (ok) {
      this.replay('undo', () => {
        // Reverse order: children were removed before their parent, so the
        // parent must come back first.
        for (let i = resolved.length - 1; i >= 0; i--) {
          const r = resolved[i];
          if (r.step) r.step.undo();
          else this.applyInverse(r.col!, r.e!);
        }
      });
      this.redoStack.push(group);
    }
    this.notifyUndoObservers();
    return ok;
  }

  /** Re-apply the last undone action (forward direction). Same policy gate as
   *  `undo`, checked against the value the undo restored. */
  redo(): boolean {
    const group = this.redoStack.pop();
    if (!group) return false;
    const resolved = group.entries.map(resolveEntry(this.collections));
    // Mirror of undo: the pre-action value of each doc is the FIRST entry's
    // `before`, whatever the action did to it afterwards.
    const ok = this.groupPolicyAllows(resolved, 'first');
    if (ok) {
      this.replay('redo', () => {
        for (const r of resolved)
          if (r.step) r.step.redo();
          else this.applyForward(r.col!, r.e!);
      });
      this.undoStack.push(group);
    }
    this.notifyUndoObservers();
    return ok;
  }

  /** Drop the whole undo/redo history (e.g. on project/scene switch). */
  clearUndoHistory(): void {
    if (!this.undoStack.length && !this.redoStack.length) return;
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.notifyUndoObservers();
  }

  /** Fire on every change to `canUndo`/`canRedo` (button enablement). */
  onUndoChange(cb: (s: UndoStatus) => void): () => void {
    this.undoObservers.push(cb);
    return () => {
      const i = this.undoObservers.indexOf(cb);
      if (i >= 0) this.undoObservers.splice(i, 1);
    };
  }

  /** Log one confirmed write into its action. A group reaches the stack on its
   *  first confirmed write, so a batch whose writes all fail leaves no action;
   *  later writes of the same batch append to the group already in place. */
  private pushUndo(
    entry: UndoEntry | UndoStep,
    group?: UndoGroup | null
  ): void {
    const g = group ?? { entries: [], placed: false };
    g.entries.push(entry);
    if (!g.placed) {
      g.placed = true;
      this.undoStack.push(g);
      if (this.undoStack.length > this.undoDepth) this.undoStack.shift();
      // A new action invalidates the redo future — but only when the action
      // starts, not on every write that joins it.
      this.redoStack.length = 0;
    }
    this.notifyUndoObservers();
  }

  private replay(mode: 'undo' | 'redo', fn: () => void): void {
    this.replayMode = mode;
    try {
      // An action travels back as it went out: one set.
      this.runLocalSet(fn);
    } finally {
      this.replayMode = 'none';
    }
  }

  /** created → remove; removed/modified → restore the prior committed doc. */
  private applyInverse(col: AnyCollection, e: UndoEntry): void {
    if (e.op === 'created') col.remove(e.id);
    else col.set(e.id, '', e.before);
  }

  /** created/modified → re-apply the new doc; removed → remove again. */
  private applyForward(col: AnyCollection, e: UndoEntry): void {
    if (e.op === 'removed') col.remove(e.id);
    else col.set(e.id, '', e.after);
  }

  /** Guarded policy for a whole action: every doc it touched must still hold
   *  the value this peer left it at. `edge` picks which end of the action to
   *  compare — 'last' (undo: the doc as the action left it) or 'first' (redo:
   *  the doc as it was before the action). Docs touched more than once are
   *  collapsed so the action's intermediate states are never compared. */
  private groupPolicyAllows(
    resolved: Resolved[],
    edge: 'first' | 'last'
  ): boolean {
    const net = new Map<
      string,
      { e: UndoEntry; col: AnyCollection | undefined }
    >();
    for (const r of resolved) {
      if (!r.e) continue; // a step: never checked
      const key = `${r.e.rtype}\u0000${r.e.id}`;
      if (edge === 'last' || !net.has(key))
        net.set(key, { e: r.e, col: r.col });
    }
    for (const { e, col } of net.values()) {
      if (!col) return false;
      if (!this.policyAllows(col, e.id, edge === 'last' ? e.after : e.before))
        return false;
    }
    return true;
  }

  /** Guarded policy: apply only if the doc's current committed value still
   *  matches what this peer left it at. 'naive' always applies. */
  private policyAllows(
    col: AnyCollection,
    id: string,
    expected: unknown
  ): boolean {
    if (this.undoPolicy !== 'guarded') return true;
    return deepEqual(col.replica.raw(id), expected);
  }

  private notifyUndoObservers(): void {
    const s = this.undoStatus();
    for (const cb of [...this.undoObservers]) cb(s);
  }

  // --- peer clock translation ------------------------------------------------------
  //
  // NTP-style per-link sampler: a ping carries our send time; the pong echoes
  // it plus the peer's receive-time clock reading. Each sample estimates
  // `offset = tRemote + rtt/2 − now`; the estimate used is the sample with
  // the LOWEST rtt in a sliding window (minimum-delay filter — low-rtt
  // samples have the tightest asymmetry error bound). A short burst on
  // connect converges fast; a slow steady-state cadence tracks drift.
  // Consumers translate timestamps HOP-WISE: each relay rewrites a remote
  // timestamp into its own clock before forwarding, so only per-link offsets
  // are ever needed (no offset composition).

  /** Estimated `peerClock − localClock` for a connected peer (ms). Falls back
   *  to 0 (synchronized-clocks assumption) until the first sample lands or
   *  for unknown peers. */
  clockOffset(peerId: string): number {
    return this.clocks.get(peerId)?.offset ?? 0;
  }

  /** Best-sample round-trip time to a peer (ms), if measured. */
  clockRtt(peerId: string): number | undefined {
    return this.clocks.get(peerId)?.rtt;
  }

  /** Translate a timestamp taken on `peerId`'s clock into this peer's clock. */
  toLocalTime(peerId: string, remoteTs: number): number {
    return remoteTs - this.clockOffset(peerId);
  }

  /** Translate a local timestamp into `peerId`'s clock. */
  toPeerTime(peerId: string, localTs: number): number {
    return localTs + this.clockOffset(peerId);
  }

  private startClockSync(peerId: string): void {
    this.stopClockSync(peerId);
    const state: ClockState = {
      seq: 0,
      samples: [],
      offset: 0,
      rtt: undefined,
      ready: false,
      timers: [],
    };
    this.clocks.set(peerId, state);
    const ping = (): void => {
      state.seq++;
      this.sendTo(peerId, { t: 'ping', seq: state.seq, tSent: this.now() });
    };
    ping();
    // Convergence burst, then steady-state drift tracking.
    for (let i = 1; i <= CLOCK_BURST; i++)
      state.timers.push(setTimeout(ping, i * CLOCK_BURST_MS));
    state.timers.push(
      setTimeout(
        () => this.clockReady(peerId, state),
        this.cfg.clockHandshakeTimeoutMs ?? CLOCK_HANDSHAKE_TIMEOUT_MS
      )
    );
    const interval = setInterval(ping, CLOCK_INTERVAL_MS);
    state.timers.push(interval);
    // Don't hold a Node process open for drift tracking (no-op in browsers).
    for (const t of state.timers) (t as { unref?: () => void }).unref?.();
  }

  private stopClockSync(peerId: string): void {
    const state = this.clocks.get(peerId);
    if (!state) return;
    for (const t of state.timers)
      clearTimeout(t as ReturnType<typeof setTimeout>);
    this.clocks.delete(peerId);
  }

  private handlePong(senderId: string, msg: PongMsg): void {
    const state = this.clocks.get(senderId);
    if (!state) return;
    const now = this.now();
    const rtt = now - msg.tSent;
    if (rtt < 0) return; // clock stepped mid-flight — discard
    state.samples.push({ offset: msg.tRemote + rtt / 2 - now, rtt });
    if (state.samples.length > CLOCK_WINDOW) state.samples.shift();
    let best = state.samples[0];
    for (const s of state.samples) if (s.rtt < best.rtt) best = s;
    state.offset = best.offset;
    state.rtt = best.rtt;
    this.clockReady(senderId, state);
  }

  /** The handshake's clock step is done for a link: subscribe over it. */
  private clockReady(peerId: string, state: ClockState): void {
    if (state.ready || this.clocks.get(peerId) !== state) return;
    state.ready = true;
    this.reconcileInterests();
    this.republishPresence(peerId);
  }

  onStatus(cb: (s: MeshStatus) => void): () => void {
    this.statusObservers.push(cb);
    return () => {
      const i = this.statusObservers.indexOf(cb);
      if (i >= 0) this.statusObservers.splice(i, 1);
    };
  }

  close(): void {
    for (const t of this.transports) t.stop();
    for (const p of this.pendingAcks.values()) clearTimeout(p.timer);
    this.pendingAcks.clear();
    for (const r of this.pendingRequests.values()) clearTimeout(r.timer);
    this.pendingRequests.clear();
    for (const peerId of [...this.clocks.keys()]) this.stopClockSync(peerId);
    this.blobService.close();
  }

  // --- PeerCore (collection-facing) -------------------------------------------------

  connected(peerId: string): boolean {
    return this.links.has(peerId);
  }

  childrenIds(id: string, rtype: string): string[] {
    return this.index.childrenOf(id, rtype);
  }

  subtreeIds(rootId: string): string[] {
    return this.index.subtree(rootId);
  }

  parentIdOf(id: string): string | null {
    return this.index.parentOf(id) ?? null;
  }

  isDescendant = (childId: string, ancestorId: string): boolean =>
    this.index.isDescendant('', childId, ancestorId);

  indexUpsert(
    rtype: string,
    id: string,
    parent: { rtype: string; id: string } | null
  ): void {
    this.index.upsert(rtype, id, { p: parent?.id ?? null });
    if (parent) this.parentTypes.set(id, parent.rtype);
    else this.parentTypes.delete(id);
    this.tombChains.delete(id);
  }

  noteRemoved(id: string, chain: string[]): void {
    this.tombChains.set(id, chain);
  }

  /** @internal The chain (`id` first) a removed document had when it was
   *  removed; empty if none is recorded. */
  removedChainOf(id: string): readonly string[] {
    return this.tombChains.get(id) ?? [];
  }

  /** Containment check that also places tombstoned ids where they were:
   *  `childId` itself, or the first removed id on its way up (a document
   *  placed under a parent removed a moment ago, in the same set). */
  private readonly isDescendantOrWas = (
    rtype: string,
    childId: string,
    ancestorId: string
  ): boolean => {
    if (this.index.isDescendant(rtype, childId, ancestorId)) return true;
    const seen = new Set<string>();
    let cur: string | null | undefined = childId;
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const chain = this.tombChains.get(cur);
      if (chain) {
        if (chain.slice(cur === childId ? 1 : 0).includes(ancestorId))
          return true;
        // A chain that ends at a participant's home goes on at its server.
        const top = chain[chain.length - 1];
        return (
          top !== undefined &&
          isClientParticipant(top) &&
          participantServer(top) === ancestorId
        );
      }
      cur = this.index.parentOf(cur);
    }
    return false;
  };

  // --- mounts ------------------------------------------------------------------
  //
  // A MOUNT is not a reconnect. Reconnecting peers share history and comparable
  // clocks, so ordinary LWW reconciles them. Mounting brings in a tree this peer
  // has no history with — and if it once held those ids and deleted them, its
  // tombstones out-stamp the author's live documents: the mount lands empty, and
  // the mutual subscription then propagates those tombstones back and deletes
  // the author's scene.
  //
  // So a mount records WHEN it happened, and documents in the mounted scope
  // reconcile against `max(write stamp, mount stamp)`.
  //
  // The stamp is LOCAL METADATA on the mount, never written to the documents.
  // Re-stamping them would work and would break "a document has exactly one
  // truth" — the same document would carry a different stamp here than at its
  // author. Keeping it beside them has two consequences that fall out for free:
  // nothing can leak back (the documents are untouched, so this peer can never
  // appear as the author of someone else's scene), and it expires by itself
  // (once a document's own writes pass the mount stamp, `max` is the write
  // stamp and ordinary LWW resumes — no flag to clear).

  private readonly mounts = new Map<string, HLC>();

  /** Record a mount of the subtree rooted at `rootId`. `v` defaults to now.
   *  Idempotent per root: re-mounting moves the stamp forward, which is the
   *  point — a second mount is a second deliberate act. */
  mount(rootId: string, v?: HLC): void {
    this.mounts.set(rootId, v ?? this.clock.tick());
  }

  /** Forget a mount. Documents in the scope reconcile by ordinary LWW again. */
  unmount(rootId: string): void {
    this.mounts.delete(rootId);
  }

  /** The mount stamp covering `id`, if any — the doc itself or an ancestor.
   *
   *  `parentHint` is the parent the INCOMING document declares, which is the
   *  only way to place a document the index has never seen or has forgotten.
   *  That is the ordinary case here, not an edge one: the receiver deleted this
   *  subtree, so removing it from the index is exactly what happened, and the
   *  arriving document has to be placed by what it says about itself. */
  mountStampFor(id: string, parentHint?: string | null): HLC | undefined {
    if (this.mounts.size === 0) return undefined; // hot path: no mounts, no walk
    const own = this.mounts.get(id);
    if (own) return own;
    for (const [rootId, v] of this.mounts) {
      if (this.index.isDescendant('', id, rootId)) return v;
      if (parentHint === rootId) return v;
      if (parentHint && this.index.isDescendant('', parentHint, rootId))
        return v;
    }
    return undefined;
  }

  /** `v`, or the mount stamp if this doc is in a mounted scope and the mount is
   *  newer. Applied on the way INTO the replica only; what this peer relays
   *  onward still carries the origin's own stamp. */
  effectiveStamp(id: string, v: HLC, parentHint?: string | null): HLC {
    const m = this.mountStampFor(id, parentHint);
    return m && compareHLC(m, v) > 0 ? m : v;
  }

  indexRemove(id: string): void {
    this.index.remove(id);
    this.parentTypes.delete(id);
  }

  /** @internal Place a document the replica does not hold (an unstored one,
   *  or a create not applied yet) by the parent it carries. The index is
   *  keyed by bare id across every type, so an entry of another type with the
   *  same id is left alone and nothing is placed. Returns whether this call
   *  created the entry: only then may the caller take it out again. */
  placeByParent(
    rtype: string,
    id: string,
    parent: { rtype: string; id: string }
  ): boolean {
    const had = this.index.rtypeOf(id);
    if (had !== undefined && had !== rtype) return false;
    this.indexUpsert(rtype, id, parent);
    return had === undefined;
  }

  /** Take out the entry an unstored document's write placed, once the op has
   *  been routed: a collection with no retained channel (commands, stream
   *  frames) keeps none of its documents, so the entry would outlive it.
   *  `placed`: the index had no entry for `id` before this write. */
  private dropUnstoredPlace(
    col: AnyCollection,
    id: string,
    placed: boolean
  ): void {
    if (
      placed &&
      !col.retainedChannel &&
      !col.replica.has(id) &&
      this.index.rtypeOf(id) === col.rtype
    )
      this.indexRemove(id);
  }

  /** The committed document a write would leave behind, or undefined when
   *  there is nothing to compose with: a patch to a document this peer does
   *  not hold yet is parked by the replica, not applied. */
  private composeCandidate(
    col: AnyCollection,
    op: DocOp,
    id: string,
    path: string | undefined,
    data: unknown,
    cur: unknown = col.replica.raw(id)
  ): unknown {
    if (op === 'upsert') return data;
    if (cur === undefined) return undefined;
    if (path) return setPath(cur, path, data);
    let doc: unknown = cur;
    for (const [p, v] of flattenToLeaves(data)) doc = setPath(doc, p, v);
    return doc;
  }

  /** Run the collection's validator on the document a retained write would
   *  leave behind. Returns the data to apply: the write's own data, or — when
   *  the validator corrected the document — the corrected whole document
   *  (`corrected: true`, to be applied as an upsert). Undefined when there is
   *  nothing to check (see composeCandidate). Throws when rejected. */
  private checkWrite(
    col: AnyCollection,
    op: DocOp,
    id: string,
    path: string | undefined,
    data: unknown,
    origin: string,
    /** The document to compose onto (a set checks each op against what the
     *  ops before it leave behind) and the rest of the validate context. */
    base: { doc: unknown } & Pick<
      ValidateContext<Record<string, unknown>>,
      'decides' | 'store' | 'afterCommit'
    >
  ): { data: unknown; corrected: boolean } | undefined {
    if (!col.cfg.validate) return undefined;
    const cur = base.doc;
    const candidate = this.composeCandidate(col, op, id, path, data, cur);
    if (candidate === undefined) return undefined;
    const validated = col.validateDoc(
      candidate,
      origin,
      cur as Record<string, unknown> | undefined,
      {
        decides: base.decides,
        store: base.store,
        afterCommit: base.afterCommit,
      }
    );
    if (deepEqual(validated, candidate))
      return { data: op === 'upsert' ? validated : data, corrected: false };
    return { data: validated, corrected: true };
  }

  /** Translate the collection's declared clock fields in incoming data from
   *  the sender's clock onto ours. Applied per hop, so data on a link is
   *  always in its sender's clock. */
  private localizeClocks(
    col: AnyCollection,
    path: string | undefined,
    data: unknown,
    senderId: string
  ): unknown {
    const fields = col.cfg.clockFields;
    if (!fields?.length || data === null || typeof data !== 'object') {
      if (fields?.includes(path ?? '') && typeof data === 'number')
        return Math.round(this.toLocalTime(senderId, data));
      return data;
    }
    if (path) return data; // a nested branch: clock fields are top-level
    let out = data as Record<string, unknown>;
    for (const f of fields) {
      const v = out[f];
      if (typeof v === 'number')
        out = { ...out, [f]: Math.round(this.toLocalTime(senderId, v)) };
    }
    return out;
  }

  // --- grant knowledge ------------------------------------------------------------------
  //
  // A peer knows the grants it issued (`grantStore`) and the grants delivered
  // to it (`received`), each with its issuer and how it concerns us (`kind`):
  // 'yours' is what others let us do; 'delegated' is what our server let
  // others do (a tab serves them on its server's behalf); 'chain' is what
  // another server let its own tabs do inside a grant we (or our server)
  // issued it, which we check (applyChains).

  /** A participant's own server, if this peer is one (an endpoint: it reaches
   *  everyone else through that server, which decides its writes). */
  private get upstream(): string | undefined {
    const server = participantServer(this.id);
    return server === this.id ? undefined : server;
  }

  /** The 'yours' grants delivered to us: what others let us do. Delegated
   *  and chain grants never count here. */
  private receivedGrants(): DeliveredGrant[] {
    const out: DeliveredGrant[] = [];
    for (const list of this.received.values())
      for (const g of list) if (g.kind === 'yours') out.push(g);
    return out;
  }

  /** The chain grants delivered to us, by the server that issued them or by
   *  our own server, which forwards them: trust comes from the link. */
  private chainGrants(): Grant[] {
    const out: Grant[] = [];
    for (const [sender, list] of this.received)
      for (const g of list)
        if (
          g.kind === 'chain' &&
          (g.issuer === sender || sender === this.upstream)
        )
          out.push(g);
    return out;
  }

  /** What `participant` may do here: the grants we issued that cover it,
   *  plus on a tab those our server issued to others (delegated), with
   *  delegation chains applied: a grant to another server counts for that
   *  server's participants only through the chain grants that server issued
   *  them under it. */
  private grantsFor(participant: string): Grant[] {
    let base = this.grantStore.for(participant);
    const up = this.upstream;
    const delegated = up ? this.received.get(up) : undefined;
    if (delegated?.length) {
      const candidates = granteeCandidates(participant);
      const extra = delegated.filter(
        (g) => g.kind === 'delegated' && candidates.includes(g.grantee)
      );
      if (extra.length) base = [...base, ...extra];
    }
    return applyChains(
      base,
      this.chainGrants(),
      participant,
      this.isDescendantOrWas
    );
  }

  /** Does `g` cover document (rtype, id) for read or update (the root and
   *  below, in its types)? */
  private covers(g: Grant, rtype: string, id: string): boolean {
    return (
      g.types.includes(rtype) &&
      (id === g.root.id || this.isDescendantOrWas(rtype, id, g.root.id))
    );
  }

  /** May `peerId` read document (rtype, id) here? Per document: it gets the
   *  document whole, or nothing. */
  private readable(peerId: string, rtype: string, id: string): boolean {
    return evaluateAccess(
      this.grantsFor(peerId),
      { rtype, id },
      'read',
      this.isDescendantOrWas
    );
  }

  /** Is `sender` a source for document (rtype, id): the issuer of a read
   *  grant we hold on it, or one of that issuer's own participants? A source
   *  sends only documents we may read. */
  private isSourceFor(sender: string, rtype: string, id: string): boolean {
    const server = participantServer(sender);
    return this.receivedGrants().some(
      (g) =>
        g.rights.read === true &&
        (g.issuer === sender || g.issuer === server) &&
        this.covers(g, rtype, id)
    );
  }

  /** Did `peer` (or the server it belongs to) grant us a write on (rtype,
   *  id)? A write may always travel to whoever lets us make it. */
  private grantorOfWrite(peer: string, rtype: string, id: string): boolean {
    const server = participantServer(peer);
    return this.receivedGrants().some(
      (g) =>
        (g.issuer === peer || g.issuer === server) &&
        writesEntity(g, rtype, id, this.isDescendantOrWas)
    );
  }

  /** The home of the tree document (rtype, id) sits in: the id of the
   *  `home` document its ancestor chain ends at. Undefined when the chain
   *  ends elsewhere: at a parent this peer does not hold that isn't a home (a
   *  subtree cached from another home — its root names the author-side
   *  parent), at a root that isn't a home (room for shared roots), or at a
   *  document the index doesn't hold. A participant's home is not walked on
   *  to its server here (that hop counts for grant coverage only). */
  homeOf(rtype: string, id: string): string | undefined {
    let cur = id;
    let curType: string | undefined = rtype;
    const seen = new Set<string>();
    for (;;) {
      if (curType === HOME_RTYPE) return cur;
      if (seen.has(cur)) return undefined;
      seen.add(cur);
      if (!this.index.has(cur)) return undefined;
      const p = this.index.parentOf(cur);
      if (p === null || p === undefined) return undefined;
      if (this.parentTypes.get(cur) === HOME_RTYPE) return p;
      if (!this.index.has(p)) return undefined;
      cur = p;
      curType = this.index.rtypeOf(p);
    }
  }

  /** Who decides a committed write to (col, id): 'self' or a peer address.
   *  It is the home of the document's tree (`homeOf`).
   *
   *  - A short-lived home (a participant's, e.g. a tab's) is decided by its
   *    server. *Interim, inferred*: `viewer_presence` hangs off the page's
   *    home, and the presence machinery (`presenceOwners`, `dropPresenceOf`,
   *    `republishPresence`) relies on the server deciding it, until presence
   *    moves onto home documents (dev-notes/plans/mesh-home-tree.md, phase 4).
   *  - A subtree cached from another home names a parent this peer doesn't
   *    hold. *Inferred, until cache roots exist (phase 5)*: its home is the
   *    issuer of the grant it arrived under (see cachedHomeOf).
   *  - With no home found, and with no `id` (what `canWrite()` asks): a
   *    participant's server, else this peer. */
  deciderFor(col: Collection<any>, id?: string): string {
    const fallback = this.upstream ?? 'self';
    if (id === undefined) return fallback;
    let h = this.homeOf(col.rtype, id) ?? this.cachedHomeOf(col.rtype, id);
    if (h === undefined) return fallback;
    if (isClientParticipant(h)) h = participantServer(h);
    return h === this.id ? 'self' : h;
  }

  /** The home a cached subtree came from: the issuer of the first grant
   *  delivered to us ('yours', from another peer) that covers the document
   *  and narrows no other grant — the grant the subtree arrived under, not a
   *  server's delegation of it to its tabs. Read coverage counts: whether we
   *  may write is `grantorOfWrite`'s question. */
  private cachedHomeOf(rtype: string, id: string): string | undefined {
    let found: string | undefined;
    for (const g of this.receivedGrants()) {
      if (g.issuer === this.id || g.narrows !== undefined) continue;
      if (!this.covers(g, rtype, id)) continue;
      if (found === undefined) found = g.issuer;
      else if (found !== g.issuer) {
        const key = `${rtype}\0${id}`;
        if (!this.warnedHomes.has(key)) {
          this.warnedHomes.add(key);
          console.warn(
            `[mesh] ${rtype}:${id} is covered by grants from ${found} and ${g.issuer}; ${found} decides it`
          );
        }
        break;
      }
    }
    return found;
  }

  /** The link a write to `decider` goes out on, or undefined when it can't
   *  be reached (or this peer decides it). Writes travel hop by hop toward
   *  their decider: a tab reaches another server's home through its own. */
  private hopToward(decider: string, exclude?: string): string | undefined {
    return decider === 'self' ? undefined : this.nextHop(decider, exclude);
  }

  /** PeerCore: can a write to `decider` leave this peer right now? */
  reachable(decider: string): boolean {
    return decider === 'self' || this.hopToward(decider) !== undefined;
  }

  /** The committed documents this peer holds, as `validate` sees them
   *  outside a set (see StoreView). */
  store(): StoreView {
    return this.replicaView;
  }

  private readonly replicaView: StoreView = {
    get: <D>(rtype: string, id: string) =>
      this.collections.get(rtype)?.replica.raw(id) as D | undefined,
    descendants: (rootId: string, rtype?: string) =>
      this.index
        .subtree(rootId)
        .slice(1)
        .filter((d) => rtype === undefined || this.index.rtypeOf(d) === rtype),
  };

  /** What we deliver to `peer`: the grants we issued that cover it ('yours');
   *  to a server, the grants we issued that narrow one it issued us
   *  ('chain', for it to check); to our own participants also the grants we
   *  issued to others ('delegated'), the grants we received that cover them
   *  ('yours') and the chain grants we received ('chain'), so a tab can
   *  check the peers that write to it directly. */
  private grantsDeliveredTo(peer: string): DeliveredGrant[] {
    const own = participantServer(peer) === this.id && peer !== this.id;
    const candidates = granteeCandidates(peer);
    const fromPeer = new Set(
      (this.received.get(peer) ?? [])
        .filter((g) => g.kind === 'yours' && g.issuer === peer)
        .map((g) => g.id)
    );
    const out: DeliveredGrant[] = [];
    for (const g of this.grantStore.list()) {
      if (candidates.includes(g.grantee)) out.push({ ...g, kind: 'yours' });
      else if (g.narrows !== undefined && fromPeer.has(g.narrows))
        out.push({ ...g, kind: 'chain' });
      else if (own) out.push({ ...g, kind: 'delegated' });
    }
    if (own) {
      for (const g of this.receivedGrants())
        if (candidates.includes(g.grantee)) out.push(g);
      for (const g of this.chainGrants()) out.push({ ...g, kind: 'chain' });
    }
    return out;
  }

  private deliverGrants(peer: string): void {
    this.transmit(peer, { t: 'grants', grants: this.grantsDeliveredTo(peer) });
  }

  /** While set, a change to our grants waits (see `batchGrants`). */
  private grantBatch: { changed: boolean } | null = null;

  /** Our grants changed: tell everyone it concerns, admit what is now covered,
   *  drop what no longer is. */
  private grantsChanged(): void {
    if (this.grantBatch) {
      this.grantBatch.changed = true;
      return;
    }
    for (const peer of this.links.keys()) this.deliverGrants(peer);
    this.sendRosters();
    this.admitPending();
    this.revalidateInSubs();
  }

  /** Run `fn`, handling the grant changes it makes once at the end. Returns
   *  whether there were any. */
  private batchGrants(fn: () => void): boolean {
    if (this.grantBatch) {
      fn();
      return false;
    }
    const batch = { changed: false };
    this.grantBatch = batch;
    try {
      fn();
    } finally {
      this.grantBatch = null;
    }
    if (batch.changed) this.grantsChanged();
    return batch.changed;
  }

  /** The id of the grant a server issues its own tabs under a grant `g`
   *  another server issued it (see `narrowForTabs`). */
  private static viaId(g: Grant): string {
    return 'via:' + g.issuer + ':' + g.id;
  }

  /** A server keeps, for each grant another server `sender` issued it, a
   *  grant of the same scope to its own tabs that narrows it. That keeps "a
   *  grant to a server covers its participants" true under chain checking:
   *  the issuer applies a grant to us for our tabs only through these. The
   *  mesh issues and revokes them. App code that issues its own grant
   *  narrowing `g` (naming it in `narrows`) decides for its tabs itself: no
   *  `via:` grant is kept for `g` then. */
  private narrowForTabs(sender: string, grants: DeliveredGrant[]): void {
    if (this.upstream || sender === this.id || isClientParticipant(sender))
      return;
    const prefix = 'via:' + sender + ':';
    const narrowedByApp = new Set(
      this.grantStore
        .list()
        .filter((g) => g.narrows !== undefined && !g.id.startsWith('via:'))
        .map((g) => g.narrows)
    );
    const want = new Map<string, GrantInput>();
    for (const g of grants) {
      if (g.kind !== 'yours' || g.issuer !== sender || g.grantee !== this.id)
        continue;
      if (narrowedByApp.has(g.id)) continue;
      want.set(MeshPeer.viaId(g), {
        id: MeshPeer.viaId(g),
        grantee: this.id,
        root: g.root,
        types: g.types,
        rights: g.rights,
        narrows: g.id,
      });
    }
    for (const g of this.grantStore.list()) {
      if (!g.id.startsWith(prefix)) continue;
      const next = want.get(g.id);
      if (!next) this.grantStore.remove(g.id);
      else if (sameGrant(g, next)) want.delete(g.id);
    }
    for (const g of want.values()) this.grantStore.add(g);
  }

  /** Our own grants changed: whether a `via:` grant is kept depends on them
   *  (see `narrowForTabs`). */
  private renarrowForTabs(): void {
    for (const [sender, list] of this.received)
      this.narrowForTabs(sender, list);
  }

  private handleGrants(senderId: string, grants: DeliveredGrant[]): void {
    this.received.set(senderId, grants);
    // A change of our own grants (the narrowing ones) is told to everyone,
    // `senderId` and our own participants included.
    const changed = this.batchGrants(() =>
      this.narrowForTabs(senderId, grants)
    );
    // Our own participants hear about what we were granted.
    if (!changed)
      for (const peer of this.links.keys())
        if (participantServer(peer) === this.id && peer !== this.id)
          this.deliverGrants(peer);
    this.sendRosters();
    // Chain grants from `senderId` change what its participants may do here;
    // our server's delivery changes what anyone may do here (delegated).
    if (senderId === this.upstream || !this.upstream) {
      this.admitPending();
      this.revalidateInSubs();
    }
    this.reconcileInterests();
    this.republishPresence(senderId);
  }

  localWrite<T extends object>(c: Collection<T>, w: LocalWrite): WriteHandle {
    const col = c as unknown as AnyCollection;
    const ch = this.channels.get(w.channel);
    if (!ch) throw new Error(`unknown channel '${w.channel}'`);
    const meta = { origin: this.id, channel: w.channel, hydrate: !!w.hydrateV };

    // Unstamped (preview / control): never guarded. Every op gets an
    // (epoch, seq) identity so a receiver applies it once however many paths
    // it arrives over.
    if (!ch.stamped) {
      const env = this.envelope(col, w, undefined);
      env.qe = this.epoch;
      env.q = ++this.seq;
      // Addressed: routed toward its one recipient, applied only there.
      if (w.to !== undefined && w.to !== this.id) {
        const hop = this.nextHop(w.to);
        if (!hop) return done({ status: 'rejected', reason: 'unreachable' });
        // Not applied here, so not placed by applyOp: place an unstored
        // document by the parent it carries, or egress could not project it
        // to a recipient whose grant covers only that subtree.
        let placed = false;
        if (!w.path && w.data && !col.replica.has(w.id)) {
          const parent = col.cfg.parent?.(w.data as never);
          if (parent) placed = this.placeByParent(col.rtype, w.id, parent);
        }
        this.transmit(hop, env, ch.transport === 'lossy');
        this.dropUnstoredPlace(col, w.id, placed);
        return done({ status: 'unguarded' });
      }
      // applyOp places an unstored document; the entry goes once routed.
      const fresh = !this.index.has(w.id);
      const change = col.applyOp(w.op, w.id, w.path, w.data, undefined, meta);
      if (change) this.fanout(col, env, undefined, this.deciderFor(col, w.id));
      this.dropUnstoredPlace(col, w.id, fresh);
      return done({ status: 'unguarded' });
    }

    // A guarded write is always part of a set: its own, if none is open.
    const guarded = ch.ack === 'authority' && !w.hydrateV;
    if (guarded && !this.currentSet)
      return this.runLocalSet(() => this.writeStamped(col, ch, w, meta));
    return this.writeStamped(col, ch, w, meta);
  }

  /** A stamped local write (see localWrite); a guarded one inside the open
   *  set. */
  private writeStamped(
    col: AnyCollection,
    ch: ChannelProps,
    w: LocalWrite,
    meta: { origin: string; channel: string; hydrate: boolean }
  ): WriteHandle {
    const guarded = ch.ack === 'authority' && !w.hydrateV;
    const set = guarded ? this.currentSet : null;
    if (set?.failed !== undefined)
      return done({ status: 'rejected', reason: set.failed });

    // A create isn't in the containment index yet: place it by the parent it
    // declares, so who decides it and the grant check can see where it sits
    // (applying indexes it for real).
    const fresh = !this.index.has(w.id);
    let placed = false;
    if (w.op === 'upsert' && w.data && !col.replica.has(w.id)) {
      try {
        const parentRef = col.cfg.parent?.(w.data as never);
        if (parentRef) placed = this.placeByParent(col.rtype, w.id, parentRef);
      } catch {
        /* malformed doc — validation rejects it below */
      }
    }
    const unplace = () => {
      if (placed) this.indexRemove(w.id);
    };
    const decider = this.deciderFor(col, w.id);
    // A refused write of a set refuses the set (see batch).
    const reject = (reason: string, current?: unknown): WriteHandle => {
      unplace();
      if (set) this.failSet(set, reason);
      return done(
        current === undefined
          ? { status: 'rejected', reason }
          : { status: 'rejected', reason, current }
      );
    };
    if (set) {
      if (set.decider === undefined) set.decider = decider;
      else if (set.decider !== decider) return reject('cross-home');
    }

    // Validate local writes too (fail fast; corrections apply locally). A
    // corrected write becomes a whole-document upsert of the corrected doc.
    const after: (() => void)[] = [];
    let data = w.data;
    let corrected = false;
    if (w.op !== 'remove' && w.channel === col.retainedChannel) {
      try {
        const checked = this.checkWrite(
          col,
          w.op,
          w.id,
          w.path,
          w.data,
          this.id,
          {
            doc: col.replica.raw(w.id),
            decides: decider === 'self',
            store: this.replicaView,
            afterCommit: (fn) => after.push(fn),
          }
        );
        if (checked) {
          ({ data, corrected } = checked);
          if (corrected) w = { ...w, op: 'upsert', path: undefined, data };
        }
      } catch (e) {
        return reject(errMsg(e));
      }
    }

    // A committed write is a set of one for the hooks — unless it is part of
    // a set they already saw (removeTree).
    if (
      !w.hydrateV &&
      w.channel === col.retainedChannel &&
      !this.hooked?.has(`${col.rtype}\0${w.id}`) &&
      this.hasTxHooks()
    ) {
      let evict: string[];
      try {
        evict = this.runTxHooks([
          {
            rtype: col.rtype,
            op: w.op,
            id: w.id,
            path: w.path,
            data,
            origin: this.id,
          },
        ]);
      } catch (e) {
        return reject(errMsg(e));
      }
      if (evict.length) {
        const gone = this.subtreesOf(evict);
        for (const root of evict) this.evict(root);
        if (gone.has(w.id)) {
          unplace();
          return done({ status: 'acked' });
        }
      }
    }

    const holds =
      col.cfg.presence === true &&
      !w.hydrateV &&
      decider !== 'self' &&
      w.channel === col.retainedChannel;
    // Our presence is published again when its decider is back, so a
    // whole document written while offline still goes out then.
    if (holds) {
      const key = `${col.rtype}\0${w.id}`;
      if (w.op === 'remove') this.heldPresence.delete(key);
      else if (w.op === 'upsert' && w.path === undefined)
        this.heldPresence.set(key, {
          col,
          id: w.id,
          doc: structuredClone(data),
        });
    }
    if (guarded && decider !== 'self') {
      if (!this.hopToward(decider)) return reject('authority-offline');
      // Nobody let us make this write: it would never leave this peer.
      if (!this.grantorOfWrite(decider, col.rtype, w.id))
        return reject('denied', col.get(w.id));
    }

    const pre = guarded ? col.replica.captureState(w.id) : undefined;
    const v = w.hydrateV ?? this.clock.tick();

    // Undo-log: only genuine committed (retained-channel, non-hydrate) writes
    // that this peer authors directly — never previews, hydration, or the
    // inverse/forward replays of an undo/redo (those move the stacks by hand).
    //
    // `undo: false` opts a write out explicitly, for changes that are not
    // document edits at all (see WriteOpts.undo). It suppresses the entry only;
    // the write still replicates, persists and acks like any other.
    const loggable =
      w.undo !== false &&
      !col.cfg.presence &&
      this.replayMode === 'none' &&
      guarded &&
      w.channel === col.retainedChannel;
    const before = loggable ? col.replica.raw(w.id) : undefined;

    // For removes, routing/ancestry must be resolved before the index entry dies.
    const preRecipients =
      w.op === 'remove'
        ? this.recipients(col, w.id, w.path, w.channel)
        : undefined;

    const change = col.applyOp(w.op, w.id, w.path, data, v, meta);
    if (!change) {
      // LWW no-op (stale hydrate)
      unplace();
      return done({ status: 'unguarded' });
    }
    if (holds && w.op !== 'remove')
      this.heldPresence.set(`${col.rtype}\0${w.id}`, {
        col,
        id: w.id,
        doc: col.get(w.id),
      });

    const undoEntry = loggable
      ? makeUndoEntry(col.rtype, w.id, before, col.replica.raw(w.id))
      : undefined;
    // Bound now, not at push time: with a remote decider the entry is logged
    // on ack, by which point the batch has long since closed.
    const undoGroup = undoEntry ? this.currentGroup : null;

    const opId = guarded && decider !== 'self' ? uuid() : undefined;
    const env = this.envelope(col, { ...w, data }, v, opId);
    set?.envs.add(env);
    this.fanout(col, env, preRecipients, decider);

    if (!set) {
      // Hydrate or runtime: in as applied, not part of a set's decision.
      for (const f of after) this.runAfter(f);
      return done({ status: 'unguarded' });
    }
    set.after.push(...after);
    const entry: SetEntry = {
      col,
      id: w.id,
      pre: pre!,
      channel: w.channel,
      opId,
      unplace: fresh,
    };
    set.entries.push(entry);

    if (decider === 'self') {
      // We decide: tap = persistence; a throw refuses the set.
      try {
        col.runTaps(change);
      } catch (e) {
        this.failSet(set, errMsg(e));
        return done({
          status: 'rejected',
          reason: errMsg(e),
          current: col.get(w.id),
        });
      }
      if (set.failed !== undefined)
        return done({ status: 'rejected', reason: set.failed });
      // Logged (as the corrected value, if corrected) once the set is in.
      if (undoEntry && corrected) undoEntry.after = data;
      const outcome: WriteOutcome = corrected
        ? { status: 'corrected', value: data }
        : { status: 'acked' };
      const ack = new Promise<WriteOutcome>((resolve) =>
        set.settles.push({ resolve, outcome, undo: undoEntry, undoGroup })
      );
      return { ack };
    }

    // Remote decider: register the pending guarded write. The undo entry
    // rides the pending record — pushed only once the decider confirms.
    const ack = new Promise<WriteOutcome>((resolve) => {
      const timer = setTimeout(
        () => this.expirePending(opId!),
        this.cfg.ackTimeoutMs ?? 4000
      );
      this.pendingAcks.set(opId!, {
        col,
        id: w.id,
        path: w.path,
        stamp: v,
        pre: pre!,
        timer,
        resolve,
        undo: undoEntry,
        undoGroup,
      });
    });
    return { ack };
  }

  // --- presence ---------------------------------------------------------------------

  /** We decide `env`'s document and just applied it: remember who wrote a
   *  presence document (its retained state; previews don't count). */
  private notePresenceOwner(col: AnyCollection, env: OpEnvelope): void {
    if (!col.cfg.presence || env.ch !== col.retainedChannel) return;
    const key = `${col.rtype}\0${env.id}`;
    if (env.op === 'remove') this.presenceOwners.delete(key);
    else this.presenceOwners.set(key, env.origin);
  }

  /** `peer` is gone: remove the presence documents it wrote here, and those
   *  of the participants it served (a server we link to took its own
   *  participants with it). */
  private dropPresenceOf(peer: string): void {
    for (const [key, owner] of [...this.presenceOwners]) {
      if (owner !== peer && participantServer(owner) !== peer) continue;
      this.presenceOwners.delete(key);
      const [rtype, id] = key.split('\0') as [string, string];
      const col = this.collections.get(rtype);
      if (!col?.replica.has(id) || !col.retainedChannel) continue;
      this.localWrite(col, {
        op: 'remove',
        id,
        channel: col.retainedChannel,
        undo: false,
      });
    }
  }

  /** The link to `peer` is ready (its grants arrived and the clock handshake
   *  is done): publish our presence documents it decides, once per link. Our
   *  stamps first move up to `peer`'s clock, so a document it removed while
   *  we were away comes back even if our clock runs behind its own. */
  private republishPresence(peer: string): void {
    if (this.heldPresence.size === 0 || this.presenceSent.has(peer)) return;
    if (!this.links.has(peer) || !this.received.has(peer)) return;
    if (!this.clocks.get(peer)?.ready) return;
    this.presenceSent.add(peer);
    let bumped = false;
    for (const { col, id, doc } of [...this.heldPresence.values()]) {
      if (this.deciderFor(col, id) !== peer || !col.retainedChannel) continue;
      if (!bumped) {
        this.clock.observe({
          t: Math.round(this.toPeerTime(peer, this.now())),
          c: 0,
          n: '',
        });
        bumped = true;
      }
      this.localWrite(col, {
        op: 'upsert',
        id,
        data: structuredClone(doc),
        channel: col.retainedChannel,
        undo: false,
      });
    }
  }

  // --- transport events ---------------------------------------------------------------

  /** A link came up: tell the peer what it may do here. Our subscriptions
   *  reach it once it has told us the same (handleGrants); the snapshot that
   *  answers each reconciles whatever changed while the link was down, so
   *  callers subscribe once and keep their handle. */
  private onPeerConnected(peerId: string, link: PeerLink): void {
    // First on the link, before anything else: which protocol and models we
    // speak. The link is used once the other side's version message matches.
    this.incompatible.delete(peerId);
    this.opening.set(peerId, link);
    const mine: VersionMsg = {
      t: 'version',
      protocol: MESH_PROTOCOL,
      models: this.modelsVersion,
    };
    link.send(mine);
    const early = this.earlyVersion.get(peerId);
    if (early) {
      this.earlyVersion.delete(peerId);
      this.handleVersion(peerId, early);
    }
  }

  private get modelsVersion(): string {
    return String(this.cfg.modelsVersion ?? '0');
  }

  /** The other side's version message: open the link if it speaks our versions, else
   *  keep it unused and report it. */
  private handleVersion(peerId: string, msg: VersionMsg): void {
    const link = this.opening.get(peerId);
    if (!link) {
      // Before the transport told us about the link (or on one already
      // open, which a well-behaved peer never does): keep it for then.
      if (!this.links.has(peerId)) this.earlyVersion.set(peerId, msg);
      return;
    }
    this.opening.delete(peerId);
    const theirs = { protocol: msg.protocol, models: String(msg.models) };
    if (
      theirs.protocol !== MESH_PROTOCOL ||
      theirs.models !== this.modelsVersion
    ) {
      this.refuseLink(peerId, {
        id: peerId,
        reason: theirs.protocol !== MESH_PROTOCOL ? 'protocol' : 'models',
        theirs,
      });
      return;
    }
    this.openLink(peerId, link);
  }

  private refuseLink(peerId: string, why: MeshIncompatible): void {
    this.opening.delete(peerId);
    this.incompatible.set(peerId, why);
    console.warn(
      `[mesh] not talking to ${peerId}: ${why.reason} version differs` +
        (why.theirs
          ? ` (theirs ${why.theirs.protocol}/${why.theirs.models}, ours ${MESH_PROTOCOL}/${this.modelsVersion})`
          : ' (it sent no version message)')
    );
    this.notifyStatus();
  }

  private openLink(peerId: string, link: PeerLink): void {
    this.links.set(peerId, link);
    this.startClockSync(peerId);
    this.deliverGrants(peerId);
    this.rosterSent.delete(peerId);
    this.sendRosters();
    this.announceLinks();
    this.reconcileInterests();
    this.notifyStatus();
  }

  /** Tell our server which participants we get data from directly (see
   *  LinksMsg): a link with an ACTIVE subscription over it. A link alone
   *  isn't enough — if the subscription was refused, nothing flows over it,
   *  and our server must keep relaying. */
  private announceLinks(): void {
    const server = this.upstream;
    if (!server || !this.links.has(server)) return;
    const peers = new Set<string>();
    for (const s of this.outSubs.values())
      if (s.peer !== server && s.status === 'active' && this.links.has(s.peer))
        peers.add(s.peer);
    this.transmit(server, { t: 'links', peers: [...peers] });
  }

  private onPeerDisconnected(peerId: string): void {
    this.opening.delete(peerId);
    this.earlyVersion.delete(peerId);
    if (this.incompatible.delete(peerId)) this.notifyStatus();
    if (!this.links.has(peerId)) return; // never opened: nothing to undo
    this.links.delete(peerId);
    this.inSubs.delete(peerId);
    this.pendingIn.delete(peerId);
    this.directLinks.delete(peerId);
    this.rosterSent.delete(peerId);
    if (this.rosters.delete(peerId) && peerId === this.upstream)
      this.notifyWanted();
    this.sendRosters();
    this.stopClockSync(peerId);
    this.presenceSent.delete(peerId);
    this.dropPresenceOf(peerId);
    this.blobService.peerGone(peerId);
    for (const leg of [...this.outSubs.values()])
      if (leg.peer === peerId) this.dropLeg(leg, false);
    // What it granted us stays known (the next delivery replaces it): a space
    // someone shared with us is still theirs to decide while they are away —
    // read-only, not ours.
    this.announceLinks();
    this.reconcileInterests();
    this.notifyStatus();
  }

  private onMessage(senderId: string, msg: MeshMessage): void {
    if (msg.t === 'version') return this.handleVersion(senderId, msg);
    if (!this.links.has(senderId)) {
      // A peer that talks before its version message speaks an older protocol.
      if (this.opening.has(senderId))
        this.refuseLink(senderId, { id: senderId, reason: 'protocol' });
      return;
    }
    switch (msg.t) {
      case 'blob_get':
        return this.blobService.handleGet(senderId, msg);
      case 'blob_err':
        return this.blobService.handleErr(senderId, msg);
      case 'blob_more':
        return this.blobService.handleMore(senderId, msg);
      case 'blob_cancel':
        return this.blobService.handleCancel(senderId, msg);
      case 'links':
        this.directLinks.set(senderId, new Set(msg.peers));
        return;
      case 'grants':
        return this.handleGrants(senderId, msg.grants);
      case 'roster':
        return this.handleRoster(senderId, msg.peers);
      case 'signal':
        return this.routeSignal(msg, senderId);
      case 'sub_wait': {
        const leg = this.outSubs.get(msg.subId);
        if (leg?.peer === senderId && leg.status === 'pending') {
          clearTimeout(leg.timer);
          leg.status = 'waiting';
        }
        return;
      }
      case 'op':
        this.blobService.noteIngress(senderId, msg);
        return this.handleOp(senderId, msg);
      case 'tx':
        this.blobService.noteIngress(senderId, msg);
        return this.handleTx(senderId, msg.ops);
      case 'evict':
        return this.handleEvict(senderId, msg.docs);
      case 'sub':
        return this.handleSub(senderId, msg);
      case 'sub_ok':
        this.blobService.noteIngress(senderId, msg);
        return this.handleSubOk(senderId, msg);
      case 'sub_err': {
        const leg = this.outSubs.get(msg.subId);
        if (leg?.peer === senderId) this.dropLeg(leg, false);
        return;
      }
      case 'unsub': {
        const list = this.inSubs.get(senderId);
        if (list)
          this.inSubs.set(
            senderId,
            list.filter((s) => s.subId !== msg.subId)
          );
        const waiting = this.pendingIn.get(senderId);
        if (waiting)
          this.pendingIn.set(
            senderId,
            waiting.filter((s) => s.subId !== msg.subId)
          );
        return;
      }
      case 'ack':
        return this.handleAck(senderId, msg);
      case 'ping':
        // Answer immediately — any handling delay inflates the rtt estimate.
        return this.sendTo(senderId, {
          t: 'pong',
          seq: msg.seq,
          tSent: msg.tSent,
          tRemote: this.now(),
        });
      case 'pong':
        return this.handlePong(senderId, msg);
    }
  }

  // --- incoming ops ----------------------------------------------------------------------

  private handleOp(senderId: string, env: OpEnvelope): void {
    const col = this.collections.get(env.rtype);
    const ch = this.channels.get(env.ch);
    if (!col || !ch) return;
    if (env.origin === this.id) return; // loop suppression
    if (!ch.stamped && this.alreadySeen(env)) return; // arrived over another path

    // A reply to a request: it has no place in the tree (its request may be
    // gone already), so no grant covers it. It never touches the replica, and
    // handleReply accepts only the addressee's answer or a hop's error; one
    // addressed to someone else is passed on toward them.
    if (env.re !== undefined) {
      if (col.cfg.clockFields && env.data !== undefined)
        env = {
          ...env,
          data: this.localizeClocks(col, env.path, env.data, senderId),
        };
      if (env.to !== undefined && env.to !== this.id) {
        const hop = this.nextHop(env.to, senderId);
        if (hop) this.transmit(hop, env, ch.transport === 'lossy');
      } else this.handleReply(env);
      return;
    }

    // A stamped write that arrives alone is a set of one.
    if (ch.stamped && env.v && env.to === undefined && env.mid === undefined)
      return this.applySet(senderId, [env]);

    // Creates of unknown ids aren't in the containment index yet, so subtree
    // grants/subscriptions can't match them. Provisionally index the node from
    // the op's parent reference; rolled back if admission rejects the op.
    // An entry of another type with the same id is left alone (see
    // placeByParent); `provisional` is set only when this op created one.
    const fresh = !this.index.has(env.id);
    let provisional = false;
    if (env.op === 'upsert' && !col.replica.has(env.id)) {
      try {
        const parentRef = col.cfg.parent?.(env.data as never);
        if (parentRef)
          provisional = this.placeByParent(env.rtype, env.id, parentRef);
      } catch {
        /* malformed doc — admission rejects it below */
      }
    }

    if (!this.admitOp(senderId, env, col)) {
      if (provisional) this.indexRemove(env.id);
      return;
    }
    // Declared clock fields arrive on the sender's clock; from here on
    // (apply, relay) they are on ours.
    if (col.cfg.clockFields && env.data !== undefined)
      env = {
        ...env,
        data: this.localizeClocks(col, env.path, env.data, senderId),
      };

    // Addressed to someone else: pass it on toward them, apply nothing here.
    if (env.to !== undefined && env.to !== this.id) {
      const hop = this.nextHop(env.to, senderId);
      if (hop) this.transmit(hop, env, ch.transport === 'lossy');
      else if (env.mid !== undefined)
        this.transmit(
          senderId,
          this.replyEnvelope(env, undefined, 'unreachable')
        );
      this.dropUnstoredPlace(col, env.id, provisional);
      return;
    }

    // Ephemeral: overlay + relay, nothing else. A request is surfaced to
    // observers with what they need to answer it.
    const change = col.applyOp(env.op, env.id, env.path, env.data, undefined, {
      origin: env.origin,
      channel: env.ch,
      request:
        env.mid !== undefined ? { mid: env.mid, from: env.origin } : undefined,
    });
    // Delivered to us specifically: nobody else is meant to see it.
    if (change && env.to !== this.id)
      this.relay(col, env, senderId, undefined, undefined);
    // applyOp may have placed it too, if nothing had.
    this.dropUnstoredPlace(col, env.id, fresh);
  }

  /** Refuse one incoming committed op: nack its writer with what stands, and
   *  — when we decide it and a forwarder may already hold it — restate that
   *  to everyone. */
  private refuseOp(
    senderId: string,
    col: AnyCollection,
    env: OpEnvelope,
    reason: string
  ): void {
    if (env.ack)
      this.sendTo(senderId, {
        t: 'ack',
        opId: env.ack,
        status: 'rejected',
        reason,
        value: col.get(env.id),
        v: col.replica.rootStamp(env.id),
        rtype: env.rtype,
        id: env.id,
      });
    if (
      this.deciderFor(col, env.id) === 'self' &&
      (senderId !== env.origin || !env.ack)
    )
      this.issueCanonical(col, env.id);
  }

  // --- incoming sets ---------------------------------------------------------------------
  //
  // Several committed writes that one batch issued (see TxMsg), or one write
  // that arrived alone. A set has one home, which decides it whole. Checked
  // as a whole before any of it is applied: who decides (one home for its
  // guarded writes), grants and `validate` for every op — each against the
  // documents the earlier ops of the set leave behind — then the `beforeTx`
  // hooks. One refusal refuses the set. Then applied in order; observers are
  // notified once all of it is in, and what we pass on goes out as a tx
  // again. Where this peer decides, the set commits as a unit
  // (`MeshPeerConfig.commitSet`): a tap that throws refuses all of it.

  private handleTx(senderId: string, ops: OpEnvelope[]): void {
    // Only stamped, retained writes travel together. Anything else in a set
    // (an older or newer sender) is handled one by one.
    const together = ops.every((e) => {
      const col = this.collections.get(e.rtype);
      return (
        e.t === 'op' &&
        e.v !== undefined &&
        col !== undefined &&
        e.ch === col.retainedChannel &&
        this.channels.get(e.ch)?.stamped === true &&
        e.to === undefined &&
        e.mid === undefined &&
        e.re === undefined
      );
    });
    if (!together) {
      for (const e of ops) if (e.t === 'op') this.handleOp(senderId, e);
      return;
    }
    this.applySet(senderId, ops);
  }

  /** Apply an incoming set with observer notifications held until all of it
   *  is in and what we pass on bundled per recipient; then its `afterCommit`
   *  callbacks. */
  private applySet(senderId: string, ops: OpEnvelope[]): void {
    const notes: (() => void)[] = [];
    const outerNotes = this.heldNotes;
    this.heldNotes = notes;
    let after: (() => void)[] = [];
    try {
      this.txScope(() => {
        try {
          after = this.applyTx(senderId, ops);
        } finally {
          this.heldNotes = outerNotes;
        }
      });
    } finally {
      this.heldNotes = outerNotes;
      for (const note of notes) this.notifyLater(note);
      for (const f of after) this.runAfter(f);
    }
  }

  /** Check and apply one incoming set (see above). Returns the `afterCommit`
   *  callbacks to run once it is out. */
  private applyTx(senderId: string, ops: OpEnvelope[]): (() => void)[] {
    const items = ops
      .filter((e) => e.origin !== this.id) // loop suppression
      .flatMap((env) => {
        const col = this.collections.get(env.rtype);
        const ch = this.channels.get(env.ch);
        if (!col || !ch) return [];
        return [
          {
            col,
            ch,
            env,
            data: env.data,
            corrected: false,
            provisional: false,
            /** A write in flight to be decided (it carries an ack). */
            guarded: !!env.ack && ch.ack === 'authority',
            decider: 'self',
            preRecipients: undefined as string[] | undefined,
            change: null as AppliedChange<Record<string, unknown>> | null,
            v: env.v,
            /** Its validate's afterCommit callbacks. */
            after: [] as (() => void)[],
          },
        ];
      });
    if (!items.length) return [];
    type Item = (typeof items)[number];
    // The documents as the ops checked so far leave them (undefined: removed).
    const staged = new Map<string, unknown>();
    // What checks that look up another document see: the set's earlier ops
    // over the committed replica.
    const store: StoreView = {
      get: <D>(rtype: string, id: string) => {
        const k = `${rtype}\0${id}`;
        return (
          staged.has(k)
            ? staged.get(k)
            : this.collections.get(rtype)?.replica.raw(id)
        ) as D | undefined;
      },
      descendants: (rootId: string, rtype?: string) =>
        this.index
          .subtree(rootId)
          .slice(1)
          .filter((d) => {
            const t = this.index.rtypeOf(d);
            if (rtype !== undefined && t !== rtype) return false;
            const k = `${t}\0${d}`;
            return !(staged.has(k) && staged.get(k) === undefined);
          }),
    };
    const provisional: string[] = [];
    // Place a create by the parent it declares, so subtree grants match it
    // (and the ops after it that sit under it).
    const place = (it: Item): void => {
      const { col, env } = it;
      if (it.provisional || env.op !== 'upsert' || col.replica.has(env.id))
        return;
      try {
        const parentRef = col.cfg.parent?.(env.data as never);
        if (parentRef && this.placeByParent(env.rtype, env.id, parentRef)) {
          provisional.push(env.id);
          it.provisional = true;
        }
      } catch {
        /* malformed doc — admission/validation refuses it */
      }
    };
    // Restated before the provisional places go: a create that a forwarder
    // already applied reaches it as a removal only while it is placed — so
    // the creates after the op that failed are placed too.
    const refuse = (reason: string): (() => void)[] => {
      for (const it of items) place(it);
      for (const it of items) this.refuseOp(senderId, it.col, it.env, reason);
      for (const id of provisional) this.indexRemove(id);
      return [];
    };

    // Who decides, worked out before anything is applied (a remove's place
    // is gone afterwards): one home for every guarded write of the set.
    let decider: string | undefined;
    for (const it of items) {
      place(it);
      it.decider = this.deciderFor(it.col, it.env.id);
      if (!it.guarded) continue;
      if (decider === undefined) decider = it.decider;
      else if (decider !== it.decider) return refuse('cross-home');
    }
    const decides = decider === 'self';

    for (const it of items) {
      const { col } = it;
      let env = it.env;
      const key = `${env.rtype}\0${env.id}`;
      const exists = staged.has(key)
        ? staged.get(key) !== undefined
        : col.replica.has(env.id);
      if (!this.admitOp(senderId, env, col, exists)) return refuse('denied');
      if (col.cfg.clockFields && env.data !== undefined)
        env = {
          ...env,
          data: this.localizeClocks(col, env.path, env.data, senderId),
        };
      const cur = staged.has(key) ? staged.get(key) : col.replica.raw(env.id);
      let data = env.data;
      if (env.op !== 'remove' && env.ch === col.retainedChannel) {
        try {
          const checked = this.checkWrite(
            col,
            env.op,
            env.id,
            env.path,
            env.data,
            env.origin,
            {
              doc: cur,
              decides: it.decider === 'self',
              store,
              afterCommit: (fn) => it.after.push(fn),
            }
          );
          if (checked) {
            data = checked.data;
            it.corrected = checked.corrected;
            if (checked.corrected)
              env = { ...env, op: 'upsert', path: undefined, data };
          }
        } catch (e) {
          return refuse(errMsg(e));
        }
      }
      it.env = env;
      it.data = data;
      if (env.op === 'remove') staged.set(key, undefined);
      else {
        const next = this.composeCandidate(
          col,
          env.op,
          env.id,
          env.path,
          data,
          cur
        );
        if (next !== undefined) staged.set(key, next);
      }
    }

    let evict: string[] = [];
    const hookOps = items.filter((it) => it.env.ch === it.col.retainedChannel);
    if (hookOps.length && this.hasTxHooks())
      try {
        evict = this.runTxHooks(hookOps.map((it) => txOpOf(it.env, it.data)));
      } catch (e) {
        return refuse(errMsg(e));
      }

    // Writes to what a hook evicts are not made: acked, and the subtrees
    // evicted, once the rest of the set is in. A refused set acks none of
    // them and evicts nothing: refuse() nacks every op of it.
    const gone = evict.length ? this.subtreesOf(evict) : undefined;
    const live: Item[] = [];
    const evicted: Item[] = [];
    for (const it of items)
      if (gone?.has(it.env.id)) evicted.push(it);
      else live.push(it);
    const settleEvicted = (): void => {
      for (const it of evicted) this.ackEvicted(senderId, it.env);
      for (const root of evict) this.evict(root);
    };
    const after = live.flatMap((it) => it.after);

    // Not ours to decide: pass the set on toward whoever does. A server that
    // is its own participant's way to the home and can't reach it refuses
    // the set rather than keep a write nobody will decide (inferred: only
    // the writer's chosen hop refuses, so a peer that got the write as a
    // subscriber never nacks it).
    if (decider !== undefined && !decides) {
      const hop = this.hopToward(decider, senderId);
      const origin = live.find((it) => it.guarded)?.env.origin;
      if (
        !hop &&
        origin !== undefined &&
        isClientParticipant(origin) &&
        participantServer(origin) === this.id
      ) {
        return refuse('authority-offline');
      }
    }

    if (!decides) {
      const outerQueue = this.afterQueue;
      this.afterQueue = after;
      try {
        for (const it of live) this.applyOptimistic(senderId, it);
      } finally {
        this.afterQueue = outerQueue;
      }
      settleEvicted();
      return after;
    }

    // We decide: commit the set as a unit.
    const set: OpenSet = {
      decider: 'self',
      entries: [],
      settles: [],
      after,
      mark: this.txMark(),
      envs: new Set(),
    };
    const outerSet = this.currentSet;
    this.currentSet = set;
    try {
      this.commitSet(() => {
        for (const it of live) {
          const { col, env, data } = it;
          // Observed op by op, as they apply: a correction's fresh stamp then
          // sits between the op it corrects and the ones after it, as it
          // would had the ops come one by one.
          this.clock.observe(env.v!);
          if (env.op === 'remove')
            it.preRecipients = this.recipients(col, env.id, env.path, env.ch);
          const own = it.guarded && it.corrected;
          // A correction is the deciding peer's own write: fresh stamp, origin.
          it.v = own ? this.clock.tick() : env.v;
          const pre = col.replica.captureState(env.id);
          const change = col.applyOp(env.op, env.id, env.path, data, it.v, {
            origin: own ? this.id : env.origin,
            channel: env.ch,
          });
          it.change = change;
          if (!change) continue;
          set.entries.push({ col, id: env.id, pre, channel: env.ch });
          try {
            col.runTaps(change);
          } catch (e) {
            if (it.guarded) this.failSet(set, errMsg(e));
            else
              console.error(`[mesh] tap failed for ${env.rtype}:${env.id}:`, e);
          }
          if (set.failed !== undefined) throw new SetRefused(set.failed);
        }
        if (set.failed !== undefined) throw new SetRefused(set.failed);
      });
    } catch (e) {
      if (!(e instanceof SetRefused)) this.failSet(set, errMsg(e));
    } finally {
      this.currentSet = outerSet;
    }
    if (set.failed !== undefined) {
      refuse(set.failed);
      return [];
    }

    for (const it of live) {
      const { col, env, data, corrected, change } = it;
      if (it.guarded)
        this.sendTo(senderId, {
          t: 'ack',
          opId: env.ack!,
          status: corrected ? 'corrected' : 'acked',
          value: corrected ? data : undefined,
          v: corrected ? it.v : undefined,
          rtype: env.rtype,
          id: env.id,
        });
      if (!change) {
        if (it.provisional) this.indexRemove(env.id);
        continue;
      }
      if (it.guarded || it.decider === 'self') this.notePresenceOwner(col, env);
      const fwd: OpEnvelope =
        it.guarded && corrected
          ? { ...env, data, v: it.v, origin: this.id, ack: undefined }
          : it.guarded
            ? { ...env, ack: undefined }
            : { ...env, data };
      // An unguarded op of the set (runtime) still goes on toward its own
      // decider.
      this.relay(
        col,
        fwd,
        senderId,
        it.preRecipients,
        it.guarded ? 'self' : it.decider
      );
    }
    const done = this.closeSet(set);
    settleEvicted();
    return done;
  }

  /** Apply one op of a set this peer doesn't decide: optimistically, its
   *  ack carried back from the decider, passed on toward it. */
  private applyOptimistic(
    senderId: string,
    it: {
      col: AnyCollection;
      env: OpEnvelope;
      data: unknown;
      guarded: boolean;
      decider: string;
      provisional: boolean;
    }
  ): void {
    const { col, env, data } = it;
    this.clock.observe(env.v!);
    const hop =
      it.decider === 'self' ? undefined : this.hopToward(it.decider, senderId);
    if (it.guarded && hop) this.forwardAck(env.ack!, senderId);
    const preRecipients =
      env.op === 'remove'
        ? this.recipients(col, env.id, env.path, env.ch)
        : undefined;
    const change = col.applyOp(env.op, env.id, env.path, data, env.v, {
      origin: env.origin,
      channel: env.ch,
    });
    if (!change) {
      if (it.provisional) this.indexRemove(env.id);
      return;
    }
    if (it.decider === 'self') this.notePresenceOwner(col, env);
    // Non-deciding peers persist remote committed state through taps too
    // (the symmetric-mount case); failures here can't nack, so they log.
    try {
      col.runTaps(change);
    } catch (e) {
      console.error(`[mesh] tap failed for ${env.rtype}:${env.id}:`, e);
    }
    // Relay the VALIDATED data, not the raw env: validate() may correct
    // per-server fields (e.g. a file path localized to this server), and
    // that corrected doc is what our own subscribers — this server's tabs,
    // which trust it — must receive. Downstream peers validate again
    // anyway. data === env.data except for validated upserts, so this is a
    // no-op for patch/remove.
    this.relay(col, { ...env, data }, senderId, preRecipients, it.decider);
  }

  /** Ack a write that an eviction took the place of (see TxVerdict). */
  private ackEvicted(senderId: string, env: OpEnvelope): void {
    if (env.ack)
      this.sendTo(senderId, {
        t: 'ack',
        opId: env.ack,
        status: 'acked',
        rtype: env.rtype,
        id: env.id,
      });
  }

  /** Admission for an incoming op: accepted if the sender is a source of
   *  the data (it granted us read on it), or the ORIGIN holds the right the
   *  op needs on the whole document — delete for a remove, create for an
   *  upsert of a new document, update for any other write. A new document is
   *  placed provisionally before this runs, so create covers children of a
   *  grant's root and below. */
  private admitOp(
    senderId: string,
    env: OpEnvelope,
    col: AnyCollection,
    exists = col.replica.has(env.id)
  ): boolean {
    // Data from where we may read it: the issuer of our read grant (or one
    // of its own participants) is the source of what it sends.
    if (this.isSourceFor(senderId, env.rtype, env.id)) return true;
    const grants = this.grantsFor(env.origin);
    const can = (need: Right): boolean =>
      evaluateAccess(
        grants,
        { rtype: env.rtype, id: env.id },
        need,
        this.isDescendantOrWas
      );
    if (env.op === 'remove') return can('delete');
    if (env.op === 'upsert' && !exists) return can('create');
    return can('update');
  }

  // --- subscriptions (incoming) ---------------------------------------------------------

  /** Admitted when some read grant overlaps the subscription; what it then
   *  receives — snapshot included — is projected per message at egress. One
   *  no grant covers yet is held, and admitted when one appears. */
  private handleSub(senderId: string, msg: SubscribeMsg): void {
    if (this.admitSub(senderId, msg)) return;
    const waiting = this.pendingIn.get(senderId) ?? [];
    waiting.push(msg);
    this.pendingIn.set(senderId, waiting);
    this.sendTo(senderId, { t: 'sub_wait', subId: msg.subId });
  }

  /** Admit the held subscriptions a grant now covers. */
  private admitPending(): void {
    for (const [peerId, waiting] of [...this.pendingIn]) {
      const left = waiting.filter((msg) => !this.admitSub(peerId, msg));
      if (left.length) this.pendingIn.set(peerId, left);
      else this.pendingIn.delete(peerId);
    }
  }

  /** Does some read grant in `grants` overlap `sub`? A subscription rooted
   *  at a document we don't hold (yet) can't be placed: a read grant on its
   *  types then admits it, and egress decides per document as always. */
  private subCovered(grants: Grant[], sub: SubscriptionRequest): boolean {
    const unplaced = sub.root !== undefined && !this.index.has(sub.root.id);
    return grants.some(
      (g) =>
        grantOverlapsSubscription(g, sub, this.isDescendantOrWas) ||
        (unplaced &&
          g.rights.read === true &&
          sub.types.some((t) => g.types.includes(t)))
    );
  }

  private admitSub(senderId: string, msg: SubscribeMsg): boolean {
    if (!this.subCovered(this.grantsFor(senderId), msg.sub)) return false;
    const list = this.inSubs.get(senderId) ?? [];
    list.push({ subId: msg.subId, sub: msg.sub });
    this.inSubs.set(senderId, list);

    const docs: SnapshotDoc[] = [];
    const tombstones: SnapshotTombstone[] = [];
    for (const [rtype, col] of this.collections) {
      if (!col.retainedChannel) continue;
      if (!this.channelOk(msg.sub, col.retainedChannel, col)) continue;
      if (!msg.sub.types.includes(rtype)) continue;
      for (const id of col.replica.ids()) {
        if (!subscriptionMatches(msg.sub, rtype, id, this.index.isDescendant))
          continue;
        docs.push({
          rtype,
          id,
          doc: col.replica.raw(id),
          v: col.replica.rootStamp(id),
          paths: col.replica.pathStampsOf(id),
        });
      }
      // Removed entities are placed where they were (tombChains), so only the
      // tombstones inside the subscription's scope go out; egress then drops
      // any the subscriber's grants don't cover.
      for (const t of col.replica.tombstones()) {
        if (!subscriptionMatches(msg.sub, rtype, t.id, this.isDescendantOrWas))
          continue;
        tombstones.push({ rtype, id: t.id, v: t.v });
      }
    }
    this.sendTo(senderId, {
      t: 'sub_ok',
      subId: msg.subId,
      docs,
      tombstones,
      watermark: this.clock.tick(),
    });
    return true;
  }

  private handleSubOk(senderId: string, msg: SubOkMsg): void {
    const entry = this.outSubs.get(msg.subId);
    if (!entry || entry.peer !== senderId || entry.status === 'active') return;
    clearTimeout(entry.timer);
    entry.status = 'active';
    if (senderId !== this.upstream) this.announceLinks();
    this.clock.observe(msg.watermark);

    // Snapshot state is new state for OUR subscribers too — relay each applied
    // change onward exactly like a live op (a tab subscribed before its server
    // reconciled would otherwise never see the snapshot's docs).
    for (const d of msg.docs) {
      const col = this.collections.get(d.rtype);
      if (!col?.retainedChannel) continue;
      let data = col.cfg.clockFields
        ? this.localizeClocks(col, undefined, d.doc, senderId)
        : d.doc;
      // A snapshot is its source's state, not a write this peer decides
      // (inferred: `decides` is false for snapshot documents).
      const after: (() => void)[] = [];
      try {
        data = col.validateDoc(data, senderId, col.replica.raw(d.id), {
          decides: false,
          store: this.replicaView,
          afterCommit: (fn) => after.push(fn),
        });
      } catch {
        continue; // snapshot doc fails validation — skip it
      }
      const decider = this.deciderFor(col, d.id);
      let anyApplied = false;
      const v = d.v ?? { t: 0, c: 0, n: senderId };
      this.yieldStaleRuntime(entry, senderId, col, d);
      const meta = { origin: senderId, channel: col.retainedChannel };
      const applied = (
        change: ReturnType<AnyCollection['applyOp']>,
        env: OpEnvelope
      ): void => {
        if (!change) return;
        anyApplied = true;
        try {
          col.runTaps(change);
        } catch (e) {
          console.error(
            `[mesh] snapshot tap failed for ${d.rtype}:${d.id}:`,
            e
          );
        }
        this.relay(col, env, senderId, undefined, decider);
      };
      applied(
        col.applyOp('upsert', d.id, undefined, data, v, meta),
        this.snapshotEnv(col, 'upsert', d.id, data, v, senderId)
      );
      // Then each field written after the root, under its own stamp — the
      // root stamp alone loses to a copy we already hold, which would drop a
      // field edit made while we were away.
      for (const [path, pv] of Object.entries(d.paths ?? {})) {
        const value = getPath(data, path);
        applied(col.applyOp('patch', d.id, path, value, pv, meta), {
          ...this.snapshotEnv(col, 'upsert', d.id, value, pv, senderId),
          op: 'patch',
          path,
        });
      }
      if (anyApplied) for (const f of after) this.runAfter(f);
    }
    for (const t of msg.tombstones) {
      const col = this.collections.get(t.rtype);
      if (!col?.retainedChannel) continue;
      // Snapshots ship the sender's WHOLE tombstone set per collection (the
      // sender can't tree-match a removed entity — its containment entry is
      // gone). Scope-filter on OUR side instead: only apply a tombstone whose
      // target we actually hold INSIDE this subscription's scope. Out-of-scope
      // docs (e.g. another scene that happens to share ids with something the
      // sender deleted — a previously-shared copy) must not be killed by an
      // unrelated subscription's snapshot; ids we don't hold are no-ops we
      // need not record (recording would re-export the foreign tombstone).
      if (
        !col.replica.has(t.id) ||
        !subscriptionMatches(entry.sub, t.rtype, t.id, this.index.isDescendant)
      )
        continue;
      const preRecipients = this.recipients(
        col,
        t.id,
        undefined,
        col.retainedChannel
      );
      const decider = this.deciderFor(col, t.id);
      const change = col.applyOp('remove', t.id, undefined, undefined, t.v, {
        origin: senderId,
        channel: col.retainedChannel,
      });
      if (change) {
        try {
          col.runTaps(change);
        } catch (e) {
          console.error(
            `[mesh] snapshot tap failed for ${t.rtype}:${t.id}:`,
            e
          );
        }
        this.relay(
          col,
          this.snapshotEnv(col, 'remove', t.id, undefined, t.v, senderId),
          senderId,
          preRecipients,
          decider
        );
      }
    }

    this.dropAbsentRuntime(entry, senderId, msg);

    const interest = entry.interest;
    interest.resolve?.(interest.handle);
    interest.resolve = undefined;
  }

  /** A snapshot is the source's whole state in the subscription's scope.
   *  On a document collection (`ack: 'authority'`) its docs and tombstones
   *  are reconciled by LWW and nothing else happens: a document missing from
   *  it was never removed, or its tombstone says so. Runtime state (a
   *  retained channel without authority acks — the `runtime` channel) lives
   *  only while its author runs and leaves no tombstones when that author
   *  restarts, so a document we hold that the snapshot lacks is gone at the
   *  source: drop it here, locally, without a tombstone (a later upsert of
   *  any stamp brings it back) and without relaying anything.
   *
   *  Kept: everything `heldFromSender` says the sender doesn't answer for —
   *  documents outside the subscription's scope, those the sender is not a
   *  source for, those this server or its participants wrote, those another
   *  active subscription leg serves from a different peer, our own presence
   *  (we publish it again), and anything changed after the subscription
   *  went out (a write of ours in flight). A runtime document the snapshot
   *  does carry replaces ours even when ours is stamped newer
   *  (`yieldStaleRuntime`). **Decided** (user, 2026-12-22), marked for
   *  observation — see dev-notes/modules/mesh.md "Resubscribe drops runtime
   *  documents". */
  private dropAbsentRuntime(
    entry: OutSub,
    senderId: string,
    msg: SubOkMsg
  ): void {
    const present = new Set(msg.docs.map((d) => `${d.rtype}\0${d.id}`));
    const drops: { col: AnyCollection; id: string }[] = [];
    for (const [rtype, col] of this.collections) {
      if (!this.isRuntimeIn(entry, col)) continue;
      for (const id of col.replica.ids()) {
        if (present.has(`${rtype}\0${id}`)) continue;
        if (!this.heldFromSender(entry, senderId, col, id)) continue;
        drops.push({ col, id });
      }
    }
    // Decided before any is dropped: a child's scope can hang off a parent
    // dropped with it.
    for (const { col, id } of drops) {
      this.presenceOwners.delete(`${col.rtype}\0${id}`);
      col.dropLocal(id, { origin: senderId, channel: col.retainedChannel! });
    }
  }

  /** Is `col` runtime state (its retained channel is retained without
   *  authority acks) that `entry`'s subscription carries? */
  private isRuntimeIn(entry: OutSub, col: AnyCollection): boolean {
    const channel = col.retainedChannel;
    if (!channel) return false;
    const props = this.channels.get(channel);
    if (!props?.retained || props.ack) return false;
    return this.channelOk(entry.sub, channel, col);
  }

  /** Is our copy of runtime document (col, id) one this peer holds only
   *  because `senderId` served it — so `senderId`'s snapshot answers for it?
   *  The caller has checked `isRuntimeIn`. False for documents outside the
   *  leg's scope, those the sender is no source for, our own (`authoredHere`)
   *  and our own presence, anything changed after the subscription went out
   *  (a write of ours in flight), and documents another active leg serves. */
  private heldFromSender(
    entry: OutSub,
    senderId: string,
    col: AnyCollection,
    id: string
  ): boolean {
    const rtype = col.rtype;
    if (!subscriptionMatches(entry.sub, rtype, id, this.index.isDescendant))
      return false;
    if (!this.isSourceFor(senderId, rtype, id)) return false;
    if (this.authoredHere(col, id)) return false;
    if (this.heldPresence.has(`${rtype}\0${id}`)) return false;
    const newest = col.replica.newestStamp(id);
    if (newest && compareHLC(newest, entry.sentAt) > 0) return false;
    return !this.servedElsewhere(entry, rtype, id);
  }

  /** Did this server, or one of its own participants, write (col, id)? Its
   *  root stamp says who created (or last replaced) it. Runtime state lives
   *  as long as its writer runs, so whatever the source we read from says,
   *  and whoever decides writes to it — a collab author that granted us a
   *  write on its scene decides the runtime state our graphs write there —
   *  our own copy stands. Never true on a participant (a tab): its server
   *  holds what it wrote, and a tab write in flight is kept by `sentAt`. */
  private authoredHere(col: AnyCollection, id: string): boolean {
    if (this.upstream) return false;
    const n = col.replica.rootStamp(id)?.n;
    return (
      n !== undefined && (n === this.id || participantServer(n) === this.id)
    );
  }

  /** Before a snapshot document is applied: if it is runtime state we hold
   *  only from `senderId` and our copy carries a newer stamp than the
   *  snapshot's, our copy is from before the sender restarted (with a clock
   *  now behind it) — the snapshot is the sender's whole state, so forget our
   *  stamps and let it apply. */
  private yieldStaleRuntime(
    entry: OutSub,
    senderId: string,
    col: AnyCollection,
    d: SubOkMsg['docs'][number]
  ): void {
    if (!col.replica.has(d.id) || !this.isRuntimeIn(entry, col)) return;
    let snap: HLC = d.v ?? { t: 0, c: 0, n: senderId };
    for (const pv of Object.values(d.paths ?? {}))
      if (compareHLC(pv, snap) > 0) snap = pv;
    const held = col.replica.newestStamp(d.id);
    if (!held || compareHLC(held, snap) <= 0) return;
    if (!this.heldFromSender(entry, senderId, col, d.id)) return;
    col.replica.forgetStamps(d.id);
  }

  /** Does an active leg to a peer other than `entry`'s cover (rtype, id),
   *  from a peer that is a source for it? That peer may still hold it. */
  private servedElsewhere(entry: OutSub, rtype: string, id: string): boolean {
    for (const leg of this.outSubs.values()) {
      if (leg === entry || leg.peer === entry.peer) continue;
      if (leg.status !== 'active') continue;
      if (!subscriptionMatches(leg.sub, rtype, id, this.index.isDescendant))
        continue;
      if (this.isSourceFor(leg.peer, rtype, id)) return true;
    }
    return false;
  }

  // --- acks --------------------------------------------------------------------------------

  private handleAck(senderId: string, msg: AckMsg): void {
    const fwd = this.forwardedAcks.get(msg.opId);
    if (fwd) {
      this.forwardedAcks.delete(msg.opId);
      clearTimeout(fwd.timer);
      const col =
        msg.rtype !== undefined ? this.collections.get(msg.rtype) : undefined;
      const value =
        msg.value !== undefined && col?.cfg.clockFields
          ? this.localizeClocks(col, undefined, msg.value, senderId)
          : msg.value;
      // We applied the write as it was; a correction replaces it here and
      // for our subscribers too. (A refusal arrives as the deciding peer's
      // restatement, see issueCanonical.)
      if (
        msg.status === 'corrected' &&
        col?.retainedChannel &&
        msg.id !== undefined &&
        msg.v &&
        value !== undefined
      ) {
        this.clock.observe(msg.v);
        const env: OpEnvelope = {
          t: 'op',
          rtype: col.rtype,
          op: 'upsert',
          id: msg.id,
          data: value,
          v: msg.v,
          origin: senderId,
          ch: col.retainedChannel,
        };
        const change = col.applyOp('upsert', msg.id, undefined, value, msg.v, {
          origin: senderId,
          channel: col.retainedChannel,
        });
        if (change) {
          this.safeTaps(col, change);
          this.relay(
            col,
            env,
            senderId,
            undefined,
            this.deciderFor(col, msg.id)
          );
        }
      }
      this.transmit(fwd.to, value === msg.value ? msg : { ...msg, value });
      return;
    }
    const p = this.pendingAcks.get(msg.opId);
    if (!p) return;
    this.pendingAcks.delete(msg.opId);
    clearTimeout(p.timer);

    if (msg.status === 'acked') {
      if (p.undo) this.pushUndo(p.undo, p.undoGroup);
      p.resolve({ status: 'acked' });
      return;
    }
    // The decider's document is on its clock, like any incoming data.
    if (msg.value !== undefined && p.col.cfg.clockFields)
      msg = {
        ...msg,
        value: this.localizeClocks(p.col, undefined, msg.value, senderId),
      };
    if (msg.status === 'corrected') {
      // A correction carries the whole corrected document, whatever shape
      // the write had.
      if (msg.v) {
        this.clock.observe(msg.v);
        const change = p.col.applyOp(
          'upsert',
          p.id,
          undefined,
          msg.value,
          msg.v,
          { origin: senderId, channel: p.col.retainedChannel ?? 'committed' }
        );
        if (change) this.safeTaps(p.col, change);
      }
      // The decider stored a normalized value — log THAT as the action's
      // result so a later guarded undo matches the doc's real state.
      if (p.undo) {
        p.undo.after = p.col.replica.raw(p.id);
        this.pushUndo(p.undo, p.undoGroup);
      }
      p.resolve({ status: 'corrected', value: msg.value });
      return;
    }
    // rejected: roll back our optimistic write (recency-gated), then converge
    // on the decider's current value carried in the nack.
    this.revertPending(p);
    if (msg.value !== undefined && msg.v) {
      this.clock.observe(msg.v);
      const change = p.col.applyOp(
        'upsert',
        p.id,
        undefined,
        msg.value,
        msg.v,
        {
          origin: senderId,
          channel: p.col.retainedChannel ?? 'committed',
        }
      );
      if (change) this.safeTaps(p.col, change);
    }
    p.resolve({
      status: 'rejected',
      reason: msg.reason ?? 'rejected',
      current: msg.value,
    });
  }

  private expirePending(opId: string): void {
    const p = this.pendingAcks.get(opId);
    if (!p) return;
    this.pendingAcks.delete(opId);
    this.revertPending(p);
    p.resolve({ status: 'reverted' });
  }

  /** Recency gate: roll back only if our write is still the newest on the doc
   *  — otherwise someone built on top and the rollback would clobber them. */
  private revertPending(p: PendingAck): void {
    const newest = p.col.replica.newestStamp(p.id);
    if (!newest || compareHLC(newest, p.stamp) !== 0) return;
    const restored = p.col.replica.restoreState(p.id, p.pre, {
      origin: this.id,
      channel: p.col.retainedChannel ?? 'committed',
    });
    p.col.notify(restored);
  }

  // --- routing -------------------------------------------------------------------------------

  /** Participants whose admitted interest covers this key+channel. */
  /** Remember to carry the ack for `opId` back to `writer`. */
  private forwardAck(opId: string, writer: string): void {
    const timer = setTimeout(
      () => this.forwardedAcks.delete(opId),
      (this.cfg.ackTimeoutMs ?? 4000) * 2
    );
    this.forwardedAcks.set(opId, { to: writer, timer });
  }

  /** Restate what stands for `id` after refusing a write others may already
   *  hold (one that came through a forwarder): the current document — or its
   *  removal — re-issued under a fresh stamp to every subscriber. */
  private issueCanonical(col: AnyCollection, id: string): void {
    const ch = col.retainedChannel;
    if (!ch) return;
    const doc = col.replica.raw(id);
    const op = doc === undefined ? 'remove' : 'upsert';
    const targets = new Set(this.recipients(col, id, undefined, ch));
    const v = this.clock.tick();
    col.applyOp(op, id, undefined, doc, v, { origin: this.id, channel: ch });
    this.deliver(
      { t: 'op', rtype: col.rtype, op, id, data: doc, v, origin: this.id, ch },
      targets
    );
  }

  /** Subscribers whose interest covers document (col, id) on `channel`.
   *  Per document: the path a write touches doesn't matter. */
  private recipients(
    col: AnyCollection,
    id: string,
    _path: string | undefined,
    channel: string
  ): string[] {
    const out: string[] = [];
    for (const [peerId, subs] of this.inSubs) {
      if (!this.links.has(peerId)) continue;
      for (const s of subs) {
        if (!this.channelOk(s.sub, channel, col)) continue;
        if (
          subscriptionMatches(s.sub, col.rtype, id, this.index.isDescendant)
        ) {
          out.push(peerId);
          break;
        }
      }
    }
    return out;
  }

  /** Fan a locally-originated env out: interested subscribers, plus the
   *  next hop toward whoever decides the write. `decider` is worked out by
   *  the caller before the write applied (a remove's place is gone after). */
  private fanout(
    col: AnyCollection,
    env: OpEnvelope,
    preRecipients: string[] | undefined,
    decider: string
  ): void {
    const targets = new Set(
      preRecipients ?? this.recipients(col, env.id, env.path, env.ch)
    );
    const hop = this.hopToward(decider);
    if (hop) targets.add(hop);
    this.deliver(env, targets);
  }

  /** Forward a remote env onward: to our other subscribers and, for a
   *  stamped write, on toward whoever decides it (`decider`, worked out
   *  before the write applied; undefined: not passed on). */
  private relay(
    col: AnyCollection,
    env: OpEnvelope,
    senderId: string,
    preRecipients: string[] | undefined,
    decider: string | undefined
  ): void {
    // An endpoint (a tab) forwards nothing: a direct subscriber gets from it
    // only what it authors.
    if (this.upstream) return;
    const targets = new Set(
      preRecipients ?? this.recipients(col, env.id, env.path, env.ch)
    );
    // A write whose home is elsewhere goes on toward it.
    if (env.v && decider !== undefined) {
      const hop = this.hopToward(decider, senderId);
      if (hop) targets.add(hop);
    }
    targets.delete(senderId);
    targets.delete(env.origin);
    // Send once per path: a recipient that reaches the origin directly
    // already has this lossy op first-hand. Reliable traffic is still
    // relayed — it is the path that survives a direct link dropping silently.
    if (this.channels.get(env.ch)?.transport === 'lossy')
      for (const t of [...targets])
        if (this.directLinks.get(t)?.has(env.origin)) targets.delete(t);
    this.deliver(env, targets);
  }

  private deliver(env: OpEnvelope, targets: Set<string>): void {
    const lossy = this.channels.get(env.ch)?.transport === 'lossy';
    for (const t of targets) {
      if (t === this.id) continue;
      // Inside a tx scope, stamped ops wait to go out together.
      if (this.txOut && env.v && !lossy) {
        const list = this.txOut.get(t);
        if (list) list.push(env);
        else this.txOut.set(t, [env]);
      } else this.transmit(t, env, lossy);
    }
  }

  // --- egress ---------------------------------------------------------------------------------
  //
  // THE choke point: every message this peer sends goes through `transmit`,
  // which filters it through the recipient's grants. Per document: a
  // recipient gets a document whole or not at all.

  private transmit(peerId: string, msg: MeshMessage, lossy = false): void {
    const link = this.links.get(peerId);
    if (!link) return;
    const out = this.egress(peerId, msg);
    if (!out) return;
    if (!lossy) this.blobService.noteEgress(peerId, out);
    if (lossy && link.sendLossy) link.sendLossy(out);
    else link.send(out);
  }

  /** What `peerId` may receive of `msg`, or null for nothing. */
  private egress(peerId: string, msg: MeshMessage): MeshMessage | null {
    switch (msg.t) {
      case 'op':
        // A reply goes toward its addressee: to it, its server, or our own
        // server (the hops `nextHop` picks from). It sits in no tree, so no
        // grant covers it.
        if (msg.re !== undefined)
          return msg.to !== undefined &&
            (msg.to === peerId ||
              participantServer(msg.to) === peerId ||
              peerId === this.upstream)
            ? msg
            : null;
        // A write goes to whoever let us make it; everything else to those
        // who may read the document.
        if (this.grantorOfWrite(peerId, msg.rtype, msg.id)) return msg;
        return this.readable(peerId, msg.rtype, msg.id) ? msg : null;
      case 'tx': {
        // Each op as it would travel alone; what is left of the set goes.
        const ops: OpEnvelope[] = [];
        for (const op of msg.ops) {
          const out = this.egress(peerId, op) as OpEnvelope | null;
          if (out) ops.push(out);
        }
        if (ops.length === 0) return null;
        if (ops.length === 1) return ops[0];
        return ops.length === msg.ops.length ? msg : { ...msg, ops };
      }
      case 'sub_ok': {
        const docs = msg.docs.filter((d) =>
          this.readable(peerId, d.rtype, d.id)
        );
        const tombstones = msg.tombstones.filter((t) =>
          this.readable(peerId, t.rtype, t.id)
        );
        return { ...msg, docs, tombstones };
      }
      case 'ack': {
        if (msg.value === undefined) return msg;
        // A rejected writer must not learn a value it cannot read.
        return msg.rtype !== undefined &&
          msg.id !== undefined &&
          this.readable(peerId, msg.rtype, msg.id)
          ? msg
          : { ...msg, value: undefined, v: undefined };
      }
      default:
        return msg;
    }
  }

  /** Ephemeral channel selections implicitly include the retained channel —
   *  opting out of model updates is never what anyone means. */
  private channelOk(
    sub: SubscriptionRequest,
    channel: string,
    col: AnyCollection
  ): boolean {
    const selected = sub.channels;
    if (!selected || selected.length === 0) return true;
    if (selected.includes(channel)) return true;
    return channel === col.retainedChannel;
  }

  // --- helpers ----------------------------------------------------------------------------------

  /** Op envelope for relaying one snapshot-applied doc/tombstone onward. */
  private snapshotEnv(
    col: AnyCollection,
    op: 'upsert' | 'remove',
    id: string,
    data: unknown,
    v: HLC,
    origin: string
  ): OpEnvelope {
    return {
      t: 'op',
      rtype: col.rtype,
      op,
      id,
      data,
      v,
      origin,
      ch: col.retainedChannel!,
    };
  }

  private envelope(
    col: AnyCollection,
    w: LocalWrite,
    v: HLC | undefined,
    opId?: string
  ): OpEnvelope {
    return {
      t: 'op',
      rtype: col.rtype,
      op: w.op,
      id: w.id,
      path: w.path,
      data: w.op === 'remove' ? undefined : w.data,
      v,
      origin: this.id,
      ch: w.channel,
      ack: opId,
      to: w.to,
      mid: w.mid,
      re: w.re,
    };
  }

  // --- addressed delivery + request/reply ------------------------------------------------
  //
  // The routing seam: `nextHop` is where a destination participant becomes a
  // link. Today that is the participant itself, else its server, else our
  // upstream server; direct links (principle 8) slot in here without changing callers.

  private nextHop(to: string, exclude?: string): string | undefined {
    for (const c of [to, participantServer(to), this.upstream])
      if (c && c !== exclude && c !== this.id && this.links.has(c)) return c;
    return undefined;
  }

  /** Has this unstamped op already been applied (it came over another path)?
   *  Tracks, per origin, its current instance epoch and a window of sequence
   *  numbers. Ops from an older instance of the origin are dropped too. */
  private alreadySeen(env: OpEnvelope): boolean {
    if (env.q === undefined || env.qe === undefined) return false;
    let s = this.seen.get(env.origin);
    if (!s || s.qe !== env.qe) {
      if (s && env.qe < s.qe) return true;
      s = { qe: env.qe, max: 0, ids: new Set() };
      this.seen.delete(env.origin); // re-insert: Map order = recency
      this.seen.set(env.origin, s);
      if (this.seen.size > SEEN_ORIGINS) {
        const oldest = this.seen.keys().next().value;
        if (oldest !== undefined) this.seen.delete(oldest);
      }
    }
    if (env.q <= s.max - SEEN_WINDOW || s.ids.has(env.q)) return true;
    s.ids.add(env.q);
    if (env.q > s.max) s.max = env.q;
    if (s.ids.size > SEEN_WINDOW)
      for (const q of s.ids) if (q <= s.max - SEEN_WINDOW) s.ids.delete(q);
    return false;
  }

  /** PeerCore: send `w` to `w.to` and await its reply. */
  request<T extends object>(
    c: Collection<T>,
    w: LocalWrite,
    timeoutMs: number
  ): Promise<RequestOutcome> {
    const to = w.to!;
    if (!this.nextHop(to)) return Promise.resolve({ status: 'unreachable' });
    const mid = uuid();
    return new Promise<RequestOutcome>((resolve) => {
      const timer = setTimeout(() => {
        this.pendingRequests.delete(mid);
        resolve({ status: 'timeout' });
      }, timeoutMs);
      this.pendingRequests.set(mid, { to, resolve, timer });
      this.localWrite(c, { ...w, mid });
    });
  }

  private handleReply(env: OpEnvelope): void {
    const p = this.pendingRequests.get(env.re!);
    // Only the addressee answers; a hop on the way may only report failure.
    if (!p || (env.origin !== p.to && env.err === undefined)) return;
    this.pendingRequests.delete(env.re!);
    clearTimeout(p.timer);
    p.resolve(
      env.err === 'unreachable'
        ? { status: 'unreachable' }
        : env.err !== undefined
          ? { status: 'error', reason: env.err }
          : { status: 'replied', data: env.data }
    );
  }

  private replyEnvelope(
    req: OpEnvelope,
    data: unknown,
    err?: string
  ): OpEnvelope {
    return {
      t: 'op',
      rtype: req.rtype,
      op: 'upsert',
      id: req.id,
      data,
      origin: this.id,
      ch: req.ch,
      to: req.origin,
      re: req.mid,
      err,
      qe: this.epoch,
      q: ++this.seq,
    };
  }

  private revalidateInSubs(): void {
    for (const [peerId, subs] of [...this.inSubs]) {
      const grants = this.grantsFor(peerId);
      const kept = subs.filter((s) => this.subCovered(grants, s.sub));
      if (kept.length) this.inSubs.set(peerId, kept);
      else this.inSubs.delete(peerId);
    }
  }

  private safeTaps(
    col: AnyCollection,
    change: Parameters<AnyCollection['runTaps']>[0]
  ): void {
    try {
      col.runTaps(change);
    } catch (e) {
      console.error('[mesh] tap failed:', e);
    }
  }

  private sendTo(peerId: string, msg: MeshMessage): void {
    this.transmit(peerId, msg);
  }

  private notifyStatus(): void {
    const s = this.status();
    for (const cb of [...this.statusObservers]) cb(s);
  }
}

/** Single addressable cell over a `{ id, value }` collection. Committed writes
 *  go whole-doc (create-or-replace); ephemeral writes overlay the root. */
export class MeshValue<V> {
  constructor(
    private readonly col: Collection<{ id: string; value: V }>,
    readonly id: string
  ) {}

  get(): V | undefined {
    return this.col.get(this.id)?.value;
  }

  set(value: V, opts?: { channel?: string }): WriteHandle {
    return this.col.set(this.id, '', { id: this.id, value }, opts);
  }

  observe(cb: (value: V | undefined) => void): () => void {
    return this.col.observe(this.id, (change) => cb(change.doc?.value));
  }
}

export function createMeshPeer(cfg: MeshPeerConfig): MeshPeer {
  return new MeshPeer(cfg);
}

/** Dedup window per origin, and how many origins are tracked. */
const SEEN_WINDOW = 1024;
const SEEN_ORIGINS = 4096;

function done(o: WriteOutcome): WriteHandle {
  return { ack: Promise.resolve(o) };
}

/** Classify a committed write by its before/after committed values. */
/** An undo-log entry with what replaying it needs: a document write and its
 *  collection, or a step. */
interface Resolved {
  e?: UndoEntry;
  col?: AnyCollection;
  step?: UndoStep;
}

const resolveEntry =
  (collections: Map<string, AnyCollection>) =>
  (e: UndoEntry | UndoStep): Resolved =>
    'undo' in e && typeof e.undo === 'function'
      ? { step: e }
      : { e: e as UndoEntry, col: collections.get((e as UndoEntry).rtype) };

function makeUndoEntry(
  rtype: string,
  id: string,
  before: unknown,
  after: unknown
): UndoEntry {
  const op: UndoOp =
    before === undefined
      ? 'created'
      : after === undefined
        ? 'removed'
        : 'modified';
  return { rtype, id, op, before, after };
}

/** What the `beforeTx` hooks see of an op. */
function txOpOf(env: OpEnvelope, data: unknown): TxOp {
  return {
    rtype: env.rtype,
    op: env.op,
    id: env.id,
    path: env.path,
    data: env.op === 'remove' ? undefined : data,
    origin: env.origin,
  };
}

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

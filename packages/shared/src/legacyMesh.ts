/**
 * TEMP(mesh-0.4, with the old paths): helpers of mesh 0.3 that 0.4 no longer
 * exports, for vspark's older paths beside the mesh: the object-share relay
 * (backend sync/grants.ts, sync/meshRouter.ts, sync/containmentIndex.ts) and the
 * client mesh's clock (multiplayer/browserMesh.ts, frontend mesh/clientMesh.ts).
 * Nothing on the mesh itself may use them: it does its own checks. They go with
 * those paths (plans/mesh-sole-channel.md, W7).
 */
import {
  type Grant,
  type GrantTarget,
  participantServer,
  type Right,
  type Subscription,
} from '@fennsorenn/mesh';

/** Is `childId` below `ancestorId`? `rtype` is the child's type. */
export type IsDescendant = (
  rtype: string,
  childId: string,
  ancestorId: string
) => boolean;

/** Estimate `offset = remoteClock − localClock` from one ping round-trip:
 *  ping sent at `localSendT`, pong (carrying the peer's `remoteT`) received at
 *  `localRecvT`. Assumes symmetric latency (remoteT sampled mid-flight). */
function estimateClockOffset(
  localSendT: number,
  remoteT: number,
  localRecvT: number
): number {
  return remoteT - (localSendT + localRecvT) / 2;
}

/** A smoothed per-origin clock-offset tracker. `observe()` folds in a fresh
 *  round-trip estimate; `offset()` returns the current best estimate (0 until
 *  the first observation). EMA-smoothed to ride out jitter. */
export function makeOffsetTracker(alpha = 0.2): {
  observe: (localSendT: number, remoteT: number, localRecvT: number) => void;
  offset: () => number;
} {
  let off = 0;
  let seeded = false;
  return {
    observe: (s, r, e) => {
      const sample = estimateClockOffset(s, r, e);
      off = seeded ? off + alpha * (sample - off) : sample;
      seeded = true;
    },
    offset: () => off,
  };
}

/** Split an address back into its parts. */
export function parseKey(key: string): {
  rtype: string;
  id: string;
  subPath?: string;
} {
  const first = key.indexOf(':');
  if (first < 0) return { rtype: key, id: '' };
  const second = key.indexOf(':', first + 1);
  if (second < 0)
    return { rtype: key.slice(0, first), id: key.slice(first + 1) };
  return {
    rtype: key.slice(0, first),
    id: key.slice(first + 1, second),
    subPath: key.slice(second + 1),
  };
}

/** Does a single grant authorize `need` on the target document? The root
 *  match compares ids only: the containment index is keyed by bare id, so a
 *  document that reuses its node's id (node_stream) counts as "at" the root. */
export function grantAllows(
  g: Grant,
  t: GrantTarget,
  need: Right,
  isDescendant: IsDescendant
): boolean {
  if (!g.rights[need] || !g.types.includes(t.rtype)) return false;
  const atRoot = t.id === g.root.id;
  const below =
    t.parentId !== undefined && need === 'create'
      ? t.parentId !== null &&
        (t.parentId === g.root.id || isDescendant('', t.parentId, g.root.id))
      : isDescendant(t.rtype, t.id, g.root.id);
  if (need === 'read' || need === 'update') return atRoot || below;
  return !atRoot && below;
}

/** Union over grants: any grant that allows ⇒ allowed. */
export function evaluateAccess(
  grants: readonly Grant[],
  t: GrantTarget,
  need: Right,
  isDescendant: IsDescendant
): boolean {
  return grants.some((g) => grantAllows(g, t, need, isDescendant));
}

/** Grantee ids that cover a requester: itself, its owning server, and '*'
 *  (everyone: the "share with everyone connected" share). */
export function granteeCandidates(requester: string): string[] {
  const server = participantServer(requester);
  return server === requester ? [requester, '*'] : [requester, server, '*'];
}

/** Does document (rtype, id) fall within a subscription's interest? */
export function subscriptionMatches(
  sub: Subscription,
  rtype: string,
  id: string,
  isDescendant: IsDescendant
): boolean {
  if (!sub.types.includes(rtype)) return false;
  if (!sub.root) return true;
  return id === sub.root.id || isDescendant(rtype, id, sub.root.id);
}

export interface ContainmentSchema {
  /** Field on the entity DTO holding its parent id (e.g. 'parentId', 'nodeId').
   *
   *  Several fields may be given when an entity can hang off more than one kind
   *  of owner — a track clip belongs to a scene node OR a compose layer — in
   *  which case the first one present on the doc wins. */
  parentField: string | string[];
  /** rtypes a parent may be (cross-type containment). */
  parentTypes: string[];
  /** may this entity have a null parent (be a root)? */
  canBeRoot: boolean;
  /** field holding the fractional order key among siblings (optional). */
  orderField?: string;
  /** field that scopes roots (e.g. 'rootSceneNodeId') (optional). */
  scopeField?: string;
}

/** Per-rtype schema lookup; `undefined` ⇒ the rtype has no containment rules. */
export type SchemaProvider = (rtype: string) => ContainmentSchema | undefined;

export interface StructuralCheck {
  ok: boolean;
  reason?: string;
}

interface IndexNode {
  rtype: string;
  id: string;
  parentId: string | null;
  order: string;
  scope: string | null;
  data: unknown;
}

const get = (data: unknown, field?: string | string[]): unknown => {
  if (!field) return undefined;
  const d = data as Record<string, unknown>;
  if (typeof field === 'string') return d[field];
  for (const f of field) if (d[f] != null) return d[f];
  return undefined;
};

/** Sort comparator: fractional order key, then id (stable concurrent tiebreak). */
function byOrder(a: IndexNode, b: IndexNode): number {
  if (a.order !== b.order) return a.order < b.order ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export class ContainmentIndex {
  private readonly nodes = new Map<string, IndexNode>();
  /** parentId (or null for roots) → child ids */
  private readonly children = new Map<string | null, Set<string>>();

  /** Where a containment walk goes on from an id this index does not hold,
   *  or from a held root (null parent). Set by the host; the mesh maps a
   *  participant address to its server's address, so a participant's home
   *  counts as below its server's home. Affects coverage (isDescendant) only. */
  outerParent?: (id: string) => string | undefined;

  constructor(
    private readonly schema: SchemaProvider,
    opts?: { outerParent?: (id: string) => string | undefined }
  ) {
    this.outerParent = opts?.outerParent;
  }

  /** The next id up a coverage walk from `id`: its parent, or for an unheld
   *  id or a held root, `outerParent(id)`. */
  private walkUp(id: string): string | null {
    const n = this.nodes.get(id);
    if (n && n.parentId !== null) return n.parentId;
    return this.outerParent?.(id) ?? null;
  }

  /** Apply a create/update. Re-parents in the children map when the parent changed. */
  upsert(rtype: string, id: string, data: unknown): void {
    const s = this.schema(rtype);
    const parentId = (get(data, s?.parentField) as string | null) ?? null;
    const order = s?.orderField ? String(get(data, s.orderField) ?? '') : '';
    const scope = (get(data, s?.scopeField) as string | null) ?? null;

    const prev = this.nodes.get(id);
    if (prev && prev.parentId !== parentId)
      this.children.get(prev.parentId)?.delete(id);

    this.nodes.set(id, { rtype, id, parentId, order, scope, data });
    let set = this.children.get(parentId);
    if (!set) this.children.set(parentId, (set = new Set()));
    set.add(id);
  }

  remove(id: string): void {
    const n = this.nodes.get(id);
    if (!n) return;
    this.nodes.delete(id);
    this.children.get(n.parentId)?.delete(id);
  }

  has(id: string): boolean {
    return this.nodes.has(id);
  }
  byId(id: string): unknown | undefined {
    return this.nodes.get(id)?.data;
  }
  rtypeOf(id: string): string | undefined {
    return this.nodes.get(id)?.rtype;
  }
  parentOf(id: string): string | null | undefined {
    return this.nodes.get(id)?.parentId;
  }

  /** Direct children of `id`, ordered; optionally filtered to one rtype. */
  childrenOf(id: string, type?: string): string[] {
    return [...(this.children.get(id) ?? [])]
      .map((cid) => this.nodes.get(cid))
      .filter((n): n is IndexNode => !!n && (!type || n.rtype === type))
      .sort(byOrder)
      .map((n) => n.id);
  }

  /** Top-level entities (null parent), ordered; optionally within one scope. */
  roots(scope?: string): string[] {
    return [...(this.children.get(null) ?? [])]
      .map((id) => this.nodes.get(id))
      .filter(
        (n): n is IndexNode => !!n && (scope === undefined || n.scope === scope)
      )
      .sort(byOrder)
      .map((n) => n.id);
  }

  /** `id` + all descendants (cross-type transitive closure), in BFS order. */
  subtree(id: string): string[] {
    if (!this.nodes.has(id)) return [];
    const out: string[] = [];
    const queue: string[] = [id];
    while (queue.length) {
      const cur = queue.shift()!;
      out.push(cur);
      for (const c of this.childrenOf(cur)) queue.push(c);
    }
    return out;
  }

  /** Is `childId` at or below `ancestorId`? (rtype unused — containment is
   *  cross-type; the arg keeps the {@link IsDescendant} signature.) */
  isDescendant = (
    _rtype: string,
    childId: string,
    ancestorId: string
  ): boolean => {
    let cur = this.walkUp(childId);
    const seen = new Set<string>([childId]);
    while (cur && !seen.has(cur)) {
      if (cur === ancestorId) return true;
      seen.add(cur);
      cur = this.walkUp(cur);
    }
    return false;
  };

  /** Integrity gate for an inbound create/reparent: parent-type allowed, parent
   *  exists, and no cycle. Run alongside the grant (AuthZ) check; drop on !ok. */
  checkStructural(
    rtype: string,
    id: string,
    proposedParentId: string | null
  ): StructuralCheck {
    const s = this.schema(rtype);
    if (!s) return { ok: true }; // no containment rules for this rtype
    if (proposedParentId == null)
      return s.canBeRoot
        ? { ok: true }
        : { ok: false, reason: `${rtype} requires a parent` };
    const parent = this.nodes.get(proposedParentId);
    if (!parent) return { ok: false, reason: 'parent does not exist' };
    if (!s.parentTypes.includes(parent.rtype))
      return {
        ok: false,
        reason: `parent type '${parent.rtype}' not allowed for '${rtype}'`,
      };
    if (
      proposedParentId === id ||
      this.isDescendant(rtype, proposedParentId, id)
    )
      return { ok: false, reason: 'would create a cycle' };
    return { ok: true };
  }
}

/**
 * What a behavior manager runs: the behavior's STORED graph (a `logic` row
 * with owner_kind 'behavior', migration 047), falling back to the kind's
 * template when none is stored or the stored one cannot be built.
 *
 * Read from SQLite, like the behavior rows the managers already sync from:
 * the persistence tap writes the row before any side effect runs, so a
 * manager refreshed from a tap sees the committed graph.
 *
 * Shared by every behavior manager so they agree on three things: where the
 * graph comes from, when a running graph is stale (`programChanged` — node
 * positions don't count), and which context a node gets injected
 * (`behaviorContextConfig` — by node KIND, so a `scene_entity`, `behavior_id`
 * or `settings` node the user adds on the canvas works like the template's).
 */
import { projectIdOf } from '../mesh/stored.js';
import { guestProjectOf } from '../mesh/activation.js';
import { getDb } from '../db/index.js';
import {
  toGraphDescriptor,
  type GraphDescriptor,
  type GraphDescriptorDoc,
} from '@vspark/shared/signal';
import { graphFingerprint } from '@vspark/shared/actions';
import { NODE_REGISTRY, checkNodeOwners } from '../signal/registry.js';
import { behaviorGraphId, behaviorTemplateGraph } from './templates.js';
import { getMeshCollection } from '../mesh/index.js';

/**
 * Reject a behavior graph that cannot run: an unknown node kind (the engine
 * refuses to build it), an edge to a node that does not exist, or a node
 * whose kind's `owners` metadata leaves behaviors out (`checkNodeOwners`; no
 * built-in kind does). The context nodes other logic refuses (`settings`,
 * `behavior_id`, `scene_entity`) list behaviors — their managers feed them.
 *
 * Nodes that only do something inside Logic (chat / hotkey / OBS / trigger
 * event sources, which LogicManager routes) are NOT rejected: they build and
 * run, they just never receive an event in a behavior graph.
 */
export function validateBehaviorGraph(
  d: GraphDescriptor,
  prev?: GraphDescriptor
): void {
  // A node of an unknown kind that the graph already had (same id and kind)
  // is kept: its plugin may simply not be installed right now, and refusing
  // the write would make the rest of the graph uneditable. Only ADDING an
  // unknown node is refused. The engine runs such nodes as inert placeholders.
  const kept = new Set(
    (prev?.nodes ?? []).map((n) => `${n.id}\u0000${n.kind}`)
  );
  const ids = new Set<string>();
  for (const n of d.nodes) {
    if (!NODE_REGISTRY.has(n.kind) && !kept.has(`${n.id}\u0000${n.kind}`))
      throw new Error(`Behavior graph uses unknown node kind "${n.kind}".`);
    ids.add(n.id);
  }
  checkNodeOwners(d, 'behavior', 'Behavior graph', prev);
  for (const e of d.edges)
    if (!ids.has(e.fromNodeId) || !ids.has(e.toNodeId))
      throw new Error(
        `Behavior graph edge ${e.fromNodeId}.${e.fromPort} → ` +
          `${e.toNodeId}.${e.toPort} references a missing node.`
      );
}

/** The stored graph of a behavior (runtime form), if any. */
export function storedBehaviorGraph(
  behaviorId: string
): { id: string; name: string; descriptor: GraphDescriptor } | null {
  const row = getDb()
    .prepare(
      "SELECT id, name, descriptor FROM logic WHERE owner_kind = 'behavior' AND owner_id = ? ORDER BY created_at LIMIT 1"
    )
    .get(behaviorId) as
    | { id: string; name: string; descriptor: string }
    | undefined;
  if (!row) {
    // One in a mounted scene has no row.
    const g = getMeshCollection('logic')?.children(behaviorId)[0];
    return g
      ? {
          id: g.id as string,
          name: String(g.name ?? ''),
          descriptor: toGraphDescriptor(
            (g.descriptor ?? {}) as GraphDescriptorDoc
          ),
        }
      : null;
  }
  return {
    id: row.id,
    name: row.name,
    descriptor: toGraphDescriptor(
      JSON.parse(row.descriptor || '{}') as GraphDescriptorDoc
    ),
  };
}

/** The descriptor a manager should run for a behavior. Its id is always the
 *  behavior's runtime graph id (e.g. `vmc-pipeline:<id>`). */
export function behaviorDescriptorToRun(
  kind: string,
  behaviorId: string,
  config: unknown
): GraphDescriptor {
  const id = behaviorGraphId(kind, behaviorId);
  try {
    const stored = storedBehaviorGraph(behaviorId);
    if (stored) {
      validateBehaviorGraph(stored.descriptor);
      return {
        ...stored.descriptor,
        id,
        label: stored.name || stored.descriptor.label,
        readonly: false,
      };
    }
  } catch (e) {
    console.error(
      `[Behaviors] stored graph of ${behaviorId} cannot run, using the template:`,
      e
    );
  }
  return (
    behaviorTemplateGraph(kind, behaviorId, config) ?? {
      id,
      label: kind,
      readonly: false,
      nodes: [],
      edges: [],
    }
  );
}

const fpCache = new WeakMap<GraphDescriptor, string>();
const fpOf = (d: GraphDescriptor): string => {
  let fp = fpCache.get(d);
  if (fp === undefined) fpCache.set(d, (fp = graphFingerprint(d)));
  return fp;
};

/** Does `next` run differently from the `running` descriptor? Structure only:
 *  moving nodes on the canvas does not rebuild (and reset) a running graph. */
export function programChanged(
  running: GraphDescriptor | undefined,
  next: GraphDescriptor
): boolean {
  return !running || fpOf(running) !== fpOf(next);
}

/** A behavior's config as its graph nodes see it: everything but
 *  `_nodeState`, which holds the graph's own persisted node state (restored
 *  through the state getter, not through node config). Every manager stores
 *  and hands out this form. */
export function liveBehaviorConfig(
  config: Record<string, unknown>
): Record<string, unknown> {
  const { _nodeState: _ignored, ...live } = config;
  return live;
}

/** Config a node gets from the behavior it runs in, by node kind:
 *  `scene_entity` → the behavior's scene node, `behavior_id` → the behavior,
 *  `settings` → the behavior's live config (`_settings`). Merge it over the
 *  node's own config. */
export function behaviorContextConfig(
  kind: string | undefined,
  ctx: {
    behaviorId: string;
    sceneNodeId: string;
    settings: Record<string, unknown>;
  }
): Record<string, unknown> {
  // Every node gets the project as `_projectId`, as in Logic graphs, so
  // project-scoped nodes (a colour from the default colour set) work in a
  // behavior graph too. Underscore-prefixed: never user config.
  const _projectId =
    projectIdOf(ctx.sceneNodeId) ??
    guestProjectOf(ctx.sceneNodeId) ??
    undefined;
  switch (kind) {
    case 'scene_entity':
      return { nodeId: ctx.sceneNodeId, _projectId };
    case 'behavior_id':
      return { behaviorId: ctx.behaviorId, _projectId };
    case 'settings':
      return { _settings: ctx.settings, _projectId };
    default:
      return { _projectId };
  }
}

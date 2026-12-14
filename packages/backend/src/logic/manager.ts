/**
 * LogicManager — lifecycle owner for *all* user-authored standalone
 * graphs: project-scoped, scene-node-scoped, and compose-layer-scoped. Unlike
 * behavior-owned graphs (one per behaviors row, hosted by its behavior
 * manager), these are user-authored: edits flow in via REST and the manager
 * re-instantiates the underlying SignalGraph.
 *
 * Context-node availability depends on owner_kind:
 *   - 'project'        — no context nodes at all.
 *   - 'scene_node'     — `scene_entity` is auto-fed the attached node's id and
 *                        outputs a `SceneNode`; settings / behavior_id
 *                        are still forbidden.
 *   - 'compose_layer'  — `scene_entity` is auto-fed the layer's id and outputs a
 *                        `ComposeLayer` (its output type follows the scope via
 *                        `inferSceneEntity`); behavior context still forbidden.
 *   - 'action'         — an Action's graph (dev-notes/modules/actions.md): the
 *                        `settings` node is allowed and reads the action's live
 *                        settings, injected here as `_settings`; the graph runs
 *                        only while the action is enabled.
 *   - 'behavior'       — a Behavior's stored graph: NOT run here. Its behavior
 *                        manager runs it (behaviors/storedGraph.ts) and the
 *                        mesh validates it with validateBehaviorGraph.
 *
 * Per-graph node state is persisted on the logic row in a `node_state` JSON
 * column (mirroring the `_nodeState` convention used by behavior-owned
 * managers).
 */
import { SignalGraph } from '../signal/engine.js';
import { NODE_REGISTRY } from '../signal/registry.js';
import { Clock } from '../signal/nodes/clock.js';
import { getDb } from '../db/index.js';
import { isProjectActive } from '../projects/activation.js';
import { toGraphDescriptor } from '@vspark/shared/signal';
import { actionRunnable } from '@vspark/shared/actions';
import type {
  GraphDescriptor,
  GraphDescriptorDoc,
  GraphStateSnapshot,
} from '@vspark/shared/signal';
import type { LogicOwnerKind } from '@vspark/shared/types';

/** Node kinds that depend on the behavior-context system. Always rejected
 *  in logic because there's no behavior to read an id from. */
const ALWAYS_FORBIDDEN_CONTEXT_KINDS = new Set(['behavior_id']);

/** The shared settings node (formerly `behavior_config`): it reads the owner's
 *  settings, so it is only allowed where the owner has some — an Action. */
const SETTINGS_KIND = 'settings';

/** Owner kinds whose graphs have settings for the settings node to read. */
const OWNERS_WITH_SETTINGS = new Set(['action']);

export interface LogicRow {
  id: string;
  owner_kind: string;
  owner_id: string;
  name: string;
  enabled: 0 | 1;
  descriptor: string;
  node_state: string;
  created_at: string;
  updated_at: string;
}

interface RunningGraph {
  graph: SignalGraph;
  descriptor: GraphDescriptor;
  nodeStates: Map<string, unknown>;
  cleanups: Array<() => void>;
  ownerKind: string;
  ownerId: string;
  /** The owner's live settings (action-owned graphs), read by `settings`
   *  nodes through the live config getter — replaced in place on every
   *  settings change, so the running graph sees new values without a
   *  restart. */
  owner: { settings: Record<string, unknown> };
  /** The project it runs under (null when it could not be resolved). */
  projectId: string | null;
}

interface ActionOwnerRow {
  kind: string;
  enabled: number;
  settings: string;
  project_id: string;
}

const actionRow = (id: string): ActionOwnerRow | undefined =>
  getDb()
    .prepare('SELECT kind, enabled, settings, project_id FROM actions WHERE id = ?')
    .get(id) as unknown as ActionOwnerRow | undefined;

function parseSettings(raw: string | undefined): Record<string, unknown> {
  try {
    const v = JSON.parse(raw || '{}') as unknown;
    return v && typeof v === 'object' && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export class LogicManager {
  private readonly running = new Map<string, RunningGraph>();
  private readonly runningChangedHooks: Array<() => void> = [];

  /**
   * Register a callback fired whenever the set of running graphs changes
   * (start/stop). The HotkeyManager uses this to (re)evaluate whether any
   * `system_hotkey` node exists and start/stop its global keyboard hook
   * without LogicManager importing it (avoids a cycle).
   */
  onGraphsChanged(fn: () => void): void {
    this.runningChangedHooks.push(fn);
  }

  private notifyGraphsChanged(): void {
    for (const fn of this.runningChangedHooks) {
      try {
        fn();
      } catch {
        /* a hook must never break graph lifecycle */
      }
    }
  }

  // ── row access ────────────────────────────────────────────────────────────

  /** One row by id. The document itself lives in the mesh `logic` collection —
   *  this is the running graph's own read of what it should be executing. */
  get(id: string): LogicRow | undefined {
    return getDb()
      .prepare('SELECT * FROM logic WHERE id = ?')
      .get(id) as unknown as LogicRow | undefined;
  }

  // ── lifecycle ─────────────────────────────────────────────────────────────

  /** Start any logic (project / scene_node / compose_layer / action) that
   *  are persisted as enabled. Called at server boot. Behavior-owned graphs
   *  are NOT in this set — those are started by their behavior managers. */
  startAllEnabled(): void {
    const rows = getDb()
      .prepare(
        "SELECT id FROM logic WHERE owner_kind IN ('project', 'scene_node', 'compose_layer', 'action') AND enabled = 1"
      )
      .all() as Array<{ id: string }>;
    for (const { id } of rows) this.start(id);
  }

  /** Reconcile a single graph: start if enabled, stop if not. */
  reconcile(id: string): void {
    const row = this.get(id);
    if (!row) {
      this.stop(id);
      return;
    }
    if (row.enabled === 1) {
      this.stop(id);
      this.start(id);
    } else {
      this.stop(id);
    }
  }

  /** Reconcile every graph of a project (it was switched on or off). */
  reconcileProject(projectId: string): void {
    const ids = getDb()
      .prepare(
        `SELECT id FROM logic WHERE
           (owner_kind = 'project' AND owner_id = ?)
        OR (owner_kind = 'scene_node' AND owner_id IN (SELECT id FROM scene_nodes WHERE project_id = ?))
        OR (owner_kind = 'compose_layer' AND owner_id IN (SELECT id FROM compose_layers WHERE project_id = ?))
        OR (owner_kind = 'action' AND owner_id IN (SELECT id FROM actions WHERE project_id = ?))`
      )
      .all(projectId, projectId, projectId, projectId) as Array<{ id: string }>;
    for (const { id } of ids) this.reconcile(id);
    // Graphs of a project that is gone: stop whatever still runs for it.
    for (const [id, r] of this.running)
      if (r.projectId === projectId && !ids.some((x) => x.id === id))
        this.stop(id);
  }

  /** Reconcile every graph an owner has (an action toggled on or off). */
  reconcileOwnedBy(ownerKind: string, ownerId: string): void {
    const rows = getDb()
      .prepare('SELECT id FROM logic WHERE owner_kind = ? AND owner_id = ?')
      .all(ownerKind, ownerId) as Array<{ id: string }>;
    for (const { id } of rows) this.reconcile(id);
  }

  /** An action's settings changed: hand the new values to its running
   *  graph(s). No restart — `settings` nodes resolve their config live. */
  setActionSettings(actionId: string, settings: Record<string, unknown>): void {
    for (const r of this.running.values())
      if (r.ownerKind === 'action' && r.ownerId === actionId)
        r.owner.settings = settings;
  }

  /** Resolve a value input of a node in a running graph (see
   *  SignalGraph.pullInput). Undefined when the graph is not running. */
  pullInput(graphId: string, nodeId: string, portName: string): unknown {
    return this.running.get(graphId)?.graph.pullInput(nodeId, portName);
  }

  private start(id: string): void {
    if (this.running.has(id)) return;
    const row = this.get(id);
    if (!row || row.enabled !== 1) return;
    // A behavior's graph is stored as Logic but run by its behavior manager,
    // which feeds it live data (behaviors/storedGraph.ts).
    if (row.owner_kind === 'behavior') return;
    // Nothing of an inactive project runs (projects/activation.ts).
    const projectId = this._resolveProjectId(row);
    if (projectId && !isProjectActive(projectId)) return;
    // An action's graph runs only while its action exists and is enabled.
    const owner = { settings: {} as Record<string, unknown> };
    if (row.owner_kind === 'action') {
      const a = actionRow(row.owner_id);
      if (!a || a.enabled !== 1) return;
      owner.settings = parseSettings(a.settings);
      // A kind, trigger or step whose plugin is missing: the action is listed
      // as missing in the editor and does not run.
      if (!actionRunnable(a.kind, owner.settings)) return;
    }
    try {
      // The row stores the DOCUMENT form (nodes/edges keyed by id, so each is
      // its own mesh path); the engine wants lists. `toGraphDescriptor` also
      // accepts the old list form, so a graph stored before the keying still
      // runs — and is rewritten on its next save.
      const descriptor = toGraphDescriptor(
        JSON.parse(row.descriptor) as GraphDescriptorDoc
      );
      validateDescriptor(descriptor, row.owner_kind);

      const nodeStates = parseNodeStateMap(row.node_state);

      const graph = SignalGraph.fromDescriptor(
        descriptor,
        NODE_REGISTRY,
        (nodeId) => this._getNodeConfig(descriptor, nodeId, row, owner),
        (nodeId) => nodeStates.get(nodeId) ?? {},
        (nodeId, state) => {
          nodeStates.set(nodeId, state);
          this._persistNodeState(id, nodeId, state);
        },
        row.owner_kind as LogicOwnerKind
      );

      // Clock nodes self-tick.
      const cleanups: Array<() => void> = [];
      for (const nodeDef of descriptor.nodes) {
        if (nodeDef.kind === 'clock') {
          const defaultHz =
            (nodeDef.defaultConfig?.hz as number | undefined) ?? 30;
          cleanups.push(
            Clock.attach(
              nodeDef.id,
              defaultHz,
              (gId) => {
                const state = nodeStates.get(gId) as
                  | { hz?: number }
                  | undefined;
                return state?.hz ?? defaultHz;
              },
              (gId, port, value) => graph.fire(gId, port, value)
            )
          );
        }
      }

      this.running.set(id, {
        graph,
        descriptor,
        nodeStates,
        cleanups,
        ownerKind: row.owner_kind,
        ownerId: row.owner_id,
        owner,
        projectId,
      });
      console.log(
        `[Logic] Started ${row.name} (${id}) — ${descriptor.nodes.length} nodes, ${descriptor.edges.length} edges`
      );
      this.notifyGraphsChanged();
    } catch (e) {
      console.error(`[Logic] Failed to start ${row.name} (${id}):`, e);
    }
  }

  private stop(id: string): void {
    const r = this.running.get(id);
    if (!r) return;
    for (const fn of r.cleanups) fn();
    // Tear down nodes so they release external resources (e.g. set_data clears
    // its data-channel entries — otherwise retired scoped data lingers and
    // shadows global on feed layers).
    r.graph.dispose();
    this.running.delete(id);
    console.log(`[Logic] Stopped ${id}`);
    this.notifyGraphsChanged();
  }

  /**
   * Deliver an external event into a node's input port on the running graph.
   * Used by OverliveManager to inject Twitch/SE events into overlive_* nodes,
   * which have no upstream edges (they're sources, but driven from outside
   * the graph rather than from a clock/timer). No-op if the graph isn't
   * running.
   */
  fire(
    graphId: string,
    nodeId: string,
    portName: string,
    value: unknown
  ): void {
    const r = this.running.get(graphId);
    if (!r) return;
    r.graph.deliverExternal(nodeId, portName, value);
  }

  /** All currently running graph descriptors, for WS-driven editors. */
  getRunningDescriptors(): Array<{ id: string; descriptor: GraphDescriptor }> {
    return Array.from(this.running.entries()).map(([id, r]) => ({
      id,
      descriptor: r.descriptor,
    }));
  }

  getStates(graphId: string): GraphStateSnapshot | null {
    const r = this.running.get(graphId);
    if (r) return r.graph.getStates();
    // Graph exists in DB but isn't running (e.g. disabled, or just-created
    // and reconcile hasn't been called yet, or start() threw). Return an empty
    // snapshot rather than null so the canvas polling doesn't 404 every 500ms.
    const row = this.get(graphId);
    if (!row) return null;
    return { nodes: {}, edges: {} };
  }

  /**
   * Walk every running graph and yield its nodes. The OverliveManager uses
   * this to find which overlive_* nodes exist in which project's graphs.
   */
  *iterateNodes(): Iterable<{
    graphId: string;
    node: GraphDescriptor['nodes'][number];
    projectId: string;
  }> {
    for (const [graphId, r] of this.running) {
      const row = this.get(graphId);
      if (!row) continue;
      const projectId = this._resolveProjectId(row);
      if (!projectId) continue;
      for (const node of r.descriptor.nodes) {
        yield { graphId, node, projectId };
      }
    }
  }

  /** Find the project id this graph runs under, regardless of owner kind.
   *  Used by overlive routing so scoped graphs receive events for the
   *  right project. */
  private _resolveProjectId(row: LogicRow): string | null {
    if (row.owner_kind === 'project') return row.owner_id;
    if (row.owner_kind === 'scene_node') {
      const r = getDb()
        .prepare('SELECT project_id FROM scene_nodes WHERE id = ?')
        .get(row.owner_id) as { project_id?: string } | undefined;
      return r?.project_id ?? null;
    }
    if (row.owner_kind === 'compose_layer') {
      const r = getDb()
        .prepare('SELECT project_id FROM compose_layers WHERE id = ?')
        .get(row.owner_id) as { project_id?: string } | undefined;
      return r?.project_id ?? null;
    }
    if (row.owner_kind === 'action')
      return actionRow(row.owner_id)?.project_id ?? null;
    return null;
  }

  close(): void {
    for (const id of [...this.running.keys()]) this.stop(id);
  }

  // ── internals ─────────────────────────────────────────────────────────────

  private _getNodeConfig(
    descriptor: GraphDescriptor,
    nodeId: string,
    row: LogicRow,
    owner: { settings: Record<string, unknown> }
  ): unknown {
    const nodeDef = descriptor.nodes.find((n) => n.id === nodeId);
    const defaults = (nodeDef?.defaultConfig ?? {}) as Record<string, unknown>;
    // Every logic node gets its graph's resolved projectId injected as
    // `_projectId`. Project-scoped effect nodes (e.g. the obs-websocket action
    // nodes) read it to target the right project's resource; other nodes ignore
    // the extra key. Underscore-prefixed so it never collides with user config.
    const _projectId = this._resolveProjectId(row) ?? undefined;
    // …and its own id as `_logicId`, which `logic_id` outputs so a graph can
    // scope variables to itself.
    const _logicId = row.id;
    // For scene-node- and compose-layer-scoped graphs, auto-inject the owner
    // entity's id as the `nodeId` config of any `scene_entity` instance. The
    // node just reads config.nodeId — its OUTPUT TYPE follows the scope
    // (SceneNode vs ComposeLayer) via `inferSceneEntity`. No further plumbing.
    if (
      (row.owner_kind === 'scene_node' || row.owner_kind === 'compose_layer') &&
      nodeDef?.kind === 'scene_entity' &&
      defaults.nodeId == null
    ) {
      return { ...defaults, nodeId: row.owner_id, _projectId, _logicId };
    }
    // An action's settings nodes read the action's live settings (read through
    // `owner`, which setActionSettings replaces in place).
    if (row.owner_kind === 'action' && nodeDef?.kind === SETTINGS_KIND)
      return { ...defaults, _projectId, _logicId, _settings: owner.settings };
    return { ...defaults, _projectId, _logicId };
  }

  private _persistNodeState(
    graphId: string,
    nodeId: string,
    state: unknown
  ): void {
    try {
      const row = this.get(graphId);
      if (!row) return;
      const map = parseNodeStateMap(row.node_state);
      map.set(nodeId, state);
      const next = Object.fromEntries(map.entries());
      getDb()
        .prepare(
          "UPDATE logic SET node_state = ?, updated_at = datetime('now') WHERE id = ?"
        )
        .run(JSON.stringify(next), graphId);
    } catch {
      /* non-fatal */
    }
  }
}

function parseNodeStateMap(raw: string): Map<string, unknown> {
  try {
    const obj = JSON.parse(raw || '{}') as Record<string, unknown>;
    return new Map(Object.entries(obj));
  } catch {
    return new Map();
  }
}

/**
 * Reject descriptors that reference context nodes the owner kind can't
 * satisfy. behavior_id always needs a behavior context and so is forbidden in
 * every logic; the settings node needs an owner with settings (an Action);
 * scene_entity is allowed in
 * scene-node- and compose-layer-scoped graphs (where the manager auto-feeds its
 * nodeId config and its output type follows the scope), but not in
 * project-scoped graphs, which have no owner entity.
 */
/** Reject a descriptor a logic graph cannot run.
 *
 *  Exported because the mesh `validate` hook applies it to every incoming
 *  write, so a tab-authored graph is checked on the same terms as one PUT over
 *  REST — the check has to live somewhere both paths reach. */
export function validateDescriptor(
  d: GraphDescriptor,
  ownerKind: string
): void {
  const sceneEntityAllowed =
    ownerKind === 'scene_node' || ownerKind === 'compose_layer';
  for (const n of d.nodes) {
    if (ALWAYS_FORBIDDEN_CONTEXT_KINDS.has(n.kind)) {
      throw new Error(
        `Logic cannot use behavior-context node "${n.kind}". ` +
          `These nodes are only valid inside behavior graphs.`
      );
    }
    if (n.kind === SETTINGS_KIND && !OWNERS_WITH_SETTINGS.has(ownerKind)) {
      throw new Error(
        `The settings node reads its owner's settings, so it is only valid ` +
          `in Behavior and Action graphs, not '${ownerKind}' logic.`
      );
    }
    if (n.kind === 'scene_entity' && !sceneEntityAllowed) {
      throw new Error(
        `scene_entity can only be used in scene-node- or compose-layer-scoped ` +
          `graphs, not '${ownerKind}'.`
      );
    }
  }
}

// Singleton — mounted by routes/shared.ts.
export const logicManager = new LogicManager();

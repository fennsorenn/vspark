/**
 * Actions on the mesh: reads (hooks) and writes for `action` documents and the
 * Logic graph each one owns (owner_kind 'action'). See
 * dev-notes/modules/actions.md.
 *
 * Writes are authored by the tab (so they land on its undo stack) and decided
 * by the server, whose onCommitted tap keeps the graph in step
 * (backend actions/lifecycle.ts). Where the editor knows more than the server —
 * the user confirmed discarding graph edits — it writes the rebuilt graph
 * itself, in the same batch as the settings change, so one undo restores both
 * the settings AND the edited graph.
 */
import { useMemo } from 'react';
import { useMeshSelector } from '@fennsorenn/mesh-react';
import { useCollection } from './useCollection';
import {
  actionGraphId,
  actionGraphStatus,
  actionKind,
  buildActionGraph,
  changesShape,
  normalizeSettings,
  templateFingerprint,
  type ActionGraphStatus,
  type ActionSettings,
} from '@vspark/shared/actions';
import { toDescriptorDoc, type GraphDescriptor } from '@vspark/shared/signal';
import {
  collectionOf,
  createDoc,
  createUnder,
  patchDoc,
  previewField,
  removeDoc,
} from './docs';
import { meshBatch } from './peer';
import { actionLabel, watch } from './writeFeedback';
import { logicRecordOf } from './logicReads';
import type { LogicRecord, RawLogic } from '../api/client';

import { randomUUID, withParent } from '@fennsorenn/mesh';
import { isUnder, parentOf } from './tree';
export interface ActionRecord {
  id: string;
  kind: string;
  name: string;
  enabled: boolean;
  settings: ActionSettings;
  templateFingerprint: string | null;
  createdAt?: string;
}

const RTYPE = 'action';

// ── reads ────────────────────────────────────────────────────────────────────

/** The open project's actions, in creation order. */
export function useProjectActions(
  projectId: string | undefined
): ActionRecord[] {
  const col = useCollection<ActionRecord>(RTYPE);
  const all = useMeshSelector(col, '**', (c) => c.all());
  return useMemo(
    () =>
      all
        .filter((a) => parentOf(a)?.id === projectId)
        .sort(
          (a, b) =>
            (a.createdAt ?? '').localeCompare(b.createdAt ?? '') ||
            a.id.localeCompare(b.id)
        ),
    [all, projectId]
  );
}

/** Every action graph this tab holds, keyed by the owning action's id. */
export function useActionGraphs(): Record<string, LogicRecord> {
  const col = useCollection<RawLogic>('logic');
  return useMeshSelector(col, '**', (c) => {
    const out: Record<string, LogicRecord> = {};
    for (const g of c.all()) {
      const owner = parentOf(g);
      if (owner?.rtype === 'action') out[owner.id] = logicRecordOf(g)!;
    }
    return out;
  });
}

/** Badge state for one action given its graph (or none). */
export function statusOf(
  action: ActionRecord,
  graph: LogicRecord | undefined
): ActionGraphStatus {
  return actionGraphStatus(action, graph?.descriptor ?? null);
}

// ── writes ───────────────────────────────────────────────────────────────────

/** The graph document an action owns, if the replica has it. */
function graphDocOf(actionId: string): RawLogic | undefined {
  const col = collectionOf<RawLogic>('logic');
  const owned = (g: RawLogic | undefined) =>
    !!g && isUnder(g, 'action', actionId);
  const direct = col.get(actionGraphId(actionId));
  if (owned(direct)) return direct;
  return col.all().find(owned);
}

/** Write the template output as the action's graph (replace or create). */
function writeGraph(a: ActionRecord, settings: ActionSettings): void {
  const existing = graphDocOf(a.id);
  const id = existing?.id ?? actionGraphId(a.id);
  const descriptor = toDescriptorDoc(
    buildActionGraph(a.kind, settings, id, a.name)
  );
  const col = collectionOf<RawLogic>('logic');
  const h = existing
    ? col.set(id, 'descriptor', descriptor)
    : createUnder(
        col,
        { id, name: a.name, enabled: true, descriptor } as RawLogic,
        { rtype: 'action', id: a.id }
      );
  watch(h.ack, actionLabel('logic'));
}

/** Create an action of `kind` with default settings and its graph, as one undo
 *  step. The action goes first so the graph's owner exists when it lands. */
export async function commitActionCreate(
  projectId: string,
  kind: string,
  name: string,
  initial?: ActionSettings
): Promise<ActionRecord | undefined> {
  const def = actionKind(kind);
  if (!def) return undefined;
  const id = randomUUID();
  const settings = def.normalize(initial ?? def.defaults());
  const parent = { rtype: 'project', id: projectId };
  const action: ActionRecord = {
    id,
    kind,
    name,
    enabled: true,
    settings,
    templateFingerprint: templateFingerprint(kind, settings),
    createdAt: new Date().toISOString(),
  };
  const descriptor = toDescriptorDoc(
    buildActionGraph(kind, settings, actionGraphId(id), name)
  );
  let created: Promise<unknown> = Promise.resolve();
  meshBatch(() => {
    created = createDoc(RTYPE, action, parent);
    void createDoc(
      'logic',
      { id: actionGraphId(id), name, enabled: true, descriptor },
      { rtype: 'action', id }
    ).catch(() => {});
  });
  try {
    await created;
    return withParent(action, parent);
  } catch {
    return undefined;
  }
}

/** Name / enabled — one undo step. */
export const commitActionPatch = (
  id: string,
  patch: Partial<Pick<ActionRecord, 'name' | 'enabled'>>
): void => void patchDoc(RTYPE, id, patch);

/** Delete an action AND its graph (a child document) as one undo step. */
export const commitActionDelete = (id: string): Promise<boolean> =>
  removeDoc(RTYPE, id);

function readSetting(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const seg of path.split('.')) {
    if (!cur || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

function setPath(
  obj: Record<string, unknown>,
  path: string,
  value: unknown
): Record<string, unknown> {
  const [head, ...rest] = path.split('.');
  const cur = obj[head];
  return {
    ...obj,
    [head]: rest.length
      ? setPath(
          cur && typeof cur === 'object' && !Array.isArray(cur)
            ? (cur as Record<string, unknown>)
            : {},
          rest.join('.'),
          value
        )
      : value,
  };
}

/** The settings an edit would leave behind (normalized). */
export function nextSettings(
  a: ActionRecord,
  path: string,
  value: unknown
): ActionSettings {
  return normalizeSettings(a.kind, setPath(a.settings ?? {}, path, value));
}

/** Would this settings edit rebuild the graph? (A shape change.) */
export function editRebuildsGraph(
  a: ActionRecord,
  path: string,
  value: unknown
): boolean {
  return changesShape(a.kind, a.settings, nextSettings(a, path, value));
}

/**
 * Edit one setting (dotted path under `settings`). A value edit is one field
 * write — the running graph reads it live. A shape edit also writes the
 * rebuilt graph and its fingerprint, in one batch, so one undo restores the
 * previous settings and the previous (possibly hand-edited) graph. The caller
 * confirms first when the graph was modified (see {@link editRebuildsGraph}).
 */
/** An in-flight setting value (a colour being dragged): a preview of the
 *  field, cleared by the commit. */
export function previewActionSetting(
  a: ActionRecord,
  path: string,
  value: unknown
): void {
  previewField(RTYPE, a.id, `settings.${path}`, value);
}

export function commitActionSetting(
  a: ActionRecord,
  path: string,
  value: unknown
): void {
  const col = collectionOf<ActionRecord>(RTYPE);
  if (!col.get(a.id)) return;
  const next = nextSettings(a, path, value);
  if (!changesShape(a.kind, a.settings, next)) {
    // Values the graph reads that are computed from what the form edits
    // (`settings.derived`, e.g. a command's regex) go along in the same undo
    // step; the server would correct them too, but the running graph and this
    // tab should not wait for that round trip.
    // The trigger → steps kind keeps the trigger's own derived values under
    // `trigger.derived` (a command's regex), next to the action's `derived`.
    const derivedPaths = ['derived', 'trigger.derived'].filter((p) => {
      const n = readSetting(next, p);
      return (
        n !== undefined &&
        !path.startsWith(p) &&
        JSON.stringify(n) !== JSON.stringify(readSetting(a.settings, p))
      );
    });
    meshBatch(() => {
      watch(col.set(a.id, `settings.${path}`, value).ack, actionLabel(RTYPE));
      for (const p of derivedPaths)
        watch(
          col.set(a.id, `settings.${p}`, readSetting(next, p)).ack,
          actionLabel(RTYPE)
        );
    });
    return;
  }
  meshBatch(() => {
    // Settings + fingerprint first, then the graph: on undo (reverse order)
    // the graph comes back before the settings, so the server sees the old
    // graph already in place and leaves it alone.
    // `settings` is replaced, not merged: a removed step (a key gone from
    // the keyed map) must not survive the write.
    watch(col.set(a.id, 'settings', next).ack, actionLabel(RTYPE));
    watch(
      col.set(a.id, 'templateFingerprint', templateFingerprint(a.kind, next))
        .ack,
      actionLabel(RTYPE)
    );
    writeGraph(a, next);
  });
}

/** Regenerate the graph from the template (Reset), discarding graph edits —
 *  one undo step that restores them. Creates the graph when it is missing. */
export function commitActionReset(a: ActionRecord): void {
  const col = collectionOf<ActionRecord>(RTYPE);
  if (!col.get(a.id)) return;
  const fp = templateFingerprint(a.kind, a.settings);
  meshBatch(() => {
    writeGraph(a, a.settings);
    if (a.templateFingerprint !== fp)
      watch(col.set(a.id, 'templateFingerprint', fp).ack, actionLabel(RTYPE));
  });
}

/** The graph as it would be generated now (for tests and previews). */
export function templateGraphOf(a: ActionRecord): GraphDescriptor {
  return buildActionGraph(a.kind, a.settings, actionGraphId(a.id), a.name);
}

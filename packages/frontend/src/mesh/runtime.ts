import { useMemo } from 'react';
/**
 * Runtime state, read from the replica: graph-driven param overrides, the
 * published data fields that feed templates, and the server's live status
 * (backend mesh/runtime.ts and mesh/status.ts). Only the server writes these.
 */
import {
  useMeshAll,
  useMeshDoc,
  useMeshSelector,
} from '@fennsorenn/mesh-react';
import { useCollection } from './useCollection';
import type { AppliedChange } from '@fennsorenn/mesh';
import { collectionOf } from './docs';
import { getMeshHandles } from './peer';
import type { RuntimeOverrideMap } from '../store/editorTypes';

/** A runtime override document (`runtime_override`): one per overridden
 *  param path of a scene node or compose layer. */
export interface OverrideDoc {
  id: string;
  targetKind: 'scene_node' | 'compose_layer';
  targetId: string;
  paramPath: string;
  value: number | string | boolean;
}

export interface DataFieldDoc {
  id: string;
  scope: string;
  field: string;
  value: unknown;
  /** The writing server's home. On a global (unscoped) field it is that
   *  field's parent; on a scoped field it marks a writer-tree patch: a
   *  server's field about another home's entity, kept in its own tree and
   *  laid over the author's field of the same name. */
  home?: string;
  /** A patch written as a declared field's placeholder before its first
   *  publish: it ranks below the author's field of the same name. */
  seeded?: true;
}

/** A writer-tree patch: a scoped field a server wrote into its own home about
 *  another home's entity (global fields carry `home` too, but are not
 *  patches). */
const isPatch = (d: DataFieldDoc): boolean =>
  d.home !== undefined && d.scope !== '';

/** The fields published to `scope`, by field name; undefined when none. A
 *  writer-tree patch wins over the author's document for the same field,
 *  except a seeded (placeholder) patch, which the author's document beats. */
export function fieldsOfScope(
  docs: readonly DataFieldDoc[],
  scope: string
): Record<string, unknown> | undefined {
  const mine = docs.filter((d) => d.scope === scope);
  if (!mine.length) return undefined;
  // Seeded patches, then non-patches, then patches: the later entry wins in
  // fromEntries.
  const seeded = (d: DataFieldDoc): boolean => isPatch(d) && !!d.seeded;
  const ordered = [
    ...mine.filter(seeded),
    ...mine.filter((d) => !isPatch(d)),
    ...mine.filter((d) => isPatch(d) && !d.seeded),
  ];
  return Object.fromEntries(ordered.map((d) => [d.field, d.value]));
}

export interface StatusDoc {
  id: string;
  kind: string;
  key: string;
  [field: string]: unknown;
}

/** The runtime overrides on one scene node or compose layer, by param path
 *  (one document per path, parented to the target); undefined when none. */
export function useRuntimeOverrides(
  kind: OverrideDoc['targetKind'],
  targetId: string
): RuntimeOverrideMap | undefined {
  return useMeshSelector(
    useCollection<OverrideDoc>('runtime_override'),
    { subtree: targetId },
    (c) => {
      const mine = c
        .children(targetId)
        .filter((d) => d.targetKind === kind && d.targetId === targetId);
      return mine.length
        ? Object.fromEntries(mine.map((d) => [d.paramPath, d.value]))
        : undefined;
    }
  );
}

/** The overrides, or undefined before the tab's mesh peer is up. */
const overridesNow = () =>
  getMeshHandles() ? collectionOf<OverrideDoc>('runtime_override') : undefined;

/** {@link useRuntimeOverrides} right now, outside React; undefined when none
 *  (or before the tab's mesh peer is up). */
export function runtimeOverridesNow(
  kind: OverrideDoc['targetKind'],
  targetId: string
): RuntimeOverrideMap | undefined {
  const mine = overridesNow()
    ?.children(targetId)
    .filter((d) => d.targetKind === kind && d.targetId === targetId);
  return mine?.length
    ? Object.fromEntries(mine.map((d) => [d.paramPath, d.value]))
    : undefined;
}

/** Only scene-node `visible` overrides matter to
 *  {@link useSceneNodeVisibleOverrides}. Decided from the document id
 *  (`${targetKind}:${targetId}:${paramPath}`) so removals — which carry no
 *  doc — are classified too; every other override (a graph driving a
 *  transform at frame rate) is skipped instead of re-rendering the scene tree. */
const visibleOptsOf = (kind: OverrideDoc['targetKind']) => ({
  skip: (c: AppliedChange<OverrideDoc>) =>
    !(c.id.startsWith(`${kind}:`) && c.id.endsWith(':visible')),
  deps: [kind],
});
const VISIBLE_OPTS = {
  scene_node: visibleOptsOf('scene_node'),
  compose_layer: visibleOptsOf('compose_layer'),
};

/** Graph-driven `visible` overrides of one kind, by entity id. Read as one
 *  map rather than per entity because the scene tree is rendered by a
 *  recursive function (not a component per node) that needs every node's
 *  answer, and a cut-out list needs every sibling's. */
export function useVisibleOverrides(
  kind: OverrideDoc['targetKind']
): Record<string, boolean> {
  return useMeshSelector(
    useCollection<OverrideDoc>('runtime_override'),
    '**',
    (c) => {
      const out: Record<string, boolean> = {};
      for (const d of c.all()) {
        if (
          d.targetKind === kind &&
          d.paramPath === 'visible' &&
          typeof d.value === 'boolean'
        )
          out[d.targetId] = d.value;
      }
      return out;
    },
    VISIBLE_OPTS[kind]
  );
}

/** Graph-driven `visible` overrides on scene nodes, by node id. */
export const useSceneNodeVisibleOverrides = (): Record<string, boolean> =>
  useVisibleOverrides('scene_node');

/** One entity's graph-driven `visible` override right now, outside React
 *  (hit-testing reads layers the same way); undefined when none. */
export function visibleOverrideNow(
  kind: OverrideDoc['targetKind'],
  id: string
): boolean | undefined {
  const v = overridesNow()?.get(`${kind}:${id}:visible`)?.value;
  return typeof v === 'boolean' ? v : undefined;
}

/** Graph-driven numeric overrides of the given param paths on one kind, by
 *  entity id then path (entities without one are left out). */
export function useNumericOverrides(
  kind: OverrideDoc['targetKind'],
  paths: readonly string[]
): Record<string, Record<string, number>> {
  const suffixes = paths.map((p) => `:${p}`);
  return useMeshSelector(
    useCollection<OverrideDoc>('runtime_override'),
    '**',
    (c) => {
      const out: Record<string, Record<string, number>> = {};
      for (const d of c.all()) {
        if (
          d.targetKind !== kind ||
          !paths.includes(d.paramPath) ||
          typeof d.value !== 'number'
        )
          continue;
        (out[d.targetId] ??= {})[d.paramPath] = d.value;
      }
      return out;
    },
    {
      // Decided from the document id, so removals (no doc) are classified too.
      skip: (ch: AppliedChange<OverrideDoc>) =>
        !(
          ch.id.startsWith(`${kind}:`) &&
          suffixes.some((sfx) => ch.id.endsWith(sfx))
        ),
      deps: [kind, paths.join(',')],
    }
  );
}

/** One entity's graph-driven numeric overrides of the given param paths
 *  right now, outside React; undefined when none. */
export function numericOverridesNow(
  kind: OverrideDoc['targetKind'],
  id: string,
  paths: readonly string[]
): Record<string, number> | undefined {
  const col = overridesNow();
  if (!col) return undefined;
  let out: Record<string, number> | undefined;
  for (const p of paths) {
    const v = col.get(`${kind}:${id}:${p}`)?.value;
    if (typeof v === 'number') (out ??= {})[p] = v;
  }
  return out;
}

/** The data fields published to one scope (an entity id, or '' for global). */
export function useDataFields(
  scope: string
): Record<string, unknown> | undefined {
  // Every field, then this scope's: the selector's cached value is keyed by
  // collection and selector only, so filtering inside it would keep the
  // first scope when `scope` changes (a colour source whose layer loads
  // after it mounts).
  const all = useMeshAll(useCollection<DataFieldDoc>('data_field'));
  return useMemo(() => fieldsOfScope(all, scope), [all, scope]);
}

/** The data-field scope of a whole project: fields published there (e.g. by
 *  a plugin) are seen by that project's feeds only, never another project's. */
export const projectDataScope = (projectId: string): string =>
  `project:${projectId}`;

/** What a feed consumer sees: GLOBAL, then its PROJECT's fields, then its OWN
 *  (later wins). */
export function useFeedFields(
  projectId: string | undefined,
  ownId: string
): Record<string, unknown> {
  const globalFields = useDataFields('');
  const projectFields = useDataFields(
    projectId ? projectDataScope(projectId) : '\u0000none'
  );
  const ownFields = useDataFields(ownId);
  return useMemo(
    () => ({
      ...(globalFields ?? {}),
      ...(projectFields ?? {}),
      ...(ownFields ?? {}),
    }),
    [globalFields, projectFields, ownFields]
  );
}

/** One server status document (`${kind}:${key}`). */
export function useServerStatus(
  kind: string,
  key: string
): StatusDoc | undefined {
  return useMeshDoc(
    useCollection<StatusDoc>('server_status'),
    `${kind}:${key}`
  );
}

/** Every status of one kind, by key. */
export function useServerStatuses(kind: string): Record<string, StatusDoc> {
  return useMeshSelector(
    useCollection<StatusDoc>('server_status'),
    '**',
    (c) =>
      Object.fromEntries(
        c
          .all()
          .filter((d) => d.kind === kind)
          .map((d) => [d.key, d])
      ),
    { deps: [kind] }
  );
}

/** A REST record with its live status laid over it: `status`, `reason`,
 *  `message` of a status document become `status`, `statusReason`,
 *  `statusMessage`. */
export function withLiveStatus<
  T extends {
    status?: unknown;
    statusReason?: unknown;
    statusMessage?: unknown;
  },
>(record: T, doc: StatusDoc | undefined): T {
  if (!doc) return record;
  return {
    ...record,
    ...(doc.status !== undefined ? { status: doc.status } : {}),
    ...(doc.reason !== undefined ? { statusReason: doc.reason } : {}),
    ...(doc.message !== undefined ? { statusMessage: doc.message } : {}),
  };
}

/** What the server can do (`server_status` doc `capabilities:main`, published
 *  at boot). Undefined until it arrives. */
export interface ServerCapabilities {
  /** The lipsync behavior can capture a PipeWire source server-side. */
  pipewireLipsync?: boolean;
}

export function useServerCapabilities(): ServerCapabilities | undefined {
  return useMeshDoc(
    useCollection<{ id: string } & ServerCapabilities>('server_status'),
    'capabilities:main'
  );
}

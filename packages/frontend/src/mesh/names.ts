/**
 * Names already in use in a project, for the inputs that name a variable, a
 * variable scope, a cooldown group or a named trigger: they suggest these
 * while still taking any new name (`<datalist>`). Read live from this tab's
 * replica:
 *  - variables that exist (the `variable` / `runtime_variable` documents),
 *  - names configured on the nodes that address one (variable, set / increment
 *    variable, deadline, tally; cooldown groups; send / on trigger),
 *  - the Actions settings that become those (counter name, cooldown group,
 *    trigger to send).
 * A node's scope is its `scope` setting, or the graph's own id when a
 * `logic_id` node is wired in (see @vspark/shared/variables).
 */
import { useMeshAll } from '@fennsorenn/mesh-react';
import { useCollection } from './useCollection';
import { useProjectStore } from '../store/projectStore';
import { collectionOf } from './docs';

type Doc = Record<string, unknown>;

// The names themselves are worked out in @vspark/shared/placement (the server
// needs them to place a widget); these are the live and one-off reads.
export {
  VARIABLE_NODE_KINDS,
  TRIGGER_NODE_KINDS,
  COOLDOWN_SCOPE,
  graphProject,
  variableNames,
  triggerNames,
  scopeOptions,
  uniqueName,
  triggerBases,
  type ProjectDocs,
  type ScopeOption,
} from '@vspark/shared/placement';
import {
  VARIABLE_NODE_KINDS,
  TRIGGER_NODE_KINDS,
  COOLDOWN_SCOPE,
  variableNames,
  triggerNames,
  scopeOptions,
  type ProjectDocs,
  type ScopeOption,
} from '@vspark/shared/placement';

// ── Live (hooks) and one-off (current replica) reads ────────────────────────

const lookup: ProjectDocs['lookup'] = (rtype, id) => {
  try {
    return collectionOf<Doc>(rtype).get(id);
  } catch {
    return undefined;
  }
};

function useProjectDocs(): ProjectDocs {
  const persistent = useMeshAll(useCollection<Doc>('variable'));
  const runtime = useMeshAll(useCollection<Doc>('runtime_variable'));
  const logic = useMeshAll(useCollection<Doc>('logic'));
  const actions = useMeshAll(useCollection<Doc>('action'));
  return { variables: [...persistent, ...runtime], logic, actions, lookup };
}

/** The replica's documents right now (outside React). */
export function currentProjectDocs(): ProjectDocs {
  return {
    variables: [
      ...collectionOf<Doc>('variable').all(),
      ...collectionOf<Doc>('runtime_variable').all(),
    ],
    logic: collectionOf<Doc>('logic').all(),
    actions: collectionOf<Doc>('action').all(),
    lookup,
  };
}

export function useVariableNames(scope: string): string[] {
  const projectId = useProjectStore((s) => s.projectId) ?? '';
  return variableNames(projectId, scope, useProjectDocs());
}

export function useTriggerNames(): string[] {
  const projectId = useProjectStore((s) => s.projectId) ?? '';
  return triggerNames(projectId, useProjectDocs());
}

export function useScopeOptions(sharedLabel: string): ScopeOption[] {
  const projectId = useProjectStore((s) => s.projectId) ?? '';
  return scopeOptions(projectId, useProjectDocs(), sharedLabel);
}

/** What a name input names. */
export type NameSpec =
  | { kind: 'variable'; scope: string }
  | { kind: 'trigger' }
  | { kind: 'scope'; sharedLabel: string };

/** Suggestions for one name input (none for `null`). One hook for every
 *  kind, so a component can pick the kind at render time. */
export function useNameSuggestions(
  spec: NameSpec | null
): (string | ScopeOption)[] | undefined {
  const projectId = useProjectStore((s) => s.projectId) ?? '';
  const docs = useProjectDocs();
  if (!spec) return undefined;
  if (spec.kind === 'variable')
    return variableNames(projectId, spec.scope, docs);
  if (spec.kind === 'trigger') return triggerNames(projectId, docs);
  // The shared namespace is the empty scope — an empty input; offer graphs.
  return scopeOptions(projectId, docs, spec.sharedLabel).filter(
    (o) => o.value !== ''
  );
}

/** What the input for `port` of a node of `kind` names, if anything.
 *  `scope` is where its variable lives (null when wired from something that
 *  is only known at run time). */
export function nodePortNameSpec(
  kind: string,
  port: string,
  scope: string | null,
  sharedLabel: string
): NameSpec | null {
  if (VARIABLE_NODE_KINDS.has(kind)) {
    if (port === 'name')
      return scope === null ? null : { kind: 'variable', scope };
    if (port === 'scope') return { kind: 'scope', sharedLabel };
  }
  if (kind === 'cooldown' && port === 'group')
    return { kind: 'variable', scope: COOLDOWN_SCOPE };
  if (TRIGGER_NODE_KINDS.has(kind) && port === 'name')
    return { kind: 'trigger' };
  return null;
}

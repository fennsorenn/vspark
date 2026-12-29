/** The persistent graph variable document type this server stores
 *  (`@stored`, mesh/stored.ts). The short-lived ones are the
 *  `runtime_variable` collection in mesh/variables.ts. */
import { VariableModel } from '@vspark/shared/models';
import {
  persistentVariableId,
  runtimeVariableId,
  variableRef,
} from '@vspark/shared/variables';
import {
  type Dto,
  homeHere,
  rowExists,
  stored,
  TAB_AUTHORED,
} from '../mesh/stored.js';

/** A variable document as any writer may put it: its id is the one its
 *  (project, scope, name) names, in the collection's id scheme, and it
 *  belongs to an existing project. Throws (→ rejected) otherwise. */
export function guardVariable(d: Dto, prefix: 'var' | 'rvar'): Dto {
  const ref = variableRef(d.projectId, d.scope, d.name);
  if (!ref || ref.scope !== d.scope || ref.name !== d.name)
    throw new Error('A variable needs a project and a name.');
  const want =
    prefix === 'var' ? persistentVariableId(ref) : runtimeVariableId(ref);
  if (d.id !== want) throw new Error('Variable id does not match its name.');
  if (!rowExists('projects', ref.projectId))
    throw new Error('Unknown project.');
  return d;
}

/** Graphs write them through variables/store.ts; tabs write them too (a
 *  widget's Start / Pause buttons, a goal set by hand), and the nodes holding
 *  them react. A tab's write is checked to be a well-formed variable of a
 *  project. */
@stored({ table: 'variables', clients: TAB_AUTHORED })
export class StoredVariable extends VariableModel {
  static check(data: unknown): Dto {
    return guardVariable(data as Dto, 'var');
  }

  static persists(d: Dto): boolean {
    return homeHere('variable', d.id);
  }
}

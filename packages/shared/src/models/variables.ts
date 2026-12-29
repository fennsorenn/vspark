/**
 * Graph variables (signal-graph `variable` / `set_variable` /
 * `increment_variable`), one document per (project, scope, name). A variable
 * lives in exactly one of the two collections: `variable` holds the
 * persistent ones (committed, persisted in the `variables` table), and
 * `runtime_variable` the short-lived ones (retained, gone on restart). Two
 * collections because a collection allows only one retained channel. Both
 * hang off the project: variables are project-wide.
 */
import { field, model, parent } from '@fennsorenn/mesh';
import { RUNTIME } from './parents.js';

@model('variable')
export class VariableModel {
  @field('string') id!: string;
  @parent('project') @field('uuid') projectId!: string;
}

@model('runtime_variable', { channels: [RUNTIME] })
export class RuntimeVariableModel {
  @field('string') id!: string;
  @parent('project') @field('uuid') projectId!: string;
}

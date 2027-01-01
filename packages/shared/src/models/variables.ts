/**
 * Graph variables (signal-graph `variable` / `set_variable` /
 * `increment_variable`), one document per (project, scope, name). A variable
 * lives in exactly one of the two collections: `variable` holds the
 * persistent ones (committed, persisted in the `variables` table), and
 * `runtime_variable` the short-lived ones (retained, gone on restart). Both
 * hang off the project: variables are project-wide.
 */
import { field, model } from '@fennsorenn/mesh';
import { RUNTIME } from './channels.js';

@model('variable', { parents: ['project'], ordered: false })
export class VariableModel {
  @field('string') id!: string;
  @field('uuid') projectId!: string;
}

@model('runtime_variable', {
  channels: [RUNTIME],
  parents: ['project'],
  ordered: false,
})
export class RuntimeVariableModel {
  @field('string') id!: string;
  @field('uuid') projectId!: string;
}

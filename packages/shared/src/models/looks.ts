/** Looks and themes (@vspark/shared/looks): a project's themes, each holding
 *  its looks; removing a theme removes its looks, removing the project its
 *  themes. Edited by tabs. */
import { field, model } from '@fennsorenn/mesh';

/** The themes of a project, top first. */
@model('theme', { parents: ['project'] })
export class ThemeModel {
  @field('uuid') id!: string;
}

@model('look', { parents: ['theme'] })
export class LookModel {
  @field('uuid') id!: string;
}

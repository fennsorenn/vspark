/** Looks and themes (@vspark/shared/looks): a project's themes, each holding
 *  its looks; removing a theme removes its looks, removing the project its
 *  themes. Edited by tabs. */
import { field, model, parent } from '@fennsorenn/mesh';

@model('theme')
export class ThemeModel {
  @field('uuid') id!: string;
  @parent('project') @field('uuid') projectId!: string;
}

@model('look')
export class LookModel {
  @field('uuid') id!: string;
  @parent('theme') @field('uuid') themeId!: string;
}

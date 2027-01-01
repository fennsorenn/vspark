/** Looks and themes (@vspark/shared/looks): a project's themes, each holding
 *  its looks; removing a theme removes its looks, removing the project its
 *  themes. Edited by tabs. */
import { field, model } from '@fennsorenn/mesh';

@model('theme', { parents: ['project'], ordered: false })
export class ThemeModel {
  @field('uuid') id!: string;
  @field('uuid') projectId!: string;
}

@model('look', { parents: ['theme'], ordered: false })
export class LookModel {
  @field('uuid') id!: string;
  @field('uuid') themeId!: string;
}

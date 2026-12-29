/** A project's themes and their looks (@vspark/shared/looks), stored by this
 *  server (`@stored`, mesh/stored.ts) and edited by tabs (the Looks dock). */
import { LookModel, ThemeModel } from '@vspark/shared/models';
import {
  type Dto,
  homeHere,
  rowExists,
  stored,
  TAB_AUTHORED,
} from '../mesh/stored.js';

@stored({ table: 'themes', clients: TAB_AUTHORED })
export class StoredTheme extends ThemeModel {
  static persists(d: Dto): boolean {
    return homeHere('theme', d.id);
  }
}

/** A look needs its theme. */
@stored({ table: 'looks', clients: TAB_AUTHORED })
export class StoredLook extends LookModel {
  static persists(d: Dto): boolean {
    return homeHere('look', d.id) && rowExists('themes', d.themeId);
  }
}

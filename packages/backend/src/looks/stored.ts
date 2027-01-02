/** A project's themes and their looks (@vspark/shared/looks), stored by this
 *  server (`@stored`, mesh/stored.ts) and edited by tabs (the Looks dock). */
import { LookModel, ThemeModel } from '@vspark/shared/models';
import { type Dto, parentHasRow, stored } from '../mesh/stored.js';

@stored({ table: 'themes' })
export class StoredTheme extends ThemeModel {}

/** A look needs its theme. */
@stored({ table: 'looks' })
export class StoredLook extends LookModel {
  static persists(d: Dto): boolean {
    return parentHasRow(d);
  }
}

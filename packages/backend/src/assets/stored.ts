/** A project's files as documents this server stores (`@stored`,
 *  mesh/stored.ts). */
import { AssetFileModel } from '@vspark/shared/models';
import { type Dto, rowExists, stored } from '../mesh/stored.js';

/** Written by the server only (./store.ts: the asset routes, the
 *  uploads-folder scan, preset and archive imports, peer file transfers).
 *  Tabs read them; they upload and delete through the REST routes, which
 *  also handle the files on disk. */
@stored({ table: 'asset_files', clients: { read: true } })
export class StoredAssetFile extends AssetFileModel {
  static persists(d: Dto): boolean {
    return rowExists('projects', d.projectId);
  }
}

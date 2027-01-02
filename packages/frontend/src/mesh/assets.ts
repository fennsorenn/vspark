/**
 * The open project's files, read from the replica (`asset_file`, written by
 * the server: backend/src/assets/store.ts).
 *
 * Every page — editor, viewers, output windows, the audio page — sees a file
 * added, changed or removed while it is open. Before, each page loaded the
 * list once over REST and missed later uploads (an alert sound uploaded while
 * the OBS audio source ran never played there).
 */
import { useMemo } from 'react';
import { useMeshSelector } from '@fennsorenn/mesh-react';
import { useCollection } from './useCollection';
import type { AssetFile as AssetDoc } from '@vspark/shared';
import { collectionOf } from './docs';
import { useProjectStore } from '../store/projectStore';
import type { AssetFile } from '../api/client';
import { guessAssetKind } from '../assetKind';
import { parentOf } from './tree';
import { withParent } from '@fennsorenn/mesh';

const RTYPE = 'asset_file';

// One view object per document version, so unchanged files keep their
// identity across renders (memoized consumers, effect dependencies).
const views = new WeakMap<AssetDoc, AssetFile>();

/** A file's document as the editor uses it. */
export function assetFromDoc(d: AssetDoc): AssetFile {
  let v = views.get(d);
  if (!v) {
    const file: AssetFile = {
      id: d.id,
      name: d.originalName,
      storedPath: d.storedPath,
      url: d.storedPath,
      mimeType: d.mimeType,
      kind: guessAssetKind(d.originalName),
      metadata: d.metadata ?? null,
      missing: !!d.missing,
    };
    v = withParent(file, parentOf(d) ?? null);
    views.set(d, v);
  }
  return v;
}

/** The project's files, newest first (as the REST list was). */
function ofProject(docs: AssetDoc[], projectId: string | null): AssetFile[] {
  if (!projectId) return [];
  return docs
    .filter((d) => parentOf(d)?.id === projectId)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .map(assetFromDoc);
}

/** The open project's files. */
export function useAssets(): AssetFile[] {
  const docs = useMeshSelector(useCollection<AssetDoc>(RTYPE), '**', (c) =>
    c.all()
  );
  const projectId = useProjectStore((s) => s.projectId);
  return useMemo(() => ofProject(docs, projectId), [docs, projectId]);
}

/** Imperative read (event handlers, callbacks). */
export function assetsNow(): AssetFile[] {
  return ofProject(
    collectionOf<AssetDoc>(RTYPE).all(),
    useProjectStore.getState().projectId
  );
}

/** One file of the open project, imperatively. */
export function assetNow(id: string | null | undefined): AssetFile | undefined {
  if (!id) return undefined;
  const d = collectionOf<AssetDoc>(RTYPE).get(id);
  return d ? assetFromDoc(d) : undefined;
}

/** The URL of one file of the replica, or null (no id, or not known). */
export function useAssetUrl(id: string | null | undefined): string | null {
  return useMeshSelector(useCollection<AssetDoc>(RTYPE), id ?? '', (c) =>
    id ? (c.get(id)?.storedPath ?? null) : null
  );
}

/**
 * Compose layers and compose scenes, read from the replica.
 *
 * One rtype (`compose_layer`); a compose scene is the root layer of its tree
 * (`kind: 'compose_scene'`). The tab subscribes server-wide, so these hooks
 * keep to the open project. While a gesture or a received preview's tween is
 * running, what this tab shows for a layer is laid over its document
 * (`liveLayers` in the editor store, see previewSmoother and
 * composeLayerInteractions).
 */
import { useMemo } from 'react';
import type { Collection } from '@fennsorenn/mesh';
import { useMeshDoc, useMeshSelector } from '@fennsorenn/mesh-react';
import { useCollection } from './useCollection';
import { collectionOf } from './docs';
import { useProjectStore } from '../store/projectStore';
import { useLiveViewStore } from '../store/liveViewStore';
import type { ComposeLayerRecord } from '../api/client';

const RTYPE = 'compose_layer';

/** The open project's compose documents. Those under one parent are listed in
 *  paint order, back to front. */
const inProject = (
  col: Collection<ComposeLayerRecord>,
  projectId: string | null
): ComposeLayerRecord[] => (projectId ? col.subtree(projectId) : []);

const withLive = (
  docs: ComposeLayerRecord[],
  live: Record<string, Partial<ComposeLayerRecord>>
): ComposeLayerRecord[] =>
  docs.map((d) => (live[d.id] ? { ...d, ...live[d.id] } : d));

/** Every compose document of the open project, scenes included. */
export function useComposeAll(): ComposeLayerRecord[] {
  const projectId = useProjectStore((s) => s.projectId);
  const docs = useMeshSelector(
    useCollection<ComposeLayerRecord>(RTYPE),
    '**',
    (c) => inProject(c, projectId),
    { deps: [projectId] }
  );
  const live = useLiveViewStore((s) => s.liveLayers);
  return useMemo(() => withLive(docs, live), [docs, live]);
}

/** The open project's compose layers (not the scene roots). */
export function useComposeLayers(): ComposeLayerRecord[] {
  const all = useComposeAll();
  return useMemo(() => all.filter((l) => l.kind !== 'compose_scene'), [all]);
}

/** The open project's compose scenes. */
export function useComposeScenes(): ComposeLayerRecord[] {
  const all = useComposeAll();
  return useMemo(() => all.filter((l) => l.kind === 'compose_scene'), [all]);
}

/** Imperative reads (event handlers, hit tests), live fields included. */
export function composeAllNow(): ComposeLayerRecord[] {
  return withLive(
    inProject(
      collectionOf<ComposeLayerRecord>(RTYPE),
      useProjectStore.getState().projectId
    ),
    useLiveViewStore.getState().liveLayers
  );
}

export const composeLayersNow = (): ComposeLayerRecord[] =>
  composeAllNow().filter((l) => l.kind !== 'compose_scene');

export const composeScenesNow = (): ComposeLayerRecord[] =>
  composeAllNow().filter((l) => l.kind === 'compose_scene');

/** One compose document (layer or scene), live fields included. */
export function composeDocNow(id: string): ComposeLayerRecord | undefined {
  const d = collectionOf<ComposeLayerRecord>(RTYPE).get(id);
  if (!d) return undefined;
  const l = useLiveViewStore.getState().liveLayers[id];
  return l ? { ...d, ...l } : d;
}

/** One compose layer, watched individually: re-renders only when it changes. */
export function useComposeLayer(id: string | null | undefined) {
  const doc = useMeshDoc(
    useCollection<ComposeLayerRecord>('compose_layer'),
    id ?? ''
  );
  const live = useLiveViewStore((s) => (id ? s.liveLayers[id] : undefined));
  if (!id || !doc) return undefined;
  return live ? { ...doc, ...live } : doc;
}

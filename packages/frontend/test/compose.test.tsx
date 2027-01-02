/**
 * Compose layers read straight from the replica (mesh/compose.ts). The tab's
 * subscription spans the server, so the hooks keep to the open project — the
 * symptom without it was another project's compose scenes listed in this
 * project's Compose tree.
 */
import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MeshProvider } from '@fennsorenn/mesh-react';
import { testPeer } from './helpers/mesh';
import { useComposeLayers, useComposeScenes } from '../src/mesh/compose';
import { useProjectStore } from '../src/store/projectStore';
import { useLiveViewStore } from '../src/store/liveViewStore';
import { putDoc } from './helpers/mesh';

const wrapper = ({ children }: { children: ReactNode }) => (
  <MeshProvider peer={testPeer()}>{children}</MeshProvider>
);
const layerDoc = (id: string, projectId: string, kind = 'image') => ({
  id,
  projectId,
  kind,
  name: id,
  rootComposeSceneId:
    kind === 'compose_scene' ? null : projectId === 'p1' ? 'cs-1' : 'cs-2',
  parentId: null,
  orderKey: 'a0',
});
const col = () => testPeer().collection('compose_layer');

describe('compose hooks', () => {
  it('list the open project only, layers and scenes apart', () => {
    useProjectStore.setState({ projectId: 'p1' });
    putDoc(col(), layerDoc('cs-1', 'p1', 'compose_scene'));
    putDoc(col(), layerDoc('l1', 'p1'));
    putDoc(col(), layerDoc('cs-2', 'other', 'compose_scene'));
    putDoc(col(), layerDoc('l2', 'other'));
    const layers = renderHook(() => useComposeLayers(), { wrapper });
    const scenes = renderHook(() => useComposeScenes(), { wrapper });
    expect(layers.result.current.map((l) => l.id)).toEqual(['l1']);
    expect(scenes.result.current.map((l) => l.id)).toEqual(['cs-1']);
  });

  it('show nothing while the project is still unknown', () => {
    useProjectStore.setState({ projectId: null });
    putDoc(col(), layerDoc('l1', 'p1'));
    const { result } = renderHook(() => useComposeLayers(), { wrapper });
    expect(result.current).toEqual([]);
  });

  it('follow edits live, and show a running gesture over the document', () => {
    useProjectStore.setState({ projectId: 'p1' });
    useLiveViewStore.setState({ liveLayers: {} });
    putDoc(col(), { ...layerDoc('l1', 'p1'), x: 0 });
    const { result } = renderHook(() => useComposeLayers(), { wrapper });
    act(() => {
      col().set('l1', 'name', 'renamed');
    });
    expect(result.current[0].name).toBe('renamed');
    act(() => useLiveViewStore.getState().setLiveLayer('l1', { x: 40 }));
    expect(result.current[0].x).toBe(40);
    act(() => useLiveViewStore.getState().setLiveLayer('l1', null));
    expect(result.current[0].x).toBe(0);
  });
});

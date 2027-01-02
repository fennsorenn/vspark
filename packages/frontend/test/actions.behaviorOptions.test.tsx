/**
 * The behavior picker of the "Turn behavior on/off" step: the behaviors on the
 * open project's own objects, labelled "<object> — <behavior kind>".
 */
import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MeshProvider } from '@fennsorenn/mesh-react';
import { testPeer, seedEditor } from './helpers/mesh';
import { useBehaviorOptions } from '../src/components/editor/actions/FieldEditor';
import i18n from '../src/i18n';

const wrapper = ({ children }: { children: ReactNode }) => (
  <MeshProvider peer={testPeer()}>{children}</MeshProvider>
);

const node = (id: string, name: string, projectId = 'p1') => ({
  id,
  name,
  projectId,
  rootSceneNodeId: `scene-${projectId}`,
  parentId: null,
  kind: 'group',
  components: {},
});

const behavior = (id: string, nodeId: string, kind: string) => ({
  id,
  nodeId,
  kind,
  enabled: true,
  config: {},
});

describe('useBehaviorOptions', () => {
  it("lists the project's behaviors as object — behavior", () => {
    seedEditor({
      projectId: 'p1',
      behaviorKinds: [{ kind: 'breathing', label: 'Breathing' }],
      nodes: [node('n1', 'Avatar'), node('n2', 'Other', 'p2')],
      behaviors: [
        behavior('b1', 'n1', 'breathing'),
        behavior('b2', 'n1', 'mystery_kind'),
        behavior('b3', 'n2', 'breathing'),
        behavior('b4', 'gone', 'breathing'),
      ],
    });
    const { result } = renderHook(() => useBehaviorOptions(), { wrapper });
    expect(result.current).toEqual([
      { value: 'b1', label: 'Avatar — Breathing' },
      // An unknown kind shows its id.
      { value: 'b2', label: 'Avatar — mystery_kind' },
    ]);
  });

  it('names the behavior kind in the UI language (U28)', async () => {
    seedEditor({
      projectId: 'p1',
      behaviorKinds: [{ kind: 'breathing', label: 'Breathing' }],
      nodes: [node('n1', 'Avatar')],
      behaviors: [behavior('b1', 'n1', 'breathing')],
    });
    await i18n.changeLanguage('de');
    try {
      const { result } = renderHook(() => useBehaviorOptions(), { wrapper });
      expect(result.current).toEqual([
        { value: 'b1', label: 'Avatar — Atmung' },
      ]);
    } finally {
      await i18n.changeLanguage('en');
    }
  });
});

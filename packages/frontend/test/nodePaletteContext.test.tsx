/**
 * The node palette leaves out the nodes the open graph's owner can't hold
 * (`logicKindRefusal` from @vspark/shared, the same rule the backend applies
 * to every logic write).
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { NodeKindMeta } from '@vspark/shared/signal';
import { cleanup, renderWithProviders } from './helpers/render';
import { NodePalette } from '../src/components/editor/signal/NodePalette';

afterEach(cleanup);

const meta = (kind: string): NodeKindMeta =>
  ({
    kind,
    inputPorts: [],
    outputPorts: [],
    display: { label: kind, description: '', tags: ['utility'], color: '#333' },
  }) as never;
const META = ['clock', 'behavior_id', 'settings', 'scene_entity'].map(meta);

const listed = (ownerKind?: string) => {
  const { container } = renderWithProviders(
    <NodePalette kindMeta={META} graphReadonly={false} ownerKind={ownerKind} />
  );
  return [...container.querySelectorAll('.vs-palette-card')].map(
    (c) => c.getAttribute('title')?.split('\n')[0] ?? c.textContent
  );
};
const has = (ownerKind: string | undefined, kind: string) =>
  listed(ownerKind).some((l) => l?.includes(kind));

describe('node palette by owner', () => {
  it('project logic: none of the three context nodes', () => {
    expect(has('project', 'clock')).toBe(true);
    cleanup();
    for (const k of ['behavior_id', 'settings', 'scene_entity']) {
      expect(has('project', k)).toBe(false);
      cleanup();
    }
  });
  it('scene-node logic: This Entity, not settings', () => {
    expect(has('scene_node', 'scene_entity')).toBe(true);
    cleanup();
    expect(has('scene_node', 'settings')).toBe(false);
  });
  it('action logic: settings, not behavior_id', () => {
    expect(has('action', 'settings')).toBe(true);
    cleanup();
    expect(has('action', 'behavior_id')).toBe(false);
  });
  it('behavior graphs and an unknown owner list everything', () => {
    expect(listed('behavior')).toHaveLength(4);
    cleanup();
    expect(listed(undefined)).toHaveLength(4);
  });
});

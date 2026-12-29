/**
 * The node palette leaves out the nodes the open graph's owner can't hold
 * (their kind's `owners` metadata, checked by `logicKindAllowed` from
 * @vspark/shared — the same rule the backend applies to every logic write),
 * and internal kinds everywhere.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { NodeDisplay, NodeKindMeta } from '@vspark/shared/signal';
import { cleanup, renderWithProviders } from './helpers/render';
import { NodePalette } from '../src/components/editor/signal/NodePalette';

afterEach(cleanup);

const meta = (kind: string, extra: Partial<NodeDisplay> = {}): NodeKindMeta =>
  ({
    kind,
    inputPorts: [],
    outputPorts: [],
    display: {
      label: kind,
      description: '',
      tags: ['utility'],
      color: '#333',
      ...extra,
    },
  }) as never;
// The owner lists the backend registers for these kinds.
const META = [
  meta('clock'),
  meta('behavior_id', { owners: ['behavior'] }),
  meta('component_trigger', { owners: ['behavior'] }),
  meta('settings', { owners: ['action', 'behavior'] }),
  meta('scene_entity', { owners: ['scene_node', 'compose_layer', 'behavior'] }),
  meta('mediapipe_source', { internal: true, owners: ['behavior'] }),
];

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
  it('project logic: none of the context nodes, no Behavior Trigger', () => {
    expect(has('project', 'clock')).toBe(true);
    cleanup();
    for (const k of [
      'behavior_id',
      'component_trigger',
      'settings',
      'scene_entity',
    ]) {
      expect(has('project', k)).toBe(false);
      cleanup();
    }
  });
  it('scene-node logic: This Entity, not settings or Behavior Trigger', () => {
    expect(has('scene_node', 'scene_entity')).toBe(true);
    cleanup();
    expect(has('scene_node', 'settings')).toBe(false);
    cleanup();
    expect(has('scene_node', 'component_trigger')).toBe(false);
  });
  it('compose-layer logic: This Entity', () => {
    expect(has('compose_layer', 'scene_entity')).toBe(true);
  });
  it('action logic: settings, not behavior_id or Behavior Trigger', () => {
    expect(has('action', 'settings')).toBe(true);
    cleanup();
    expect(has('action', 'behavior_id')).toBe(false);
    cleanup();
    expect(has('action', 'component_trigger')).toBe(false);
  });
  it('behavior graphs and an unknown owner list every non-internal kind', () => {
    expect(listed('behavior')).toHaveLength(5);
    cleanup();
    expect(listed(undefined)).toHaveLength(5);
  });
  it('never lists an internal kind', () => {
    for (const owner of ['behavior', 'project', undefined]) {
      expect(has(owner, 'mediapipe_source')).toBe(false);
      cleanup();
    }
  });
});

/**
 * Documents in tests, written as one flat record: its own fields plus the ids of
 * what it belongs to (`projectId`, `nodeId`, `parentId` ...), the form a row has
 * (@vspark/shared/models, rows.ts). A real document has no such fields; these
 * helpers take them off and say the parent they name.
 */
import { type NodeRef, withParent } from '@fennsorenn/mesh';
import { docOfRow, parentOfRow } from '../../src/models/rows.js';

type Dto = Record<string, unknown>;

const at = (rtype: string, id: unknown): NodeRef | null =>
  typeof id === 'string' && id !== '' ? { rtype, id } : null;
const home = (d: Dto) => at('home', d.home);

/** The types that are only ever in memory: the fields that place them, and
 *  where. */
const IN_MEMORY: Record<
  string,
  { fields: string[]; parent: (d: Dto) => NodeRef | null }
> = {
  project: { fields: ['home'], parent: home },
  runtime_override: {
    fields: ['targetId'],
    parent: (d) => at(d.targetKind as string, d.targetId),
  },
  data_field: {
    fields: ['home'],
    parent: (d) =>
      home(d) ?? (d.scopeKind ? at(d.scopeKind as string, d.scope) : null),
  },
  spawn: {
    fields: ['home'],
    parent: (d) =>
      home(d) ??
      at(d.kind === 'scene_node' ? 'scene' : (d.kind as string), d.sceneId),
  },
  server_status: {
    fields: ['of', 'home'],
    parent: (d) => (d.of as NodeRef | null | undefined) ?? home(d),
  },
  node_stream: {
    fields: ['nodeId'],
    parent: (d) => at('scene_node', d.nodeId),
  },
  plugin: { fields: ['server'], parent: (d) => at('home', d.server) },
  plugin_name: { fields: ['server'], parent: (d) => at('home', d.server) },
  plugin_catalog: { fields: ['home'], parent: home },
  plugin_status: { fields: ['home'], parent: home },
  audio_route: {
    fields: ['projectId'],
    parent: (d) => at('project', d.projectId),
  },
  video_route: {
    fields: ['projectId'],
    parent: (d) => at('project', d.projectId),
  },
  runtime_variable: {
    fields: ['projectId'],
    parent: (d) => at('project', d.projectId),
  },
};

/** The parent the record names, or null. */
export const placeIn = (rtype: string, d: object): NodeRef | null =>
  (IN_MEMORY[rtype] ? IN_MEMORY[rtype].parent(d as Dto) : null) ??
  parentOfRow(rtype, d);

/** The document: the record without the fields that place it. */
export function fieldsIn(rtype: string, d: object): Dto {
  const out = docOfRow(rtype, d);
  for (const f of IN_MEMORY[rtype]?.fields ?? []) delete out[f];
  return out;
}

/** The document as the mesh hands it out: its fields, carrying its parent. */
export const asDoc = <T = any>(rtype: string, d: object): T =>
  withParent(fieldsIn(rtype, d), placeIn(rtype, d)) as T;

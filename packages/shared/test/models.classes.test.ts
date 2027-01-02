/**
 * The move to mesh 0.4 changed how a document's place is declared (allowed parent
 * types instead of a parent function), not where documents sit: against the
 * declarations of models version 6 (test/fixtures/models.v6.records.ts, frozen at
 * the move to mesh 0.3), every type is still there, with its clock fields and
 * mounts, and every document still gets the same parent, malformed ones included.
 *
 * TEMP(mesh-0.4, V8): goes with the rows (src/models/rows.ts).
 */
import { describe, expect, it } from 'vitest';
import { modelOf } from '@fennsorenn/mesh';
import {
  MODELS,
  parentOfRow,
  TYPES_WITH_PARENT_COLUMNS,
} from '../src/models.js';
import { MODELS as RECORDS } from './fixtures/models.v6.records.js';

type Dto = Record<string, unknown>;
type Fn = ((d: Dto) => unknown) | undefined;
const COMPILED = new Map(MODELS.map((c) => [modelOf(c).rtype, modelOf(c)]));
const RECORD: Record<string, Record<string, unknown>> = RECORDS;

/** Values a field takes in the probe documents: absent, wrong types, empty
 *  and ordinary strings, ids of other fields. */
const VALUES: unknown[] = [undefined, null, '', 'x', 'id1', 7, {}];
const KINDS = ['scene_node', 'compose_layer', 'project', 'action', 'behavior'];
/** Every field a parent or mount function reads. */
const FIELDS = [
  'id',
  'parentId',
  'rootSceneNodeId',
  'rootComposeSceneId',
  'projectId',
  'targetProjectId',
  'nodeId',
  'sourceNodeId',
  'avatarNodeId',
  'clipId',
  'ownerNodeId',
  'ownerLayerId',
  'ownerId',
  'themeId',
  'targetId',
  'sceneId',
  'scope',
  'home',
  'server',
];
const KIND_FIELDS = ['ownerKind', 'targetKind', 'kind', 'scopeKind'];

/** Probe documents: one field varied at a time over a base document, plus
 *  pairs of fields, so every branch of every parent function is reached. */
function probes(): Dto[] {
  const base: Dto = {};
  for (const f of FIELDS) base[f] = 'id1';
  const out: Dto[] = [{}, base, { ...base, rootSceneNodeId: 'id1' }];
  for (const f of FIELDS)
    for (const v of VALUES) {
      out.push({ ...base, [f]: v });
      out.push({ [f]: v });
    }
  for (const k of KIND_FIELDS)
    for (const kind of [...KINDS, undefined, '']) {
      out.push({ ...base, [k]: kind });
      for (const f of FIELDS)
        for (const v of VALUES) out.push({ ...base, [k]: kind, [f]: v });
    }
  for (const a of FIELDS)
    for (const b of FIELDS) out.push({ ...base, [a]: null, [b]: '' });
  out.push({ ...base, id: 'vp:S#tab' }, { id: 'vp:' }, { id: 'vp:S' });
  out.push(
    { of: { rtype: 'scene_node', id: 'n1' }, home: 'S' },
    { of: { rtype: 'scene_node' }, home: 'S' },
    { of: null, home: '' }
  );
  out.push(
    { components: { remoteRef: { ownerPeerId: 'A', remoteObjectId: 's' } } },
    { components: { remoteRef: { ownerPeerId: 'A' } } },
    { components: { remoteRef: { ownerPeerId: '', remoteObjectId: 's' } } },
    { components: {} },
    { components: null }
  );
  return out;
}

/** Where 0.4 differs on purpose: messages are not documents any more, a stream
 *  frame is a document of its own below its node, and a scene is a type of its
 *  own (test/models.parents.test.ts has the rows of both). */
const CHANGED = new Set([
  'obs_command',
  'hotkey_command',
  'project_archive',
  'theme_file',
  'library_command',
  'plugin_command',
  'sound_cue',
  'node_stream',
  'scene_node',
]);

describe('documents sit where models version 6 put them', () => {
  it('same types', () => {
    expect([...COMPILED.keys()].sort()).toEqual(
      [...Object.keys(RECORD), 'scene'].sort()
    );
  });

  const docs = probes();
  for (const rtype of Object.keys(RECORD).filter((t) => !CHANGED.has(t)))
    it(rtype, () => {
      const rec = RECORD[rtype];
      const { decl } = COMPILED.get(rtype)!;
      expect(decl.clockFields, 'clockFields').toEqual(rec.clockFields);
      expect(decl.validate, 'validate').toBeUndefined();
      expect(!!decl.mountOf, 'has mountOf').toBe(!!rec.mountOf);
      for (const d of docs) {
        const was = (rec.parent as Fn)!(d) as {
          rtype: string;
          id: string;
        } | null;
        // An empty id never named a document: it is no parent now.
        // (A type without a table is placed by its writer, mesh 0.4.)
        if (was?.id !== '' && TYPES_WITH_PARENT_COLUMNS.includes(rtype))
          expect(parentOfRow(rtype, d), `parent ${JSON.stringify(d)}`).toEqual(
            was
          );
        if (rec.mountOf)
          expect(decl.mountOf!(d), `mountOf ${JSON.stringify(d)}`).toEqual(
            (rec.mountOf as Fn)!(d)
          );
      }
    });

  it('every class constructs, with its declared fields unset', () => {
    // vspark reads plain documents; this only keeps a class usable should a
    // peer turn instances on.
    for (const C of MODELS) {
      const doc = new C() as unknown as Dto;
      expect(doc).toBeInstanceOf(C);
      for (const f of modelOf(C).decl.fields ?? [])
        expect(doc[f.name], f.name).toBeUndefined();
    }
  });

  it('every type is plain: no instances, no lazy loading', () => {
    for (const { decl } of COMPILED.values()) {
      expect(decl.instances).toBeUndefined();
      expect(decl.lazy).toBeUndefined();
      expect(decl.load).toBeUndefined();
    }
  });
});

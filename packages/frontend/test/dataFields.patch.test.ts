import { describe, expect, it } from 'vitest';
import { fieldsOfScope, type DataFieldDoc } from '../src/mesh/runtime';
import { asDoc } from '../../shared/test/helpers/docs';

/** Phase 6: a server's data field about another home's entity lives in the
 *  writer's own tree (a scoped field placed under a home) and is laid over the
 *  author's field of the same name. */
describe('fieldsOfScope', () => {
  it('lets a writer-tree patch win over the author doc for the same field', () => {
    const patch: DataFieldDoc = asDoc('data_field', {
      id: '~B:N:score',
      scope: 'N',
      field: 'score',
      value: 3,
      home: 'B',
    });
    const author: DataFieldDoc = asDoc('data_field', {
      id: 'N:score',
      scope: 'N',
      field: 'score',
      value: 1,
    });
    // Either order in the replica: the patch wins.
    expect(fieldsOfScope([patch, author], 'N')).toEqual({ score: 3 });
    expect(fieldsOfScope([author, patch], 'N')).toEqual({ score: 3 });
  });

  it('merges the other fields of both', () => {
    const docs: DataFieldDoc[] = [
      { id: '~B:N:score', scope: 'N', field: 'score', value: 3, home: 'B' },
      { id: 'N:name', scope: 'N', field: 'name', value: 'Ann' },
      { id: '~B:N:team', scope: 'N', field: 'team', value: 'red', home: 'B' },
      { id: 'M:name', scope: 'M', field: 'name', value: 'other scope' },
    ].map((d) => asDoc('data_field', d));
    expect(fieldsOfScope(docs, 'N')).toEqual({
      score: 3,
      name: 'Ann',
      team: 'red',
    });
  });

  it('does not treat global fields (scope "") with a home as patches', () => {
    // Global fields always carry their publisher's home; the replica order
    // decides between them, as before.
    const docs: DataFieldDoc[] = [
      { id: 'g:a', scope: '', field: 'title', value: 'first', home: 'A' },
      { id: 'g:x', scope: '', field: 'title', value: 'second' },
    ].map((d) => asDoc('data_field', d));
    expect(fieldsOfScope(docs, '')).toEqual({ title: 'second' });
  });

  it('is undefined when the scope has no fields', () => {
    expect(fieldsOfScope([], 'N')).toBeUndefined();
  });

  it('ranks a seeded (placeholder) patch below the author doc', () => {
    const seeded: DataFieldDoc = asDoc('data_field', {
      id: '~B:N:label',
      scope: 'N',
      field: 'label',
      value: null,
      home: 'B',
      seeded: true,
    });
    const author: DataFieldDoc = asDoc('data_field', {
      id: 'N:label',
      scope: 'N',
      field: 'label',
      value: 'from A',
    });
    expect(fieldsOfScope([seeded, author], 'N')).toEqual({ label: 'from A' });
    expect(fieldsOfScope([author, seeded], 'N')).toEqual({ label: 'from A' });
    // With no author doc the placeholder still resolves the name.
    expect(fieldsOfScope([seeded], 'N')).toEqual({ label: null });
  });
});

/**
 * The `records` form control (plugin forms): a list of entries edited with
 * sub-fields. Entries read their own fields (other paths: the outer form),
 * and a plugin command in an entry gets the outer values with the entry's on
 * top.
 */
import { describe, expect, it, vi } from 'vitest';
import type { FormField } from '@vspark/shared/actions';
import { renderWithProviders, userEvent, waitFor } from './helpers/render';

const sent: unknown[] = [];
vi.mock('../src/mesh/pluginCommands', () => ({
  runPluginCommand: vi.fn(async (cmd: unknown) => {
    sent.push(cmd);
    return { ok: true };
  }),
}));

const { RecordsEditor } =
  await import('../src/components/editor/actions/SchemaForm');

const field: FormField = {
  path: 'voices',
  control: 'records',
  label: 'Voices',
  newItem: () => ({ name: '', kind: 'a' }),
  fields: [
    { path: 'name', control: 'text', label: 'Name' },
    { path: 'kind', control: 'select', label: 'Kind', options: ['a', 'b'] },
    {
      path: 'detail',
      control: 'text',
      label: 'Detail',
      // the entry's own `kind`, not the outer one
      when: (r) => r('kind') === 'b',
    },
    {
      path: 'loud',
      control: 'toggle',
      label: 'Loud',
      // a path that is not an entry field: the outer form's
      when: (r) => r('mode') === 'x',
      buttons: [{ id: 'try', icon: 'play', label: 'Try' }],
      // (registration stamps it on every field, entry fields included)
      plugin: 'demo',
    },
  ],
  plugin: 'demo',
};

function setup(initial: unknown) {
  let value = initial;
  const onValue = vi.fn((v: Record<string, unknown>[]) => {
    value = v;
    view.rerender(ui());
  });
  const ui = () => (
    <RecordsEditor
      field={field}
      value={value}
      onValue={onValue}
      projectId="p1"
      read={(p) => ({ mode: 'x', kind: 'outer' })[p]}
      values={() => ({ mode: 'x', kind: 'outer' })}
    />
  );
  const view = renderWithProviders(ui());
  return {
    view,
    onValue,
    get value() {
      return value;
    },
  };
}

describe('RecordsEditor', () => {
  it('adds an entry from newItem, and edits its fields', async () => {
    const user = userEvent.setup();
    const s = setup(undefined);
    await user.click(s.view.container.querySelector('.vs-records-add')!);
    expect(s.value).toEqual([{ name: '', kind: 'a' }]);
    const name = s.view.container.querySelector<HTMLInputElement>(
      '.vs-action-schema-field-name'
    )!;
    await user.type(name, 'robot{Enter}');
    expect(s.value).toEqual([{ name: 'robot', kind: 'a' }]);
    // the heading shows the first field
    expect(s.view.container.textContent).toContain('robot');
  });

  it("shows fields by the entry's values; other paths read the form", () => {
    const s = setup([
      { name: 'a', kind: 'a' },
      { name: 'b', kind: 'b' },
    ]);
    const cards = s.view.container.querySelectorAll('.vs-records-entry');
    expect(
      cards[0]!.querySelector('.vs-action-schema-field-detail')
    ).toBeNull();
    expect(
      cards[1]!.querySelector('.vs-action-schema-field-detail')
    ).not.toBeNull();
    expect(
      cards[0]!.querySelector('.vs-action-schema-field-loud')
    ).not.toBeNull();
  });

  it('moves and removes entries', async () => {
    const user = userEvent.setup();
    const s = setup([{ name: 'a' }, { name: 'b' }, { name: 'c' }]);
    const at = (cls: string, i: number) =>
      s.view.container.querySelectorAll<HTMLButtonElement>(cls)[i]!;
    expect(at('.vs-records-up', 0).disabled).toBe(true);
    expect(at('.vs-records-down', 2).disabled).toBe(true);
    await user.click(at('.vs-records-down', 0));
    expect(s.value).toEqual([{ name: 'b' }, { name: 'a' }, { name: 'c' }]);
    await user.click(at('.vs-records-up', 2));
    expect(s.value).toEqual([{ name: 'b' }, { name: 'c' }, { name: 'a' }]);
    await user.click(at('.vs-records-remove', 1));
    expect(s.value).toEqual([{ name: 'b' }, { name: 'a' }]);
  });

  it('collapses an entry', async () => {
    const user = userEvent.setup();
    const s = setup([{ name: 'a' }]);
    await user.click(s.view.container.querySelector('.vs-records-toggle')!);
    expect(
      s.view.container.querySelector('.vs-action-schema-field-name')
    ).toBeNull();
  });

  it("runs an entry's command with the form's values and the entry's on top", async () => {
    const user = userEvent.setup();
    const s = setup([{ name: 'r', kind: 'b' }]);
    await user.click(
      s.view.container.querySelector('.vs-plugin-field-button-try')!
    );
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      pluginId: 'demo',
      command: 'try',
      values: { mode: 'x', kind: 'b', name: 'r' },
    });
  });

  it('ignores a value that is not a list', () => {
    const s = setup('nonsense');
    expect(s.view.container.querySelectorAll('.vs-records-entry')).toHaveLength(
      0
    );
  });
});

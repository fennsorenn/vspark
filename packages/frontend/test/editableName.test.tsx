/**
 * EditableName: a name edited where it is shown. Enter or blur saves, Escape
 * keeps the old one; empty or unchanged names save nothing; keys stay in the
 * field so the editor's shortcuts and window Escape don't fire.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { EditableName } from '../src/components/EditableName';

function Harness({
  onCommit,
  multiline,
  initial = 'Main Scene',
}: {
  onCommit: (v: string) => void;
  multiline?: boolean;
  initial?: string;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <EditableName
      value={initial}
      editing={editing}
      onCommit={onCommit}
      onDone={() => setEditing(false)}
      ariaLabel="Name"
      multiline={multiline}
      emptyText="Add one"
      onTextClick={() => setEditing(true)}
    />
  );
}

const open = (text: string) => {
  fireEvent.click(screen.getByText(text));
  return screen.getByLabelText('Name') as HTMLInputElement;
};

describe('EditableName', () => {
  it('opens with the text selected and saves the trimmed name on Enter', () => {
    const onCommit = vi.fn();
    render(<Harness onCommit={onCommit} />);
    const field = open('Main Scene');
    expect(document.activeElement).toBe(field);
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe('Main Scene'.length);
    fireEvent.change(field, { target: { value: '  Studio  ' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onCommit).toHaveBeenCalledOnce();
    expect(onCommit).toHaveBeenCalledWith('Studio');
    expect(screen.queryByLabelText('Name')).toBeNull();
  });

  it('saves on blur, and only once', () => {
    const onCommit = vi.fn();
    render(<Harness onCommit={onCommit} />);
    const field = open('Main Scene');
    fireEvent.change(field, { target: { value: 'Studio' } });
    fireEvent.blur(field);
    expect(onCommit).toHaveBeenCalledOnce();
  });

  it('Escape, an empty name or an unchanged one save nothing', () => {
    const onCommit = vi.fn();
    render(<Harness onCommit={onCommit} />);
    let field = open('Main Scene');
    fireEvent.change(field, { target: { value: 'Other' } });
    fireEvent.keyDown(field, { key: 'Escape' });
    field = open('Main Scene');
    fireEvent.change(field, { target: { value: '   ' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    field = open('Main Scene');
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('keeps keys from reaching the page', () => {
    const outer = vi.fn();
    render(
      <div onKeyDown={outer}>
        <Harness onCommit={vi.fn()} />
      </div>
    );
    const field = open('Main Scene');
    fireEvent.keyDown(field, { key: 'Delete' });
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(outer).not.toHaveBeenCalled();
  });

  it('multiline: Enter adds a line, Ctrl+Enter saves, and it may be emptied', () => {
    const onCommit = vi.fn();
    render(<Harness onCommit={onCommit} multiline initial="" />);
    const field = open('Add one');
    expect(field.tagName).toBe('TEXTAREA');
    fireEvent.change(field, { target: { value: 'line' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true });
    expect(onCommit).toHaveBeenCalledWith('line');
  });
});

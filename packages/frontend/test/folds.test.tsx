/** lib/folds.ts: remembered open / closed states in localStorage. */
import { describe, expect, it } from 'vitest';
import { act, render } from '@testing-library/react';
import {
  foldOpen,
  foldsWithPrefix,
  resetFoldsForTests,
  setFoldOpen,
  useFold,
  useFoldMap,
  useFoldSet,
} from '../src/lib/folds';

const stored = (key: string) => JSON.parse(localStorage.getItem(key) ?? '{}');

describe('folds', () => {
  it('keeps only what differs from the default', () => {
    setFoldOpen('a', true, false);
    expect(stored('vspark.folds')).toEqual({ a: true });
    setFoldOpen('a', false, false);
    expect(stored('vspark.folds')).toEqual({});
    expect(foldOpen('a', true)).toBe(true);
  });

  it('survives a reload (read back from localStorage)', () => {
    setFoldOpen('section:x', true, false);
    resetFoldsForTests(); // as after a page load
    expect(foldOpen('section:x', false)).toBe(true);
    expect(foldsWithPrefix('section:')).toEqual({ x: true });
  });

  it('ignores broken storage', () => {
    localStorage.setItem('vspark.folds', '{not json');
    resetFoldsForTests();
    expect(foldOpen('a', true)).toBe(true);
    localStorage.setItem(
      'vspark.folds',
      JSON.stringify({ a: 'yes', b: false })
    );
    resetFoldsForTests();
    expect(foldOpen('a', true)).toBe(true);
    expect(foldOpen('b', true)).toBe(false);
  });

  it('a component remounted later opens as it was left', () => {
    let toggle = () => {};
    function Section() {
      const [open, setOpen] = useFold('section:demo', false);
      toggle = () => setOpen((o) => !o);
      return <div>{open ? 'open' : 'closed'}</div>;
    }
    const a = render(<Section />);
    expect(a.container.textContent).toBe('closed');
    act(() => toggle());
    expect(a.container.textContent).toBe('open');
    a.unmount();
    expect(render(<Section />).container.textContent).toBe('open');
  });

  it('a content-dependent default applies until the user toggles', () => {
    let toggle = () => {};
    function Section({ hasValues }: { hasValues: boolean }) {
      const [open, setOpen] = useFold('single:1', hasValues);
      toggle = () => setOpen((o) => !o);
      return <div>{open ? 'open' : 'closed'}</div>;
    }
    const r = render(<Section hasValues={false} />);
    expect(r.container.textContent).toBe('closed');
    r.rerender(<Section hasValues />);
    expect(r.container.textContent).toBe('open');
    act(() => toggle());
    r.rerender(<Section hasValues={false} />);
    expect(r.container.textContent).toBe('closed');
  });

  it('a set of folded ids, per name', () => {
    let update: (f: (s: Set<string>) => Set<string>) => void = () => {};
    function Tree({ name }: { name: string }) {
      const [set, setSet] = useFoldSet(name);
      update = setSet;
      return <div>{[...set].join(',')}</div>;
    }
    const r = render(<Tree name="tree:p1" />);
    act(() => update((s) => s.add('n1').add('n2')));
    expect(r.container.textContent).toBe('n1,n2');
    r.rerender(<Tree name="tree:p2" />);
    expect(r.container.textContent).toBe('');
    resetFoldsForTests();
    r.rerender(<Tree name="tree:p1" />);
    expect(r.container.textContent).toBe('n1,n2');
    act(() => update(() => new Set()));
    expect(stored('vspark.foldSets')).toEqual({});
  });

  it('a map of folds under a prefix', () => {
    let api: ReturnType<typeof useFoldMap> | undefined;
    function Groups() {
      api = useFoldMap('groups:');
      return <div>{String(api.isOpen('text', false))}</div>;
    }
    const r = render(<Groups />);
    expect(r.container.textContent).toBe('false');
    act(() => api!.toggle('text', false));
    expect(r.container.textContent).toBe('true');
    expect(stored('vspark.folds')).toEqual({ 'groups:text': true });
  });

  it('keeps at most 2000 entries, dropping the oldest', () => {
    for (let i = 0; i < 2005; i++) setFoldOpen(`k${i}`, true, false);
    const keys = Object.keys(stored('vspark.folds'));
    expect(keys).toHaveLength(2000);
    expect(keys[0]).toBe('k5');
  });
});

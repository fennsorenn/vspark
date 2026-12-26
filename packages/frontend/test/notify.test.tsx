/**
 * Errors the user can read.
 *
 * `notifyError` replaced ~90 native `alert()` calls that showed the server's raw
 * (English, developer-worded) message as the whole text. These pin the shape
 * that replaced them: a translated headline, a translated reason when the error
 * is recognised, the raw text only behind "Details" — and no second toast for a
 * refusal the mesh write helpers already reported.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ApiError } from '../src/api/client';
import { describeError, notifyError, notifyInfo } from '../src/lib/notify';
import { ReportedError } from '../src/mesh/writeFeedback';
import { useToastStore } from '../src/store/toastStore';
import { Toasts } from '../src/components/Toasts';

const toasts = () => useToastStore.getState().toasts;

describe('notifyError', () => {
  beforeEach(() => useToastStore.getState().clear());

  it('shows the headline, not the raw message, with the raw text as detail', () => {
    notifyError('Could not create the node', new Error('scene_node: bad kind'));
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0].kind).toBe('error');
    expect(toasts()[0].message).toBe('Could not create the node');
    expect(toasts()[0].detail).toBe('scene_node: bad kind');
  });

  it('adds a translated reason for a known server error code', () => {
    notifyError(
      'Could not delete the file',
      new ApiError(404, 'asset not found', 'NOT_FOUND')
    );
    const [toast] = toasts();
    expect(toast.message).toMatch(/^Could not delete the file — /);
    expect(toast.message).toContain('no longer exists');
    expect(toast.detail).toContain('asset not found');
  });

  it('says the file is too large for a 413', () => {
    expect(
      describeError(new ApiError(413, 'API error 413', 'UNKNOWN')).reason
    ).toMatch(/too large/);
  });

  it('says the server is unreachable when fetch fails', () => {
    expect(describeError(new TypeError('Failed to fetch')).reason).toMatch(
      /could not be reached/
    );
  });

  it('works without an error (a plain notice that something cannot be done)', () => {
    notifyError('No active scene');
    expect(toasts()[0]).toMatchObject({ message: 'No active scene' });
    expect(toasts()[0].detail).toBeUndefined();
  });

  it('skips an error the write helpers already reported', () => {
    notifyError('Could not create the layer', new ReportedError('refused'));
    expect(toasts()).toEqual([]);
  });

  it('notifyInfo raises an info toast', () => {
    notifyInfo('Copied');
    expect(toasts()[0]).toMatchObject({ kind: 'info', message: 'Copied' });
  });
});

describe('toast details and sticky toasts', () => {
  beforeEach(() => useToastStore.getState().clear());

  it('a sticky toast does not time out', () => {
    vi.useFakeTimers();
    useToastStore.getState().push('error', 'stays', { sticky: true });
    vi.advanceTimersByTime(60_000);
    expect(toasts()).toHaveLength(1);
    vi.useRealTimers();
  });

  it('opening the details pins the toast so it is not dismissed mid-read', () => {
    vi.useFakeTimers();
    useToastStore.getState().push('error', 'Failed', { detail: 'raw reason' });
    render(<Toasts />);
    expect(screen.queryByText('raw reason')).toBeNull();
    fireEvent.click(screen.getByText('Details'));
    expect(screen.getByText('raw reason')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(toasts()).toHaveLength(1);
    vi.useRealTimers();
  });
});

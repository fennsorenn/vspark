/**
 * Asking OBS to look for a newly opened output window: the X11 window-capture
 * inputs that point at it get their unchanged settings written back
 * (obs/windowCapture.ts).
 */
import { describe, expect, it, vi } from 'vitest';
import { refreshWindowCaptures } from '../src/obs/windowCapture.js';

const capture = (title: string) => ({
  capture_window: `0\r\n${title}\r\nvspark-output`,
  show_cursor: false,
});

function fakeObs(inputs: Record<string, Record<string, unknown>>) {
  return vi.fn(async (type: string, data?: Record<string, unknown>) => {
    if (type === 'GetInputList')
      return {
        inputs: Object.keys(inputs).map((inputName) => ({ inputName })),
      };
    if (type === 'GetInputSettings')
      return { inputSettings: inputs[String(data?.inputName)] };
    return {};
  });
}

describe('refreshWindowCaptures', () => {
  it('re-applies the settings of the inputs that capture the window', async () => {
    const request = fakeObs({
      'Break window': capture('vspark – Break Output'),
      'Main window': capture('vspark – Main Output'),
    });
    const done = await refreshWindowCaptures(
      request,
      new Set(['vspark – Break Output'])
    );
    expect(done).toEqual(['Break window']);
    expect(request).toHaveBeenCalledWith('GetInputList', {
      inputKind: 'xcomposite_input',
    });
    const sets = request.mock.calls.filter(([t]) => t === 'SetInputSettings');
    expect(sets).toEqual([
      [
        'SetInputSettings',
        {
          inputName: 'Break window',
          inputSettings: capture('vspark – Break Output'),
          overlay: true,
        },
      ],
    ]);
  });

  it('asks OBS nothing without a window to look for', async () => {
    const request = fakeObs({});
    expect(await refreshWindowCaptures(request, new Set())).toEqual([]);
    expect(request).not.toHaveBeenCalled();
  });
});

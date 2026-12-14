/**
 * Make OBS find a vspark output window as soon as it opens.
 *
 * OBS's X11 window capture (`xcomposite_input`, OBS 32.2) does not look for a
 * window that was closed and reopened — a new window, after vspark starts or
 * a scene's window capture is turned off and on — while its source is not on
 * air. It found it only ~2 s after the source went on air, so that switch
 * showed an empty picture. Writing the source's unchanged settings back makes
 * it look up the window (by title and class) at once; the switch on air then
 * showed the picture within 0.2 s (measured 2026-12-14).
 *
 * Linux only: Windows' `window_capture` was not tested and is left alone.
 */
import { windowTitleOf, type ObsRequest } from './onAir.js';

/** Wait after a window is shown before asking OBS to look, ms: the window
 *  manager has to have taken the window on first. */
export const WINDOW_LOOKUP_DELAY_MS = 500;

/**
 * Re-apply the settings of every X11 window-capture input that points at one
 * of `titles`. Returns the names of the inputs it refreshed.
 */
export async function refreshWindowCaptures(
  request: ObsRequest,
  titles: ReadonlySet<string>
): Promise<string[]> {
  if (titles.size === 0) return [];
  const { inputs } = await request('GetInputList', {
    inputKind: 'xcomposite_input',
  });
  const refreshed: string[] = [];
  for (const input of (inputs ?? []) as { inputName?: string }[]) {
    const inputName = input.inputName;
    if (!inputName) continue;
    const inputSettings = ((await request('GetInputSettings', { inputName }))
      .inputSettings ?? {}) as Record<string, unknown>;
    const title = windowTitleOf('xcomposite_input', inputSettings);
    if (!title || !titles.has(title)) continue;
    await request('SetInputSettings', {
      inputName,
      inputSettings,
      overlay: true,
    });
    refreshed.push(inputName);
  }
  return refreshed;
}

import { useEffect, useState } from 'react';

/**
 * Font names to offer in a font field: a stack of generic and web-safe fonts
 * that render everywhere (the editor, the viewer, OBS browser sources), plus
 * the fonts installed on this machine where the browser lets us list them
 * (Chromium's Local Font Access; it asks for permission once). An installed
 * font only shows in OBS when it is installed on the streaming PC too.
 */
export const COMMON_FONTS: readonly string[] = [
  'system-ui, sans-serif',
  'sans-serif',
  'serif',
  'monospace',
  'cursive',
  'Arial, sans-serif',
  'Verdana, sans-serif',
  'Tahoma, sans-serif',
  'Trebuchet MS, sans-serif',
  'Segoe UI, sans-serif',
  'Helvetica, Arial, sans-serif',
  'Georgia, serif',
  'Times New Roman, serif',
  'Garamond, serif',
  'Courier New, monospace',
  'Consolas, monospace',
  'Impact, sans-serif',
  'Comic Sans MS, cursive',
];

type LocalFont = { family: string };
let installed: Promise<string[]> | null = null;

/** Families of the installed fonts, once per session; [] when the browser
 *  can't list them or the user said no. */
function installedFonts(): Promise<string[]> {
  if (!installed) {
    const q = (
      globalThis as {
        queryLocalFonts?: () => Promise<LocalFont[]>;
      }
    ).queryLocalFonts;
    installed = q
      ? q()
          .then((fonts) =>
            [...new Set(fonts.map((f) => f.family))].sort((a, b) =>
              a.localeCompare(b)
            )
          )
          .catch(() => [])
      : Promise.resolve([]);
  }
  return installed;
}

/** The fonts to suggest: the common list first, then installed families. */
export function useFontSuggestions(enabled: boolean): string[] | undefined {
  const [local, setLocal] = useState<string[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void installedFonts().then((f) => {
      if (live) setLocal(f);
    });
    return () => {
      live = false;
    };
  }, [enabled]);
  if (!enabled) return undefined;
  return [...COMMON_FONTS, ...local.filter((f) => !COMMON_FONTS.includes(f))];
}

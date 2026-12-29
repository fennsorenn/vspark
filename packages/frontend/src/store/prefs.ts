// ── Editor UI prefs persistence ─────────────────────────────────────────────
// The active tabs + dock height and a few view toggles are session-spanning UI
// prefs, persisted to localStorage so the editor reopens the way the user left
// it. Guarded so a disabled/again unavailable storage never throws.
export const LS = {
  leftTab: 'vspark.leftTab',
  bottomTab: 'vspark.bottomTab',
  bottomDockHeight: 'vspark.bottomDockHeight',
  composeSnap: 'vspark.composeSnap',
  composeAttach: 'vspark.composeAttach',
  workLight: 'vspark.workLight',
  collapsedSections: 'vspark.collapsedSections',
  logicView: 'vspark.logicView',
};
export function lsGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function lsSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable — ignore */
  }
}

import { create } from 'zustand';

/** Tabs of the Settings window (top bar → settings). */
export type SettingsTab =
  | 'general'
  | 'video'
  | 'audio'
  | 'accounts'
  | 'updates'
  | 'plugins';

/** The editor's floating windows opened from the top bar or Properties:
 *  Settings (and its tab), Connections, the learned-tracking camera
 *  preview. */
export interface WindowsState {
  /** Top-bar windows, store-driven so the assistant can open them via a
   *  ui_action (open_window). The Settings window and its current tab (kept
   *  while closed, so it reopens where it was). */
  settingsOpen: boolean;
  settingsTab: SettingsTab;
  /** Open the Settings window, at `tab` if given. */
  openSettings: (tab?: SettingsTab) => void;
  setSettingsTab: (tab: SettingsTab) => void;
  closeSettings: () => void;
  /** A plugin account provider (`<pluginId>:<provider>`) the Accounts tab
   *  scrolls to when it opens (set by `openAccounts`). */
  accountsFocus: string | null;
  /** Open the Settings window's Accounts tab, optionally at one plugin
   *  provider's section. */
  openAccounts: (provider?: string) => void;
  /** Learned Tracking behavior whose camera preview window is open, if any. */
  learnedPreviewBehavior: string | null;
  setLearnedPreviewBehavior: (behaviorId: string | null) => void;
  connectionsModalOpen: boolean;
  setConnectionsModalOpen: (open: boolean) => void;
}

export const useWindowsStore = create<WindowsState>((set) => ({
  settingsOpen: false,
  settingsTab: 'accounts',
  openSettings: (tab) =>
    set((s) => ({ settingsOpen: true, settingsTab: tab ?? s.settingsTab })),
  setSettingsTab: (tab) => set({ settingsTab: tab }),
  closeSettings: () => set({ settingsOpen: false, accountsFocus: null }),
  accountsFocus: null,
  openAccounts: (provider) =>
    set({
      settingsOpen: true,
      settingsTab: 'accounts',
      accountsFocus: provider ?? null,
    }),
  learnedPreviewBehavior: null,
  setLearnedPreviewBehavior: (behaviorId) =>
    set({ learnedPreviewBehavior: behaviorId }),
  connectionsModalOpen: false,
  setConnectionsModalOpen: (open) => set({ connectionsModalOpen: open }),
}));

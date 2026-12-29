import { create } from 'zustand';
import type { UpdateChannel } from '@vspark/shared';

/** App update state: whether a newer version is available, and whether one
 *  is installed and waiting for a reload. */
export interface UpdateState {
  updateAvailable: boolean;
  updateInfo: {
    latestVersion: string;
    releaseNotes: string | null;
    channel: UpdateChannel;
  } | null;
  pendingReload: boolean;
  setUpdateAvailable: (
    available: boolean,
    info: UpdateState['updateInfo']
  ) => void;
  setPendingReload: (pending: boolean) => void;
}

export const useUpdateStore = create<UpdateState>((set) => ({
  updateAvailable: false,
  updateInfo: null,
  pendingReload: false,
  setUpdateAvailable: (available, info) =>
    set({ updateAvailable: available, updateInfo: info }),
  setPendingReload: (pending) => set({ pendingReload: pending }),
}));

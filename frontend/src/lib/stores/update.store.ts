import { create } from "zustand";

export interface ElectronUpdateInfo {
  version: string;
  releaseName?: string;
  releaseNotes?: string;
  releaseDate?: string;
}

interface UpdateStoreState {
  currentVersion: string;
  availableUpdate: ElectronUpdateInfo | null;
  downloadedUpdate: ElectronUpdateInfo | null;
  popupDismissed: boolean;
  checking: boolean;
  setCurrentVersion: (v: string) => void;
  setAvailableUpdate: (info: ElectronUpdateInfo | null) => void;
  setDownloadedUpdate: (info: ElectronUpdateInfo | null) => void;
  dismissPopup: () => void;
  reopenPopup: () => void;
  setChecking: (checking: boolean) => void;
}

export const useUpdateStore = create<UpdateStoreState>((set) => ({
  currentVersion: "0.5.2",
  availableUpdate: null,
  downloadedUpdate: null,
  popupDismissed: false,
  checking: false,
  setCurrentVersion: (currentVersion) => set({ currentVersion }),
  setAvailableUpdate: (availableUpdate) =>
    set((s) => ({
      availableUpdate,
      popupDismissed: availableUpdate ? false : s.popupDismissed,
    })),
  setDownloadedUpdate: (downloadedUpdate) =>
    set((s) => ({
      downloadedUpdate,
      popupDismissed: downloadedUpdate ? false : s.popupDismissed,
    })),
  dismissPopup: () => set({ popupDismissed: true }),
  reopenPopup: () => set({ popupDismissed: false }),
  setChecking: (checking) => set({ checking }),
}));

import { create } from "zustand";

export interface ElectronUpdateInfo {
  version: string;
  releaseName?: string;
  releaseNotes?: string;
  releaseDate?: string;
}

export interface UpdateDownloadProgress {
  percent: number;
  transferred: number;
  total: number;
  bytesPerSecond: number;
}

interface UpdateStoreState {
  currentVersion: string;
  availableUpdate: ElectronUpdateInfo | null;
  downloadedUpdate: ElectronUpdateInfo | null;
  downloadProgress: UpdateDownloadProgress | null;
  isDownloading: boolean;
  popupDismissed: boolean;
  checking: boolean;
  setCurrentVersion: (v: string) => void;
  setAvailableUpdate: (info: ElectronUpdateInfo | null) => void;
  setDownloadedUpdate: (info: ElectronUpdateInfo | null) => void;
  setDownloadProgress: (progress: UpdateDownloadProgress | null) => void;
  setIsDownloading: (isDownloading: boolean) => void;
  dismissPopup: () => void;
  reopenPopup: () => void;
  setChecking: (checking: boolean) => void;
}

export const useUpdateStore = create<UpdateStoreState>((set) => ({
  currentVersion: "0.5.5",
  availableUpdate: null,
  downloadedUpdate: null,
  downloadProgress: null,
  isDownloading: false,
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
      isDownloading: false,
      popupDismissed: downloadedUpdate ? false : s.popupDismissed,
    })),
  setDownloadProgress: (downloadProgress) =>
    set({ downloadProgress, isDownloading: Boolean(downloadProgress) }),
  setIsDownloading: (isDownloading) => set({ isDownloading }),
  dismissPopup: () => set({ popupDismissed: true }),
  reopenPopup: () => set({ popupDismissed: false }),
  setChecking: (checking) => set({ checking }),
}));

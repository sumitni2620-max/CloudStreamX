import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { indexedDbZustandStorage } from "./stores/indexedDb";

export interface ICloudDrive {
  id: string;
  name: string;
  type: "gdrive" | "blomp" | "terabox" | "onedrive" | "webdav";
  accountEmail?: string;
  usedBytes: number; // e.g. 1.8 TB in bytes
  totalBytes: number; // e.g. 5 TB in bytes
  status: "connected" | "syncing" | "disconnected";
  speedProfile: string;
  lastSync: string;
}

export interface ICastMember {
  name: string;
  character: string;
  avatar?: string;
}

export interface ICloudMovie {
  id: string;
  title: string;
  tagline?: string;
  year: number;
  backdrop: string;
  poster: string;
  overview: string;
  source: "gdrive" | "blomp" | "terabox" | "onedrive" | "webdav";
  sourceLabel: string;
  resolution: "4K HDR" | "1080p 60fps" | "1080p" | "720p";
  codec?: string;
  audioFormat?: string;
  contentRating?: string;
  imdbRating?: string;
  imdbVotes?: string;
  director?: string;
  cast?: ICastMember[];
  fileSize: string;
  duration: string;
  streamUrl: string;
  progress: number; // 0 - 100
  rating?: number;
  genre?: string[];
  mediaType?: "movie" | "tv";
  seriesTitle?: string;
  season?: number;
  episode?: number;
  episodeTitle?: string;
  isAnime?: boolean;
  accountEmail?: string;
}

interface CloudStorageState {
  drives: ICloudDrive[];
  movies: ICloudMovie[];
  isScanning: boolean;
  selectedFilter: "all" | "gdrive" | "blomp" | "terabox" | "onedrive" | "webdav" | "4k";
  setSelectedFilter: (filter: "all" | "gdrive" | "blomp" | "terabox" | "onedrive" | "webdav" | "4k") => void;
  connectDrive: (type: "gdrive" | "blomp" | "terabox" | "onedrive" | "webdav", details?: Partial<ICloudDrive>) => void;
  renameDrive: (id: string, name: string) => void;
  updateDriveUsage: (typeOrId: string, usedBytes: number, totalBytes?: number) => void;
  disconnectDrive: (id: string) => void;
  syncDrive: (id: string) => Promise<void>;
  updateMovieProgress: (movieId: string, progress: number) => void;
  setMoviesForSource: (source: "gdrive" | "blomp" | "terabox" | "onedrive" | "webdav", movies: ICloudMovie[]) => void;
  removeMovie: (movieId: string) => void;
  clearAllStorage: () => void;
}

const INITIAL_DRIVES: ICloudDrive[] = [];
const INITIAL_MOVIES: ICloudMovie[] = [];

export const useCloudStorageStore = create<CloudStorageState>()(
  persist(
    (set, get) => ({
      drives: INITIAL_DRIVES,
      movies: INITIAL_MOVIES,
      isScanning: false,
      selectedFilter: "all",

      setSelectedFilter: (filter) => set({ selectedFilter: filter }),

      connectDrive: (type, details) => {
        // Support multiple accounts per provider: only merge if same provider AND same accountEmail (or no email specified)
        const existing = get().drives.find((d) =>
          d.type === type &&
          (!details?.accountEmail || !d.accountEmail || d.accountEmail.toLowerCase() === details.accountEmail.toLowerCase())
        );
        if (existing) {
          set({
            drives: get().drives.map((d) =>
              d.id === existing.id
                ? {
                    ...d,
                    name: d.name || details?.name || d.type,
                    accountEmail: details?.accountEmail || d.accountEmail,
                    usedBytes: details?.usedBytes ?? d.usedBytes,
                    totalBytes: details?.totalBytes ?? d.totalBytes,
                    status: "connected",
                    speedProfile: details?.speedProfile || d.speedProfile,
                    lastSync: "Just now",
                  }
                : d
            ),
          });
          return;
        }
        const id = `${type}-${Date.now()}`;
        const newDrive: ICloudDrive = {
          id,
          name:
            details?.name ||
            (type === "gdrive"
              ? "Google Drive"
              : type === "blomp"
              ? "Blomp Cloud Storage"
              : type === "onedrive"
              ? "Microsoft OneDrive"
              : type === "terabox"
              ? "TeraBox (Alist)"
              : "WebDAV Drive"),
          type,
          accountEmail: details?.accountEmail || "connected@cloud.user",
          usedBytes: details?.usedBytes || 0,
          totalBytes:
            details?.totalBytes ||
            (type === "gdrive"
              ? 15 * 1024 * 1024 * 1024
              : 1024 * 1024 * 1024 * 1024),
          status: "connected",
          speedProfile:
            details?.speedProfile ||
            (type === "gdrive" || type === "onedrive"
              ? "⚡ 4K Ultra HD (Unthrottled)"
              : "🎬 Smooth 1080p (Chunk Buffer)"),
          lastSync: "Just now",
        };

        set({ drives: [...get().drives, newDrive] });
      },

      renameDrive: (id, name) => {
        const trimmed = name.trim();
        if (!trimmed) return;
        set({
          drives: get().drives.map((d) =>
            d.id === id ? { ...d, name: trimmed } : d
          ),
        });
      },

      disconnectDrive: (id) => {
        const target = get().drives.find((d) => d.id === id);
        const targetType = target?.type;
        const remainingSameType = get().drives.filter((d) => d.id !== id && d.type === targetType).length;
        if (typeof window !== "undefined") {
          try {
            if (remainingSameType === 0) {
              if (!targetType || targetType === "gdrive") {
                localStorage.removeItem("cloudstreamx_folder_url");
                localStorage.removeItem("cloudstreamx_token");
                localStorage.removeItem("cloudstreamx_oauth_token");
                localStorage.removeItem("cloudstreamx_scanned_root");
                fetch("/api/rclone/disconnect", { method: "POST" }).catch(() => {});
              }
              if (targetType === "onedrive") {
                fetch("/api/onedrive/disconnect", { method: "POST" }).catch(() => {});
              }
              if (targetType === "terabox") {
                fetch("/api/terabox/disconnect", { method: "POST" }).catch(() => {});
              }
            }
            if (!targetType || targetType === "blomp") {
              if (remainingSameType > 0 && target?.accountEmail) {
                fetch(`/api/blomp/disconnect?email=${encodeURIComponent(target.accountEmail)}`, { method: "POST" }).catch(() => {});
              } else if (remainingSameType === 0) {
                fetch("/api/blomp/disconnect", { method: "POST" }).catch(() => {});
              }
            }
            window.dispatchEvent(new Event("cloudstreamx:metadata-updated"));
          } catch {}
        }
        set({
          drives: get().drives.filter((d) => d.id !== id),
          movies:
            remainingSameType === 0 && targetType
              ? get().movies.filter((m) => m.source !== targetType)
              : targetType === "blomp" && target?.accountEmail
              ? get().movies.filter(
                  (m) =>
                    m.source !== "blomp" ||
                    (!m.streamUrl?.toLowerCase().includes(target.accountEmail.toLowerCase()) &&
                      !m.id.toLowerCase().includes(target.accountEmail.toLowerCase()))
                )
              : targetType
              ? get().movies
              : [],
          isScanning: false,
        });
      },

      updateDriveUsage: (typeOrId, usedBytes, totalBytes) => {
        set((state) => ({
          drives: state.drives.map((d) => {
            if (
              d.id === typeOrId ||
              (d.accountEmail && d.accountEmail.toLowerCase() === typeOrId.toLowerCase()) ||
              d.type === typeOrId
            ) {
              return {
                ...d,
                usedBytes,
                ...(totalBytes ? { totalBytes } : {}),
                lastSync: "Just now",
              };
            }
            return d;
          }),
        }));
      },

      syncDrive: async (id) => {
        set({ isScanning: true });
        try {
          const { autoSyncDriveFolder } = await import("../services/cloudAutoSync");
          await autoSyncDriveFolder(true);
        } catch {}
        set((state) => ({
          isScanning: false,
          drives: state.drives.map((d) =>
            d.id === id ? { ...d, lastSync: "Just now" } : d
          ),
        }));
      },

      updateMovieProgress: (movieId, progress) => {
        set({
          movies: get().movies.map((m) =>
            m.id === movieId ? { ...m, progress } : m
          ),
        });
      },

      setMoviesForSource: (source, nextMovies) => {
        const otherMovies = get().movies.filter((m) => m.source !== source);
        set({ movies: [...otherMovies, ...nextMovies] });
      },

      removeMovie: (movieId) => {
        set({
          movies: get().movies.filter((m) => m.id !== movieId),
        });
      },

      clearAllStorage: () => {
        if (typeof window !== "undefined") {
          try {
            localStorage.removeItem("cloudstreamx_folder_url");
            localStorage.removeItem("cloudstreamx_token");
            localStorage.removeItem("cloudstreamx_oauth_token");
            localStorage.removeItem("cloudstreamx_scanned_root");
            localStorage.removeItem("cloudstreamx_active_video_title");
            localStorage.removeItem("cloudstreamx_active_file_id");
            localStorage.removeItem("cloudstreamx_probed_cache");
            localStorage.removeItem("cloudstreamx_hardware_settings");
            sessionStorage.clear();
            window.dispatchEvent(new Event("cloudstreamx:metadata-updated"));
          } catch {}
          fetch("/api/rclone/disconnect", { method: "POST" }).catch(() => {});
          fetch("/api/blomp/disconnect", { method: "POST" }).catch(() => {});
        }
        set({ drives: [], movies: [], isScanning: false });
      },
    }),
    {
      name: "cloudstreamx_storage_v3",
      storage: createJSONStorage(() => indexedDbZustandStorage),
    }
  )
);

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { IPluginEndpointSubtitle } from "../types/plugin.type";
import { Episode, ITmdbSerieDetails } from "../types/tmdb";
import { indexedDbZustandStorage } from "./stores/indexedDb";

export interface IWatchTogetherRoom {
  tmdbData: ITmdbSerieDetails;
  tmdbEpisodeData: Episode;
  roomId: string;
  watchLink: string;
}

interface WatchStore {
  selectedWatchLink: string | null;
  activeVideoTitle?: string | null;
  subtitles?: IPluginEndpointSubtitle[];
  room?: IWatchTogetherRoom;
}

interface WatchStoreActions {
  setSelectedWatchLink: (link: string | null, title?: string | null) => void;
  setActiveVideoTitle: (title: string | null) => void;
  setRoom: (room: IWatchTogetherRoom) => void;
  setSubtitles: (subtitles?: IPluginEndpointSubtitle[]) => void;
  clear: () => void;
  clearWatchLink: () => void;
  clearSubtitles: () => void;
}

export const useWatchStore = create(
  persist<WatchStore & WatchStoreActions>(
    (set, get) => ({
      selectedWatchLink: null,
      activeVideoTitle: null,
      setSelectedWatchLink: (link, title) =>
        set({
          selectedWatchLink: link,
          activeVideoTitle: title ? title : null,
        }),
      setActiveVideoTitle: (title) => set({ activeVideoTitle: title }),
      room: undefined,
      setRoom: (room) => set({ room }),
      clear: () =>
        set({
          selectedWatchLink: null,
          activeVideoTitle: null,
          room: undefined,
          subtitles: undefined,
        }),
      clearSubtitles: () => set({ subtitles: undefined }),
      clearWatchLink: () =>
        set({ selectedWatchLink: null, activeVideoTitle: null }),
      setSubtitles(subtitles) {
        set({
          subtitles: [...(get().subtitles || []), ...(subtitles || [])],
        });
      },
    }),
    {
      name: "watchStore",
      version: import.meta.env.__APP_VERSION__,
      storage: createJSONStorage(() => indexedDbZustandStorage),
    }
  )
);

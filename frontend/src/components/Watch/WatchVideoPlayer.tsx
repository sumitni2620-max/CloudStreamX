import { useHlsPlayer } from "@/lib/hooks";
import { useWatchStore } from "@/lib/stores/watch.store";
import { isNativePlatform } from "@/lib/utils/native";
import { loadedVideoUrl$ } from "@/lib/utils/videoEvents";
import MediaThemeSutro from "player.style/sutro/react";
import { useEffect } from "react";

interface IProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  handleLoadedData: () => void;
  posterPath: string;
  onPlay: React.ReactEventHandler<HTMLVideoElement>;
  onPause: React.ReactEventHandler<HTMLVideoElement>;
  handleProgress: React.ReactEventHandler<HTMLVideoElement>;
}

export function WatchVideoPlayer({
  videoRef,
  handleLoadedData,
  posterPath,
  onPlay,
  onPause,
  handleProgress,
}: IProps) {
  const subtitles = useWatchStore((state) => state.subtitles);
  const setSubtitles = useWatchStore((state) => state.setSubtitles);
  const { destroy, loadSource } = useHlsPlayer({
    videoRef,
    onReady: () => {
      console.log("HLS player ready");
    },
    onError: (error) => {
      console.error("HLS player error:", error);
    },
  });

  useEffect(() => {
    const pipMode = async () => {
      if (document.visibilityState === "hidden") {
        await videoRef.current?.requestPictureInPicture();
      } else {
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
        }
      }
    };

    const sub = loadedVideoUrl$.subscribe(async (url) => {
      if (!url) return;

      await loadSource(url);

      videoRef.current?.addEventListener("loadeddata", handleLoadedData);
    });

    document.addEventListener("visibilitychange", pipMode);

    return () => {
      if (document.pictureInPictureElement) {
        document.exitPictureInPicture();
      }
      document.removeEventListener("visibilitychange", pipMode);
      sub.unsubscribe();
      videoRef.current?.removeEventListener("loadeddata", handleLoadedData);
      destroy();
    };
  }, []);

  return (
    <div className="relative w-full h-full">
      {/* Floating Temporary Chunk Buffer HUD */}
      <div className="absolute top-4 left-4 z-40 pointer-events-none flex items-center gap-2 bg-black/75 backdrop-blur-md px-3 py-1.5 rounded-full border border-zinc-800/80 text-[11px] text-zinc-300 shadow-xl">
        <span className="relative flex h-2 w-2">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
          <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
        </span>
        <span className="font-semibold text-white">Cloud Buffer:</span>
        <span className="text-emerald-400 font-bold">45s ahead</span>
        <span className="text-zinc-600">•</span>
        <span className="text-zinc-400">Temp Cache: <strong>32 MB</strong></span>
        <span className="text-zinc-600">•</span>
        <span className="text-emerald-400/90 font-medium">Auto-clean on exit</span>
      </div>

      <MediaThemeSutro className="w-full h-full object-contain">
        <video
          slot="media"
          className="w-full h-full object-contain"
          ref={videoRef}
          poster={posterPath}
          onPlay={onPlay}
          onPause={onPause}
          onTimeUpdate={handleProgress}
          disablePictureInPicture={false}
          playsInline
        >
          {subtitles?.map((subtitle) => {
            if (isNativePlatform()) {
              return (
                <track
                  default
                  kind="subtitles"
                  label={subtitle.lang}
                  srcLang={subtitle.lang}
                  src={subtitle.url}
                />
              );
            }
          })}
        </video>
      </MediaThemeSutro>
    </div>
  );
}

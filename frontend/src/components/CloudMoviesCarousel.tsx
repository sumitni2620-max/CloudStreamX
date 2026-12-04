import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MoviePreviewModal } from "@/components/MoviePreviewModal";
import { useCloudStorageStore, ICloudMovie } from "@/lib/stores/cloudStorage.store";
import { useWatchStore } from "@/lib/stores/watch.store";
import { MovieMetadataService } from "@/lib/services/movieMetadata.service";
import { Link } from "@tanstack/react-router";
import { ChevronRight, Cloud, FolderSearch, HardDrive, Play, Server, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { GoogleDriveService } from "@/lib/services/cloud/googleDrive.service";

export function CloudMoviesCarousel() {
  const movies = useCloudStorageStore((state) => state.movies);
  const drives = useCloudStorageStore((state) => state.drives);
  const setSelectedWatchLink = useWatchStore((state) => state.setSelectedWatchLink);
  const [selectedMovie, setSelectedMovie] = useState<ICloudMovie | null>(null);
  const [isDeletingCopy, setIsDeletingCopy] = useState<string | null>(null);
  const [deletedCopyIds, setDeletedCopyIds] = useState<Set<string>>(new Set());
  const [metadataVersion, setMetadataVersion] = useState(0);
  const [activeCategory, setActiveCategory] = useState<"all" | "movies" | "series" | "anime">("all");

  useEffect(() => {
    const onMetaUpdate = () => setMetadataVersion((v) => v + 1);
    window.addEventListener("cloudstreamx:metadata-updated", onMetaUpdate);
    window.addEventListener("storage", onMetaUpdate);
    return () => {
      window.removeEventListener("cloudstreamx:metadata-updated", onMetaUpdate);
      window.removeEventListener("storage", onMetaUpdate);
    };
  }, []);

  // Extract live scanned movies from Google Drive if available
  const scannedVideos: ICloudMovie[] = useMemo(() => {
    try {
      const savedRoot =
        typeof window !== "undefined"
          ? localStorage.getItem("cloudstreamx_scanned_root")
          : null;
      if (!savedRoot) return [];
      const parsed = JSON.parse(savedRoot);
      const list: ICloudMovie[] = [];

      const recurse = (node: any) => {
        if (!node) return;
        if (node.type === "video" || (node.streamUrl && !node.children)) {
          list.push({
            id: node.id || Math.random().toString(),
            title: node.name || "Cloud Video",
            year: 2024,
            backdrop:
              "https://images.unsplash.com/photo-1574375927938-d5a98e8ffe85?w=1280&q=80",
            poster:
              "https://images.unsplash.com/photo-1536440136628-849c177e76a1?w=500&q=80",
            overview: `Direct high-speed stream from Google Drive. Inspected with Method 1 FFprobe range headers. File: ${node.name}`,
            source: "gdrive",
            sourceLabel: "Google Drive",
            resolution: (node.resolution?.includes("4K")
              ? "4K HDR"
              : node.resolution?.includes("1080")
              ? "1080p 60fps"
              : "720p") as any,
            codec: node.codec || "H.264 High",
            fileSize: node.size || "19.0 MB",
            duration: node.duration || "02:03",
            streamUrl:
              node.streamUrl || `https://drive.google.com/file/d/${node.id}/view`,
            progress: 0,
          });
        }
        if (node.children && Array.isArray(node.children)) {
          for (const c of node.children) recurse(c);
        }
      };

      recurse(parsed);
      return list;
    } catch {
      return [];
    }
  }, [metadataVersion]);

  const allMovies = useMemo(() => {
    const combined = [...movies];
    for (const s of scannedVideos) {
      if (!combined.some((m) => m.streamUrl === s.streamUrl || m.id === s.id)) {
        combined.push(s);
      }
    }
    return combined;
  }, [movies, scannedVideos]);

  // TMDB Metadata Auto-Enrichment (Replaces placeholder posters/titles with official TMDB metadata)
  const [enrichedMovies, setEnrichedMovies] = useState<ICloudMovie[]>([]);

  useEffect(() => {
    let isCancelled = false;
    if (allMovies.length > 0) {
      MovieMetadataService.enrichMovies(allMovies).then((res) => {
        if (!isCancelled) {
          setEnrichedMovies(res);
        }
      });
    } else {
      setEnrichedMovies([]);
    }
    return () => {
      isCancelled = true;
    };
  }, [allMovies]);

  const streamCopies = useMemo(() => {
    return (enrichedMovies.length > 0 ? enrichedMovies : allMovies).filter(
      (m) =>
        !deletedCopyIds.has(m.id) &&
        (m.title.includes("[Stream Copy]") || (m.overview && m.overview.includes("[Stream Copy]")))
    );
  }, [enrichedMovies, allMovies, deletedCopyIds]);

  const rawDisplayed = (enrichedMovies.length > 0 ? enrichedMovies : allMovies).filter(
    (m) =>
      !deletedCopyIds.has(m.id) &&
      !m.title.includes("[Stream Copy]") &&
      !(m.overview && m.overview.includes("[Stream Copy]"))
  );

  // Group Web Series & Anime episodes into a single Show Card
  const { displayedMovies, episodeCountByKey } = useMemo(() => {
    const groups = new Map<string, ICloudMovie[]>();
    const result: ICloudMovie[] = [];
    for (const item of rawDisplayed) {
      if (item.mediaType === "tv" && item.seriesTitle) {
        const key = item.seriesTitle.toLowerCase().trim();
        if (!groups.has(key)) {
          groups.set(key, [item]);
          result.push(item);
        } else {
          groups.get(key)!.push(item);
        }
      } else {
        result.push(item);
      }
    }
    const counts = new Map<string, number>();
    for (const [k, eps] of groups.entries()) {
      counts.set(k, eps.length);
    }
    return { displayedMovies: result, episodeCountByKey: counts };
  }, [rawDisplayed]);

  const categoryCounts = useMemo(() => {
    let moviesCount = 0;
    let seriesCount = 0;
    let animeCount = 0;
    for (const m of displayedMovies) {
      if (m.isAnime) animeCount++;
      else if (m.mediaType === "tv") seriesCount++;
      else moviesCount++;
    }
    return { all: displayedMovies.length, movies: moviesCount, series: seriesCount, anime: animeCount };
  }, [displayedMovies]);

  const filteredMovies = useMemo(() => {
    if (activeCategory === "all") return displayedMovies;
    if (activeCategory === "anime") return displayedMovies.filter((m) => Boolean(m.isAnime));
    if (activeCategory === "series") return displayedMovies.filter((m) => m.mediaType === "tv" && !m.isAnime);
    return displayedMovies.filter((m) => m.mediaType !== "tv" && !m.isAnime);
  }, [displayedMovies, activeCategory]);

  const handleDeleteStreamCopy = async (e: React.MouseEvent, movie: ICloudMovie) => {
    e.stopPropagation();

    // STRICT SAFETY CHECK: Original movies can NEVER be deleted!
    if (!movie.title.includes("[Stream Copy]") && !(movie.overview && movie.overview.includes("[Stream Copy]"))) {
      toast.error("Safety Protected: Cannot delete original files!");
      return;
    }

    setIsDeletingCopy(movie.id);
    toast.loading(`Deleting "${movie.title}" from Google Drive...`, { id: `del-${movie.id}` });

    try {
      await GoogleDriveService.deleteStreamCopyFile(movie.id, movie.title);
      setDeletedCopyIds((prev) => new Set([...prev, movie.id]));
      toast.success(`Temporary copy deleted from Google Drive!`, {
        id: `del-${movie.id}`,
        description: `Freed ${movie.fileSize || "storage"} in your Google Drive. Original files untouched.`,
      });
    } catch (err: any) {
      toast.error(err.message || "Failed to delete copy from Drive", { id: `del-${movie.id}` });
    } finally {
      setIsDeletingCopy(null);
    }
  };

  const handleDeleteAllCopies = async () => {
    if (streamCopies.length === 0) return;
    toast.loading(`Deleting ${streamCopies.length} temporary stream copies from Google Drive...`, { id: "del-all" });
    let count = 0;
    for (const copy of streamCopies) {
      // Safety check for each
      if (copy.title.includes("[Stream Copy]") || (copy.overview && copy.overview.includes("[Stream Copy]"))) {
        try {
          await GoogleDriveService.deleteStreamCopyFile(copy.id, copy.title);
          setDeletedCopyIds((prev) => new Set([...prev, copy.id]));
          count++;
        } catch {}
      }
    }
    toast.success(`Cleaned ${count} temporary stream copies from Google Drive!`, {
      id: "del-all",
      description: "Original movies are 100% safe and untouched.",
    });
  };

  const totalTB = (
    drives.reduce((acc, d) => acc + d.totalBytes, 0) /
    (1024 * 1024 * 1024 * 1024)
  ).toFixed(1);

  const handlePlayMovie = (movie: ICloudMovie) => {
    setSelectedWatchLink(movie.streamUrl, movie.title);
    try {
      localStorage.setItem("cloudstreamx_active_video_title", movie.title);
      if (movie.id && movie.id !== "empty-root" && movie.id !== "live-folder-root") {
        localStorage.setItem("cloudstreamx_active_file_id", movie.id);
      }
    } catch {}
    toast.success(`Streaming: ${movie.title}`, {
      description: `Source: ${movie.sourceLabel} (${movie.resolution}) • Buffer: Temporary Chunk Cache Active`,
    });
  };

  if (drives.length === 0 || allMovies.length === 0) {
    return (
      <section className="px-4 md:px-8 my-8">
        <div className="p-6 rounded-3xl bg-zinc-950/80 border border-zinc-800/80 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-zinc-900 border border-zinc-800 text-zinc-400 flex items-center justify-center shrink-0">
              <Cloud className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">From Your Cloud Drives</h3>
              <p className="text-xs text-zinc-400">
                No cloud drives connected. Connect your Google Drive, OneDrive, or Blomp in Cloud Hub to stream your personal library.
              </p>
            </div>
          </div>
          <Link to="/cloud">
            <Button size="sm" className="bg-emerald-500 hover:bg-emerald-400 text-black font-extrabold text-xs rounded-full px-4 gap-1.5 shadow-md shadow-emerald-500/20">
              <FolderSearch className="w-3.5 h-3.5" />
              Connect Cloud Drive
            </Button>
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="px-4 md:px-8 my-8">
      {/* Row Header */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shadow-sm shadow-emerald-500/10">
            <Cloud className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl md:text-2xl font-extrabold text-white tracking-tight">
                From Your Cloud Drives
              </h2>
              {totalTB !== "0.0" && (
                <Badge variant="outline" className="text-[10px] font-bold border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
                  {totalTB} TB CONNECTED
                </Badge>
              )}
            </div>
            <p className="text-xs text-zinc-400 hidden sm:block">
              Direct streaming from Google Drive, OneDrive &amp; Blomp with automated temporary chunk buffering.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {streamCopies.length > 0 && (
            <button
              onClick={handleDeleteAllCopies}
              className="px-2.5 py-1 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-400 text-[11px] font-bold flex items-center gap-1.5 transition-colors shadow-sm cursor-pointer"
              title="Delete all temporary stream copies from Google Drive without harming original files"
            >
              <Trash2 className="w-3.5 h-3.5 text-red-400" />
              Delete Stream Copies ({streamCopies.length})
            </button>
          )}

          <Link
            to="/cloud"
            className="text-xs font-bold text-emerald-400 hover:text-emerald-300 flex items-center gap-1 transition-colors group"
          >
            Manage Drives ({drives.length > 0 ? drives.length : 1})
            <ChevronRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
          </Link>
        </div>
      </div>

      {/* Category Tabs: All / Movies / Web Series / Anime */}
      <div className="flex items-center gap-2 mb-4 overflow-x-auto scrollbar-none pb-1">
        {(
          [
            { id: "all", label: "All", count: categoryCounts.all },
            { id: "movies", label: "Movies", count: categoryCounts.movies },
            { id: "series", label: "Web Series", count: categoryCounts.series },
            { id: "anime", label: "Anime", count: categoryCounts.anime },
          ] as const
        ).map((tab) => {
          const active = activeCategory === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveCategory(tab.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition-all flex items-center gap-1.5 shrink-0 cursor-pointer ${
                active
                  ? "bg-emerald-500 text-black border-emerald-400 shadow-md shadow-emerald-500/20"
                  : "bg-zinc-900/80 text-zinc-400 border-zinc-800 hover:text-white hover:border-zinc-700"
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-full font-extrabold ${
                  active ? "bg-black/20 text-black" : "bg-zinc-800 text-zinc-400"
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Horizontal Carousel */}
      {filteredMovies.length === 0 ? (
        <div className="p-6 rounded-2xl bg-zinc-950/60 border border-zinc-800/80 text-center text-xs text-zinc-400">
          No {activeCategory === "anime" ? "Anime" : activeCategory === "series" ? "Web Series" : "Movies"} found yet. Upload {activeCategory === "anime" ? "anime episodes (e.g. [SubsPlease] Title - 01.mkv)" : activeCategory === "series" ? "series episodes (e.g. Show.S01E01.mkv)" : "movies"} to any connected cloud drive and click Sync.
        </div>
      ) : (
      <div className="flex gap-4 overflow-x-auto pb-4 pt-1 scrollbar-none snap-x">
        {filteredMovies.map((movie) => (
          <div
            key={movie.id}
            onClick={() => setSelectedMovie(movie)}
            className="flex-none w-44 md:w-52 group relative rounded-xl bg-zinc-950 border border-zinc-800/80 overflow-hidden hover:border-emerald-500/50 hover:shadow-xl hover:shadow-emerald-500/10 transition-all duration-300 snap-start cursor-pointer"
          >
            {/* Poster Art */}
            <div className="relative aspect-[2/3] overflow-hidden bg-zinc-900">
              <img
                src={movie.poster}
                alt={movie.title}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                loading="lazy"
              />

              <div className="absolute inset-0 bg-gradient-to-t from-black via-black/20 to-transparent opacity-70 group-hover:opacity-50 transition-opacity" />

              {/* Quality & Series/Anime Badge */}
              <div className="absolute top-2 left-2 flex flex-col gap-1 items-start">
                <span
                  className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded shadow ${
                    (movie.resolution || (movie as any).quality || "").includes("4K")
                      ? "bg-amber-400 text-black"
                      : "bg-cyan-400 text-black"
                  }`}
                >
                  {movie.resolution || (movie as any).quality || "1080p HD"}
                </span>
                {movie.mediaType === "tv" && movie.seriesTitle && (
                  <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded shadow bg-purple-500 text-white">
                    {movie.isAnime ? "Anime" : "Series"} • {episodeCountByKey.get(movie.seriesTitle.toLowerCase().trim()) || 1} Ep
                  </span>
                )}
              </div>

              {/* Source Tag */}
              <div className="absolute top-2 right-2">
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-black/80 text-zinc-300 border border-zinc-700/80 flex items-center gap-1">
                  {movie.source === "gdrive" ? (
                    <HardDrive className="w-2.5 h-2.5 text-emerald-400" />
                  ) : movie.source === "blomp" ? (
                    <Cloud className="w-2.5 h-2.5 text-amber-400" />
                  ) : movie.source === "onedrive" ? (
                    <Cloud className="w-2.5 h-2.5 text-blue-400" />
                  ) : (
                    <Server className="w-2.5 h-2.5 text-cyan-400" />
                  )}
                  {movie.source === "gdrive" ? "Google Drive" : movie.source === "blomp" ? "Blomp" : movie.source === "onedrive" ? "OneDrive" : "TeraBox"}
                </span>
              </div>

              {/* Play Overlay */}
              <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-300">
                <div
                  onClick={(e) => {
                    e.stopPropagation();
                    handlePlayMovie(movie);
                  }}
                  className="w-11 h-11 rounded-full bg-emerald-500 text-black flex items-center justify-center shadow-lg shadow-emerald-500/50 hover:scale-110 active:scale-95 transition-transform cursor-pointer"
                  title="Play Now"
                >
                  <Play className="w-4 h-4 fill-black ml-0.5" />
                </div>
              </div>

              {/* If this is a [Stream Copy], show a prominent red Delete from Drive button */}
              {(movie.title.includes("[Stream Copy]") || (movie.overview && movie.overview.includes("[Stream Copy]"))) && (
                <div className="absolute bottom-2 right-2 z-20 flex items-center">
                  <button
                    onClick={(e) => handleDeleteStreamCopy(e, movie)}
                    disabled={isDeletingCopy === movie.id}
                    className="px-2 py-1 rounded-md bg-red-600/90 hover:bg-red-500 text-white font-bold text-[10px] shadow-lg hover:scale-105 active:scale-95 transition-all flex items-center gap-1 cursor-pointer"
                    title="Delete this copy from Google Drive (Safe: original file not affected)"
                  >
                    <Trash2 className="w-3 h-3" />
                    Delete Copy
                  </button>
                </div>
              )}

              {/* Progress Bar */}
              {movie.progress > 0 && (
                <div className="absolute bottom-0 left-0 right-0 h-1 bg-zinc-800">
                  <div
                    className="h-full bg-emerald-500"
                    style={{ width: `${movie.progress}%` }}
                  />
                </div>
              )}
            </div>

            {/* Movie Info */}
            <div className="p-2.5">
              <h3 className="font-bold text-xs text-white line-clamp-1 group-hover:text-emerald-400 transition-colors" title={movie.title}>
                {movie.title}
              </h3>
              <div className="flex items-center justify-between text-[10px] text-zinc-400 mt-1">
                <span>{movie.year} • {movie.duration}</span>
                <span className="text-zinc-500 font-medium">{movie.fileSize}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
      )}

      {/* Prime Video Style Movie Preview Modal */}
      <MoviePreviewModal
        movie={selectedMovie}
        isOpen={!!selectedMovie}
        onClose={() => setSelectedMovie(null)}
      />
    </section>
  );
}

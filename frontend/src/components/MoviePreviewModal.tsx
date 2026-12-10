import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { ICloudMovie, useCloudStorageStore } from "@/lib/stores/cloudStorage.store";
import { useWatchStore } from "@/lib/stores/watch.store";
import { MovieMetadataService } from "@/lib/services/movieMetadata.service";
import { GoogleDriveService } from "@/lib/services/cloud/googleDrive.service";
import {
  Bookmark,
  Check,
  Clapperboard,
  Clock,
  Film,
  HardDrive,
  Info,
  Maximize2,
  Play,
  Search,
  Server,
  Share2,
  Sparkles,
  Star,
  Trash2,
  Volume2,
  X,
  Zap,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

interface MoviePreviewModalProps {
  movie: ICloudMovie | null;
  isOpen: boolean;
  onClose: () => void;
  onPlayDirectly?: (movie: ICloudMovie) => void;
}

export function MoviePreviewModal({
  movie,
  isOpen,
  onClose,
  onPlayDirectly,
}: MoviePreviewModalProps) {
  const setSelectedWatchLink = useWatchStore(
    (state) => state.setSelectedWatchLink
  );
  const [isBookmarked, setIsBookmarked] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [activeMovie, setActiveMovie] = useState<ICloudMovie | null>(movie);
  const [showFixMatch, setShowFixMatch] = useState(false);
  const [fixMatchQuery, setFixMatchQuery] = useState("");
  const [fixMatchResults, setFixMatchResults] = useState<any[]>([]);
  const [isSearchingMatch, setIsSearchingMatch] = useState(false);

  useEffect(() => {
    if (movie) {
      setActiveMovie(movie);
      MovieMetadataService.enrichMovie(movie).then((res) => {
        setActiveMovie(res);
      });
    } else {
      setActiveMovie(null);
    }
  }, [movie]);

  if (!movie) return null;
  const currentMovie = activeMovie || movie;

  const handlePlay = (epOverride?: ICloudMovie | React.MouseEvent) => {
    const playTarget =
      epOverride && typeof epOverride === "object" && "streamUrl" in epOverride
        ? epOverride
        : currentMovie;
    let targetUrl = playTarget.streamUrl;
    let targetId = playTarget.id;

    if (!targetUrl || targetUrl.includes("-hero")) {
      try {
        const savedRoot = typeof window !== "undefined" ? localStorage.getItem("cloudstreamx_scanned_root") : null;
        if (savedRoot) {
          const parsed = JSON.parse(savedRoot);
          const findNode = (node: any): any => {
            if (!node) return null;
            if (node.id && node.id !== "live-folder-root" && node.id !== "empty-root") {
              if (node.name) {
                const nodeClean = MovieMetadataService.parseMovieFilename(node.name).title.toLowerCase();
                const targetClean = currentMovie.title.toLowerCase();
                if (
                  nodeClean === targetClean ||
                  node.name.toLowerCase().includes(targetClean) ||
                  targetClean.includes(nodeClean) ||
                  (/nobita|undersea\s*devil/i.test(node.name) && /nobita|undersea\s*devil/i.test(targetClean)) ||
                  (/dhurandhar/i.test(node.name) && /dhurandhar/i.test(targetClean))
                ) {
                  return node;
                }
              }
            }
            if (node.children && Array.isArray(node.children)) {
              for (const c of node.children) {
                const res = findNode(c);
                if (res) return res;
              }
            }
            return null;
          };
          const matched = findNode(parsed);
          if (matched) {
            targetId = matched.id;
            targetUrl = matched.streamUrl || `https://drive.google.com/file/d/${matched.id}/view`;
          }
        }
      } catch {}
    }

    const epTag =
      playTarget.mediaType === "tv"
        ? `S${String(playTarget.season || 1).padStart(2, "0")}E${String(playTarget.episode || 1).padStart(2, "0")}`
        : "";
    const formattedPlayTitle =
      playTarget.mediaType === "tv"
        ? `${playTarget.seriesTitle || playTarget.title} ${epTag}${playTarget.episodeTitle ? ` — ${playTarget.episodeTitle}` : ""}`
        : playTarget.title;

    const movieToPlay: ICloudMovie = {
      ...playTarget,
      id: targetId,
      streamUrl: targetUrl,
      title: formattedPlayTitle,
    };

    if (onPlayDirectly) {
      onPlayDirectly(movieToPlay);
    } else {
      setSelectedWatchLink(movieToPlay.streamUrl, formattedPlayTitle);
      try {
        localStorage.setItem("cloudstreamx_active_video_title", formattedPlayTitle);
        if (targetId && targetId !== "empty-root" && targetId !== "live-folder-root") {
          localStorage.setItem("cloudstreamx_active_file_id", targetId);
        }
      } catch {}
      onClose();
      toast.success(`Streaming: ${formattedPlayTitle}`, {
        description: `Source: ${movieToPlay.sourceLabel} • Buffer: Temporary Chunk Cache Active`,
      });
    }
  };

  const handleCopyLink = async () => {
    let copyUrl = currentMovie.streamUrl;
    try {
      const res = await fetch(`/api/resolve-stream-url?url=${encodeURIComponent(copyUrl)}&lan=1`);
      if (res.ok) {
        const data = await res.json();
        if (data?.streamUrl) copyUrl = data.streamUrl;
      }
    } catch {}
    if (copyUrl.startsWith("blomp://")) {
      const blompPath = copyUrl.slice("blomp://".length).replace(/^\/+/, "");
      copyUrl = `${window.location.origin}/api/blomp-range-proxy?path=${encodeURIComponent(blompPath)}`;
    } else if (copyUrl.startsWith("onedrive://")) {
      const odPath = copyUrl.slice("onedrive://".length).replace(/^\/+/, "");
      copyUrl = `http://127.0.0.1:8082/${odPath.split("/").map(encodeURIComponent).join("/")}`;
    } else if (copyUrl.startsWith("/")) {
      copyUrl = `${window.location.origin}${copyUrl}`;
    }
    navigator.clipboard.writeText(copyUrl);
    toast.info("VLC Link Copied (PC / Mobile / Android TV)", {
      description: `Paste into VLC → Network Stream on same Wi-Fi: ${copyUrl}`,
    });
  };

  const handleOpenFixMatch = () => {
    const parsed = MovieMetadataService.parseMovieFilename(currentMovie.title);
    setFixMatchQuery(parsed.title);
    setShowFixMatch(true);
    handleSearchFixMatch(parsed.title, parsed.year);
  };

  const handleSearchFixMatch = async (queryText: string, year?: number) => {
    if (!queryText.trim()) return;
    setIsSearchingMatch(true);
    try {
      const res = await fetch(
        `/api/tmdb/search?query=${encodeURIComponent(queryText.trim())}${year ? `&year=${year}` : ""}`,
        { headers: MovieMetadataService.getCustomTmdbHeaders() }
      );
      const data = await res.json();
      setFixMatchResults(data.results || []);
    } catch {
      setFixMatchResults([]);
    } finally {
      setIsSearchingMatch(false);
    }
  };

  const handleSelectTmdbMatch = async (match: any) => {
    const isMovie = match.media_type === "movie" || !match.media_type;
    const itemTitle = isMovie ? match.title : match.name;
    const relDate = isMovie ? match.release_date : match.first_air_date;
    const itemYear = relDate ? parseInt(relDate.slice(0, 4), 10) : currentMovie.year;

    let runtime: number | undefined;
    let genres: string[] = [];
    let contentRating = "";
    let director: string | undefined;
    let cast: { name: string; character: string; avatar?: string }[] = [];
    let voteAverage = match.vote_average ? Math.round(match.vote_average * 10) / 10 : 0;
    let voteCount = match.vote_count || 0;

    try {
      const detRes = await fetch(`/api/tmdb/details?id=${match.id}&type=${isMovie ? "movie" : "tv"}`, {
        headers: MovieMetadataService.getCustomTmdbHeaders(),
      });
      if (detRes.ok) {
        const details = await detRes.json();
        if (details.runtime) runtime = details.runtime;
        else if (details.episode_run_time?.[0]) runtime = details.episode_run_time[0];
        if (typeof details.vote_average === "number" && details.vote_average > 0) {
          voteAverage = Math.round(details.vote_average * 10) / 10;
        }
        if (typeof details.vote_count === "number" && details.vote_count > 0) {
          voteCount = details.vote_count;
        }
        if (Array.isArray(details.genres)) {
          genres = details.genres.map((g: any) => g.name);
        }
        if (isMovie && details.release_dates?.results) {
          const results = details.release_dates.results;
          const pick =
            results.find((r: any) => r.iso_3166_1 === "US") ||
            results.find((r: any) => r.iso_3166_1 === "IN") ||
            results.find((r: any) => r.iso_3166_1 === "GB") ||
            results.find((r: any) => r.release_dates?.some((d: any) => d.certification));
          const cert = pick?.release_dates?.find((d: any) => d.certification?.trim());
          if (cert) contentRating = cert.certification.trim();
        } else if (!isMovie && details.content_ratings?.results) {
          const results = details.content_ratings.results;
          const pick =
            results.find((r: any) => r.iso_3166_1 === "US") ||
            results.find((r: any) => r.rating?.trim());
          if (pick?.rating) contentRating = pick.rating.trim();
        }
        director = details.credits?.crew?.find((c: any) => c.job === "Director")?.name;
        if (Array.isArray(details.credits?.cast)) {
          cast = details.credits.cast.slice(0, 6).map((c: any) => ({
            name: c.name,
            character: c.character || "",
            avatar: c.profile_path ? `https://image.tmdb.org/t/p/w185${c.profile_path}` : undefined,
          }));
        }
      }
    } catch {}

    const finalRating = MovieMetadataService.inferAgeRating(genres, contentRating);
    const formattedDuration = runtime
      ? `${Math.floor(runtime / 60)}h ${runtime % 60}m`
      : currentMovie.duration;
    const formattedVotes = voteCount >= 1000 ? `${(voteCount / 1000).toFixed(1)}k` : `${voteCount}`;
    const cleanSourceLabel = (currentMovie.sourceLabel || "").replace(/\s*\(Temporary Metadata\)/i, "") ||
      (currentMovie.source === "blomp" ? "Blomp Cloud" : currentMovie.source === "terabox" ? "TeraBox" : "Google Drive");

    const updated: ICloudMovie = {
      ...currentMovie,
      title: itemTitle || currentMovie.title,
      poster: match.poster_path ? `https://image.tmdb.org/t/p/w500${match.poster_path}` : currentMovie.poster,
      backdrop: match.backdrop_path ? `https://image.tmdb.org/t/p/w1280${match.backdrop_path}` : currentMovie.backdrop,
      overview: match.overview || currentMovie.overview,
      year: itemYear,
      rating: voteAverage ? `${voteAverage}` : currentMovie.rating,
      voteCount: voteCount ? formattedVotes : undefined,
      genres: genres.length > 0 ? genres : undefined,
      duration: formattedDuration,
      contentRating: finalRating,
      director,
      cast: cast.length > 0 ? cast : undefined,
      sourceLabel: cleanSourceLabel,
    };

    setActiveMovie(updated);
    setShowFixMatch(false);

    // Persist updated metadata into CloudStorageStore and backend metadata cache
    const storeState = useCloudStorageStore.getState();
    const updatedMovies = storeState.movies.map((m) =>
      m.id === currentMovie.id || (currentMovie.streamUrl && m.streamUrl === currentMovie.streamUrl)
        ? updated
        : m
    );
    useCloudStorageStore.setState({ movies: updatedMovies });
    fetch("/api/cloud-metadata/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ movies: updatedMovies }),
    }).catch(() => {});
    window.dispatchEvent(new Event("cloudstreamx:metadata-updated"));

    toast.success(`Matched & saved: ${itemTitle}`);
  };

  const castList = currentMovie.cast && currentMovie.cast.length > 0
    ? currentMovie.cast
    : [
        { name: "Lead Cast", character: "Main Character" },
        { name: "Supporting Actor", character: "Key Role" },
        { name: "Featured Performer", character: "Guest Role" },
      ];

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        hideCloseButton={true}
        className="max-w-5xl w-[95vw] p-0 overflow-hidden bg-zinc-950 border border-zinc-800/80 rounded-3xl shadow-2xl text-white outline-none z-[120]"
      >
        <DialogTitle className="sr-only">{currentMovie.title} - Movie Preview</DialogTitle>

        {isPlaying ? (
          /* Live Stream Video Player View */
          <div className="relative aspect-video w-full bg-black flex flex-col justify-center">
            {/* Player Header Overlay */}
            <div className="absolute top-4 left-4 right-4 z-40 flex items-center justify-between pointer-events-none">
              <div className="flex items-center gap-2 bg-black/80 backdrop-blur-md px-3.5 py-1.5 rounded-full border border-zinc-800 text-xs text-zinc-300">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                </span>
                <span className="font-bold text-white">{currentMovie.title}</span>
                <span className="text-zinc-600">•</span>
                <span className="text-emerald-400 font-medium">45s Chunk Buffer Active</span>
              </div>

              <button
                onClick={() => setIsPlaying(false)}
                className="pointer-events-auto h-8 px-3 rounded-full bg-zinc-900/90 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-zinc-700 text-xs font-semibold transition-colors flex items-center gap-1.5"
              >
                Back to Details
              </button>
            </div>

            <video
              src={currentMovie.streamUrl}
              controls
              autoPlay
              className="w-full h-full object-contain"
            />
          </div>
        ) : (
          /* Prime Video Style Cinematic Preview Layout */
          <div className="relative overflow-hidden">
            {/* Dynamic Ambient Movie Backdrop with Multi-Layer Gradients */}
            <div className="absolute inset-0 pointer-events-none">
              <img
                src={currentMovie.backdrop}
                alt={currentMovie.title}
                className="w-full h-full object-cover scale-105 filter blur-[1px] opacity-35"
              />
              {/* Rich cinematic vignette and radial dark shading */}
              <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/85 to-zinc-950/40" />
              <div className="absolute inset-0 bg-gradient-to-r from-zinc-950 via-zinc-950/90 to-transparent" />
              <div className="absolute top-0 right-0 w-1/2 h-full bg-radial from-transparent to-zinc-950 opacity-90" />
            </div>

            {/* Close Button */}
            <button
              onClick={onClose}
              className="absolute top-4 right-4 z-30 w-9 h-9 rounded-full bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-700/80 text-zinc-400 hover:text-white flex items-center justify-center transition-all shadow-lg hover:scale-105"
            >
              <X className="w-4 h-4" />
            </button>

            {/* Modal Body Container */}
            <div className="relative z-10 p-6 md:p-8 flex flex-col md:flex-row gap-6 md:gap-8 items-start">
              
              {/* LEFT SIDE: Small Movie Poster & Technical Specs Card */}
              <div className="w-full sm:w-56 md:w-64 shrink-0 flex flex-col gap-3">
                {/* Poster Frame */}
                <div className="relative aspect-[2/3] w-full rounded-2xl overflow-hidden border border-zinc-700/60 shadow-2xl shadow-black/90 group bg-zinc-900">
                  <img
                    src={currentMovie.poster}
                    alt={currentMovie.title}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/30 pointer-events-none" />

                  {/* Resolution Ribbon */}
                  <div className="absolute top-2.5 left-2.5">
                    <span
                      className={`text-[10px] font-black px-2 py-0.5 rounded shadow-lg backdrop-blur-md uppercase tracking-wider ${
                        currentMovie.resolution?.includes("4K")
                          ? "bg-amber-400 text-black shadow-amber-500/20"
                          : "bg-cyan-400 text-black shadow-cyan-500/20"
                      }`}
                    >
                      {currentMovie.resolution}
                    </span>
                  </div>

                  {/* Cloud Drive Source Pill */}
                  <div className="absolute top-2.5 right-2.5">
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-black/80 backdrop-blur-md text-zinc-200 border border-zinc-700/80 flex items-center gap-1 shadow">
                      {currentMovie.source === "gdrive" ? (
                        <HardDrive className="w-3 h-3 text-emerald-400" />
                      ) : currentMovie.source === "blomp" ? (
                        <Server className="w-3 h-3 text-amber-400" />
                      ) : (
                        <Server className="w-3 h-3 text-cyan-400" />
                      )}
                      {currentMovie.source === "gdrive" ? "Google Drive" : currentMovie.source === "blomp" ? "Blomp" : "TeraBox"}
                    </span>
                  </div>

                  {/* Progress Bar (if in progress) */}
                  {(currentMovie.progress ?? 0) > 0 && (
                    <div className="absolute bottom-0 left-0 right-0 bg-black/80 p-2 border-t border-zinc-800">
                      <div className="flex justify-between text-[10px] text-zinc-300 font-semibold mb-1">
                        <span>Progress</span>
                        <span className="text-emerald-400">{currentMovie.progress}%</span>
                      </div>
                      <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 rounded-full"
                          style={{ width: `${currentMovie.progress}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Technical Cloud Media Specs Card */}
                <div className="p-3 rounded-2xl bg-zinc-900/70 border border-zinc-800/80 text-[11px] space-y-1.5 text-zinc-400">
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-500">File Size:</span>
                    <span className="font-bold text-white">{currentMovie.fileSize}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-500">Codec:</span>
                    <span className="font-medium text-zinc-200">{currentMovie.codec || "HEVC Main 10"}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-500">Audio:</span>
                    <span className="font-medium text-emerald-400 flex items-center gap-1">
                      <Volume2 className="w-3 h-3" />
                      {currentMovie.audioFormat || "Dolby Atmos 5.1"}
                    </span>
                  </div>
                </div>
              </div>

              {/* RIGHT SIDE: Synopsis, IMDb Rating, Cast, and Play Action */}
              <div className="flex-1 flex flex-col justify-between">
                <div>
                  {/* Director / Tagline Line */}
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400 uppercase tracking-widest mb-1.5">
                    <Clapperboard className="w-3.5 h-3.5" />
                    <span>{currentMovie.director ? `Directed by ${currentMovie.director}` : "Featured Cloud Stream"}</span>
                  </div>

                  {/* Movie Title */}
                  <h1 className="text-3xl md:text-4xl font-black text-white tracking-tight mb-2 drop-shadow-sm">
                    {currentMovie.title}
                  </h1>

                  {/* Episode Title for Web Series & Anime */}
                  {currentMovie.mediaType === "tv" && currentMovie.episodeTitle && (
                    <p className="text-xs md:text-sm font-semibold text-purple-300 mb-2">
                      S{String(currentMovie.season || 1).padStart(2, "0")}E{String(currentMovie.episode || 1).padStart(2, "0")} • {currentMovie.episodeTitle}
                    </p>
                  )}

                  {/* Tagline */}
                  {currentMovie.tagline && (
                    <p className="text-xs md:text-sm italic text-zinc-400 font-medium mb-3">
                      "{currentMovie.tagline}"
                    </p>
                  )}

                  {/* Metadata Row (Year, Rating, Maturity, Audio, Genre) */}
                  <div className="flex flex-wrap items-center gap-2 mb-4 text-xs font-semibold">
                    {/* IMDb Gold Pill */}
                    <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-500/20 border border-amber-500/40 text-amber-400">
                      <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                      <span className="font-black text-white">{currentMovie.imdbRating || currentMovie.rating || "8.5"}</span>
                      {currentMovie.imdbVotes && currentMovie.imdbVotes !== "0k" && currentMovie.imdbVotes !== "0" && (
                        <span className="text-[10px] text-amber-300/80">({currentMovie.imdbVotes})</span>
                      )}
                    </div>

                    <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700">
                      {currentMovie.year}
                    </span>

                    <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700 flex items-center gap-1">
                      <Clock className="w-3 h-3 text-zinc-400" />
                      {currentMovie.duration}
                    </span>

                    {currentMovie.contentRating && (
                      <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700">
                        {currentMovie.contentRating}
                      </span>
                    )}

                    {currentMovie.genre?.map((g) => (
                      <span
                        key={g}
                        className="px-2 py-0.5 rounded-full bg-zinc-900 text-zinc-400 border border-zinc-800 text-[11px]"
                      >
                        {g}
                      </span>
                    ))}
                  </div>

                  {/* Action Buttons Row */}
                  <div className="flex flex-wrap items-center gap-3 my-5">
                    {/* Primary Play Button */}
                    <Button
                      onClick={handlePlay}
                      size="lg"
                      className="bg-emerald-500 hover:bg-emerald-400 text-black font-extrabold px-6 py-2.5 rounded-xl shadow-lg shadow-emerald-500/30 hover:scale-[1.02] active:scale-95 transition-all flex items-center gap-2 text-sm"
                    >
                      <Play className="w-5 h-5 fill-black ml-0.5" />
                      {(currentMovie.progress ?? 0) > 0 ? `Resume (${currentMovie.progress}%)` : "Play"}
                    </Button>

                    {/* Bookmark Button */}
                    <Button
                      variant="outline"
                      onClick={() => {
                        setIsBookmarked(!isBookmarked);
                        toast(isBookmarked ? "Removed from Watchlist" : "Saved to Watchlist");
                      }}
                      className={`h-11 px-4 rounded-xl border text-xs font-bold gap-2 transition-all ${
                        isBookmarked
                          ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-400"
                          : "border-zinc-800 bg-zinc-900/80 text-zinc-300 hover:text-white hover:bg-zinc-800"
                      }`}
                    >
                      {isBookmarked ? (
                        <>
                          <Check className="w-4 h-4 text-emerald-400" />
                          In Watchlist
                        </>
                      ) : (
                        <>
                          <Bookmark className="w-4 h-4" />
                          Add to Watchlist
                        </>
                      )}
                    </Button>

                    {/* Copy Direct Cloud Link */}
                    <Button
                      variant="outline"
                      onClick={handleCopyLink}
                      title="Copy direct stream link for VLC or PotPlayer"
                      className="h-11 px-3.5 rounded-xl border-zinc-800 bg-zinc-900/80 hover:bg-zinc-800 text-zinc-300 hover:text-white text-xs font-semibold gap-1.5"
                    >
                      <Share2 className="w-4 h-4 text-zinc-400" />
                      Copy Link
                    </Button>

                    {/* Fix Match (TMDB) Button */}
                    <Button
                      variant="outline"
                      onClick={handleOpenFixMatch}
                      title="Search & Match with TMDB Database"
                      className="h-11 px-3.5 rounded-xl border-zinc-800 bg-zinc-900/80 hover:bg-zinc-800 text-zinc-300 hover:text-white text-xs font-semibold gap-1.5"
                    >
                      <Search className="w-4 h-4 text-emerald-400" />
                      Fix Match
                    </Button>

                    {/* Delete Stream Copy Button (Safe: ONLY applies to [Stream Copy] files) */}
                    {(currentMovie.title.includes("[Stream Copy]") || (currentMovie.overview && currentMovie.overview.includes("[Stream Copy]"))) && (
                      <Button
                        variant="destructive"
                        onClick={async () => {
                          // Strict safety check
                          if (!currentMovie.title.includes("[Stream Copy]") && !(currentMovie.overview && currentMovie.overview.includes("[Stream Copy]"))) {
                            toast.error("Safety Protected: Original movie files cannot be deleted!");
                            return;
                          }
                          try {
                            await GoogleDriveService.deleteStreamCopyFile(currentMovie.id, currentMovie.title);
                            toast.success("Stream copy deleted from Google Drive! Original files untouched.");
                            onClose();
                          } catch (err: any) {
                            toast.error(err.message || "Failed to delete copy");
                          }
                        }}
                        className="h-11 px-4 rounded-xl bg-red-600/90 hover:bg-red-600 text-white text-xs font-bold gap-2 shadow-md shadow-red-600/20"
                      >
                        <Trash2 className="w-4 h-4" />
                        Delete Copy from Drive ({currentMovie.fileSize || "5.24 GB"})
                      </Button>
                    )}
                  </div>

                  {/* Synopsis / Overview */}
                  <div className="space-y-1 mb-6">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                      Synopsis
                    </h3>
                    <p className="text-sm md:text-base text-zinc-200 leading-relaxed max-w-2xl font-normal">
                      {currentMovie.overview}
                    </p>
                  </div>

                  {/* Season & Episode Picker for Web Series & Anime */}
                  {(() => {
                    if (currentMovie.mediaType !== "tv" || !currentMovie.seriesTitle) return null;
                    const key = currentMovie.seriesTitle.toLowerCase().trim();
                    const episodes = useCloudStorageStore
                      .getState()
                      .movies.filter((m) => m.mediaType === "tv" && m.seriesTitle?.toLowerCase().trim() === key)
                      .sort((a, b) => ((a.season || 1) - (b.season || 1)) || ((a.episode || 1) - (b.episode || 1)));
                    if (episodes.length === 0) return null;
                    return (
                      <div className="pt-4 border-t border-zinc-800/80 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold uppercase tracking-wider text-purple-300 flex items-center gap-1.5">
                            <Film className="w-3.5 h-3.5 text-purple-400" />
                            {currentMovie.isAnime ? "Anime Episodes" : "Series Episodes"} ({episodes.length})
                          </span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-40 overflow-y-auto pr-1">
                          {episodes.map((ep, idx) => (
                            <button
                              key={ep.id}
                              onClick={() => handlePlay(ep)}
                              className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-zinc-900/80 hover:bg-emerald-500/15 border border-zinc-800 hover:border-emerald-500/40 text-left transition-all cursor-pointer group"
                            >
                              <div className="min-w-0">
                                <div className="text-[11px] font-extrabold text-white group-hover:text-emerald-400 truncate">
                                  S{String(ep.season || 1).padStart(2, "0")}E{String(ep.episode || idx + 1).padStart(2, "0")}
                                  {ep.episodeTitle ? ` • ${ep.episodeTitle}` : ""}
                                </div>
                                <div className="text-[10px] text-zinc-500 truncate">{ep.sourceLabel} • {ep.fileSize}</div>
                              </div>
                              <Play className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Prime Video X-Ray Style Cast & Crew Section */}
                  <div className="pt-4 border-t border-zinc-800/80">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                        Starring Cast
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {castList.map((actor, idx) => (
                        <div
                          key={idx}
                          className="flex items-center gap-2.5 p-2 rounded-xl bg-zinc-900/60 border border-zinc-800/60 hover:border-zinc-700 transition-colors"
                        >
                          {/* Actor Avatar Circle */}
                          <div className="w-8 h-8 rounded-full overflow-hidden bg-zinc-800 shrink-0 border border-zinc-700 flex items-center justify-center text-xs font-bold text-zinc-300">
                            {actor.avatar ? (
                              <img
                                src={actor.avatar}
                                alt={actor.name}
                                className="w-full h-full object-cover"
                                onError={(e) => {
                                  // Fallback to initials if image fails
                                  e.currentTarget.style.display = "none";
                                }}
                              />
                            ) : (
                              actor.name.charAt(0)
                            )}
                          </div>

                          <div className="overflow-hidden">
                            <p className="text-xs font-bold text-white truncate">
                              {actor.name}
                            </p>
                            <p className="text-[10px] text-zinc-400 truncate">
                              {actor.character}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

            </div>

            {/* Fix Match TMDB Modal Dialog */}
            {showFixMatch && (
              <div className="absolute inset-0 bg-black/90 backdrop-blur-md z-50 p-6 flex flex-col justify-start overflow-y-auto animate-in fade-in zoom-in-95 duration-200">
                <div className="flex items-center justify-between pb-4 border-b border-zinc-800">
                  <div className="flex items-center gap-2">
                    <Search className="w-5 h-5 text-emerald-400" />
                    <h2 className="text-lg font-bold text-white">Match with TMDB Database</h2>
                  </div>
                  <button
                    onClick={() => setShowFixMatch(false)}
                    className="p-1 rounded-full hover:bg-zinc-800 text-zinc-400 hover:text-white"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="mt-4 flex gap-2">
                  <input
                    type="text"
                    value={fixMatchQuery}
                    onChange={(e) => setFixMatchQuery(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleSearchFixMatch(fixMatchQuery)}
                    placeholder="Search movie or TV show title..."
                    className="flex-1 bg-zinc-900 border border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                  <Button
                    onClick={() => handleSearchFixMatch(fixMatchQuery)}
                    disabled={isSearchingMatch}
                    className="bg-emerald-500 hover:bg-emerald-400 text-black font-bold px-5 rounded-xl"
                  >
                    {isSearchingMatch ? "Searching..." : "Search"}
                  </Button>
                </div>

                <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {fixMatchResults.map((item) => {
                    const isMovie = item.media_type === "movie" || !item.media_type;
                    const itemTitle = isMovie ? item.title : item.name;
                    const relDate = isMovie ? item.release_date : item.first_air_date;
                    const year = relDate ? relDate.slice(0, 4) : "";
                    const poster = item.poster_path
                      ? `https://image.tmdb.org/t/p/w200${item.poster_path}`
                      : "";

                    return (
                      <div
                        key={item.id}
                        onClick={() => handleSelectTmdbMatch(item)}
                        className="flex gap-3 p-2.5 rounded-xl bg-zinc-900/80 border border-zinc-800 hover:border-emerald-500 hover:bg-zinc-850 cursor-pointer transition-all group"
                      >
                        {poster ? (
                          <img
                            src={poster}
                            alt={itemTitle}
                            className="w-14 h-20 object-cover rounded-lg shrink-0 bg-zinc-800"
                          />
                        ) : (
                          <div className="w-14 h-20 rounded-lg bg-zinc-800 shrink-0 flex items-center justify-center text-xs text-zinc-500">
                            No Art
                          </div>
                        )}
                        <div className="overflow-hidden flex flex-col justify-center">
                          <h4 className="text-sm font-bold text-white group-hover:text-emerald-400 transition-colors truncate">
                            {itemTitle}
                          </h4>
                          <span className="text-xs text-zinc-400 mt-0.5">
                            {year} • {isMovie ? "Movie" : "TV"}
                          </span>
                          {item.vote_average ? (
                            <span className="text-[11px] text-amber-400 font-semibold mt-1 flex items-center gap-1">
                              ★ {Math.round(item.vote_average * 10) / 10}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                  {!isSearchingMatch && fixMatchResults.length === 0 && (
                    <p className="text-xs text-zinc-500 py-6 text-center col-span-full">
                      No TMDB matches found. Try refining your search query above.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MoviePreviewModal } from "@/components/MoviePreviewModal";
import { ICloudMovie, useCloudStorageStore } from "@/lib/stores/cloudStorage.store";
import { getWatchProgress, WATCH_PROGRESS_EVENT } from "@/lib/utils/watchProgress";
import { useWatchStore } from "@/lib/stores/watch.store";
import { MovieMetadataService } from "@/lib/services/movieMetadata.service";
import { autoSyncDriveFolder } from "@/lib/services/cloudAutoSync";
import { Link } from "@tanstack/react-router";
import Autoplay from "embla-carousel-autoplay";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Cloud,
  HardDrive,
  Info,
  Play,
  Server,
  Sparkles,
  Star,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Carousel, CarouselContent, CarouselItem, type CarouselApi } from "./ui/carousel";

export function FeaturedCarousel() {
  const cloudMovies = useCloudStorageStore((state) => state.movies);
  const drives = useCloudStorageStore((state) => state.drives);
  const setSelectedWatchLink = useWatchStore((state) => state.setSelectedWatchLink);
  const [progressTick, setProgressTick] = useState(0);
  const [initialSlideIndex] = useState(() => Math.floor(Math.random() * 5));

  useEffect(() => {
    const onProgressUpdate = () => setProgressTick((n) => n + 1);
    window.addEventListener(WATCH_PROGRESS_EVENT, onProgressUpdate);
    return () => window.removeEventListener(WATCH_PROGRESS_EVENT, onProgressUpdate);
  }, []);

  const [api, setApi] = useState<CarouselApi>();
  const [currentSlide, setCurrentSlide] = useState(0);
  const [selectedPreviewMovie, setSelectedPreviewMovie] = useState<ICloudMovie | null>(null);
  const [enrichedHeroMovies, setEnrichedHeroMovies] = useState<ICloudMovie[]>([]);
  const [metadataVersion, setMetadataVersion] = useState(0);

  useEffect(() => {
    const onMetaUpdate = () => setMetadataVersion((v) => v + 1);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        autoSyncDriveFolder();
      }
    };
    window.addEventListener("cloudstreamx:metadata-updated", onMetaUpdate);
    window.addEventListener("storage", onMetaUpdate);
    document.addEventListener("visibilitychange", onVisibility);

    // Only auto-sync on Home mount if no cached movies exist yet; otherwise defer to 5-minute background interval
    if (useCloudStorageStore.getState().movies.length === 0) {
      autoSyncDriveFolder();
    }
    const timer = setInterval(() => autoSyncDriveFolder(), 300_000);

    return () => {
      window.removeEventListener("cloudstreamx:metadata-updated", onMetaUpdate);
      window.removeEventListener("storage", onMetaUpdate);
      document.removeEventListener("visibilitychange", onVisibility);
      clearInterval(timer);
    };
  }, []);

  // 1. Extract live scanned movies from Google Drive / TeraBox local cache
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
            year: 2025,
            backdrop:
              "https://images.unsplash.com/photo-1574375927938-d5a98e8ffe85?w=1280&q=80",
            poster:
              "https://images.unsplash.com/photo-1536440136628-849c177e76a1?w=500&q=80",
            overview: `Direct high-bitrate stream from Google Drive. Inspected with FFprobe range headers. File: ${node.name}`,
            source: "gdrive",
            sourceLabel: "Google Drive",
            resolution: (node.resolution?.includes("4K")
              ? "4K HDR"
              : node.resolution?.includes("1080")
              ? "1080p FHD"
              : "720p HD") as any,
            codec: node.codec || "HEVC Main 10",
            fileSize: node.size || "1.45 GB",
            duration: node.duration || "02:03:00",
            streamUrl:
              node.streamUrl || `https://drive.google.com/file/d/${node.id}/view`,
            progress: 0,
            rating: "8.5",
            imdbRating: "8.5",
            imdbVotes: "1.2M",
            contentRating: "16+",
            genre: ["Action", "Thriller"],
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

  const hasConnectedMedia = (drives.length > 0 && scannedVideos.length > 0) || cloudMovies.length > 0;

  // 2. Default high-octane featured cinema titles if no cloud storage files are connected yet
  const defaultFallbackMovies: ICloudMovie[] = useMemo(
    () => [
      {
        id: "dhurandhar-hero",
        title: "Dhurandhar",
        year: 2025,
        backdrop: "https://image.tmdb.org/t/p/w1280/snYOXem8pUGOffnLbbGq4aB1pg4.jpg",
        poster: "https://image.tmdb.org/t/p/w500/5XljKEfNpuxk5NXoT8U4O9tMvsy.jpg",
        overview:
          "In the early 2000s, an undercover operative infiltrates Karachi's underworld, breaking into its inner circle to dismantle a violent nexus from within.",
        source: "gdrive",
        sourceLabel: "Featured Cinema Preview",
        resolution: "4K HDR",
        codec: "HEVC Main 10",
        fileSize: "1.45 GB",
        duration: "206m",
        rating: "8.5",
        imdbRating: "8.5",
        imdbVotes: "1.2M",
        contentRating: "16+",
        genre: ["Action", "Crime", "Thriller"],
        streamUrl: "",
        progress: 0,
      },
      {
        id: "nobita-hero",
        title: "Doraemon: New Nobita and the Castle of the Undersea Devil",
        year: 2026,
        backdrop: "https://image.tmdb.org/t/p/w1280/pxd9rc03EMMln3tVFdfd427Fpsi.jpg",
        poster: "https://image.tmdb.org/t/p/w500/gdllrWFb9ffvGkCDQAflrdnTaAg.jpg",
        overview:
          "Nobita and his companions embark on a summer camping voyage deep within the Pacific Ocean abyss, encountering the enigmatic underwater civilization of Mu.",
        source: "gdrive",
        sourceLabel: "Featured Cinema Preview",
        resolution: "1080p FHD",
        codec: "x265 10bit HQ",
        fileSize: "5.24 GB",
        duration: "102m",
        rating: "8.2",
        imdbRating: "8.2",
        imdbVotes: "450K",
        contentRating: "U",
        genre: ["Animation", "Adventure", "Sci-Fi"],
        streamUrl: "",
        progress: 0,
      },
      {
        id: "tokyo-revengers-hero",
        title: "Tokyo Revengers",
        year: 2024,
        backdrop: "https://image.tmdb.org/t/p/w1280/zYIFOocMfsKAEysBjhZ8akfXFdB.jpg",
        poster: "https://image.tmdb.org/t/p/w500/arB3L9pZZBSzUPSC8BEv8c3X0bF.jpg",
        overview:
          "Takemichi Hanagaki's life is at an all-time low. When he discovers that the only girlfriend he ever had was murdered by the Tokyo Manji Gang, he is propelled twelve years into the past.",
        source: "gdrive",
        sourceLabel: "Featured Cinema Preview",
        resolution: "1080p FHD",
        codec: "H.264 High",
        fileSize: "1.20 GB",
        duration: "24m",
        rating: "8.3",
        imdbRating: "8.3",
        imdbVotes: "320K",
        contentRating: "TV-14",
        genre: ["Action", "Drama", "Anime"],
        streamUrl: "",
        progress: 0,
      },
    ],
    []
  );

  // 3. Combine real cloud & scanned movies only (show 5-slide feature showcase when empty or disconnected)
  const combinedMovies = useMemo(() => {
    const list: ICloudMovie[] = [...cloudMovies];
    for (const s of scannedVideos) {
      if (!list.some((m) => m.streamUrl === s.streamUrl || m.id === s.id)) {
        list.push(s);
      }
    }
    return list;
  }, [cloudMovies, scannedVideos]);

  // 4. Enrich with official TMDB posters, high-res backdrops, ratings, and synopses
  useEffect(() => {
    let isCancelled = false;
    if (combinedMovies.length === 0) {
      setEnrichedHeroMovies([]);
      return;
    }
    MovieMetadataService.enrichMovies(combinedMovies).then((enriched) => {
      if (!isCancelled) {
        setEnrichedHeroMovies(enriched);
      }
    });
  return () => {
      isCancelled = true;
    };
  }, [combinedMovies]);

  const rawHeroMovies = combinedMovies.length === 0 ? [] : (enrichedHeroMovies.length > 0 ? enrichedHeroMovies : combinedMovies);
  const heroMovies = useMemo(() => {
    const getScore = (m: ICloudMovie) => Number(m.imdbRating || m.rating || 0);
    const sorted = [...rawHeroMovies].sort((a, b) => getScore(b) - getScore(a));

    const getCategory = (m: ICloudMovie): "anime" | "series" | "movie" => {
      const genres = (m.genre || []).map((g) => g.toLowerCase());
      const text = `${m.title || ""} ${m.sourceLabel || ""}`.toLowerCase();
      if (
        genres.some((g) => g === "anime" || g === "animation") ||
        /\b(anime|doraemon|nobita|tokyo revengers|one piece|naruto|bleach|jujutsu|demon slayer|dragon ball|attack on titan|solo leveling|chainsaw man|fool night)\b/i.test(text)
      ) {
        return "anime";
      }
      if (
        /\b(web\s*series|series|season\s*\d+|s\d{1,2}e\d{1,3}|ep\s*\d+|episode)\b/i.test(text)
      ) {
        return "series";
      }
      return "movie";
    };

    const getBaseKey = (m: ICloudMovie) =>
      (m.title || m.id || "")
        .toLowerCase()
        .replace(/\b(season\s*\d+|s\d{1,2}e\d{1,3}|ep\s*\d+|episode\s*\d+)\b.*$/i, "")
        .replace(/[^a-z0-9]+/g, " ")
        .trim();

    // Deduplicate same show/anime episodes so each title appears at most once
    const uniqueSorted: ICloudMovie[] = [];
    const seenKeys = new Set<string>();
    for (const m of sorted) {
      const key = getBaseKey(m) || m.id;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      uniqueSorted.push(m);
    }

    const movies = uniqueSorted.filter((m) => getCategory(m) === "movie");
    const series = uniqueSorted.filter((m) => getCategory(m) === "series");
    const anime = uniqueSorted.filter((m) => getCategory(m) === "anime");

    const selected: ICloudMovie[] = [];
    const pickedIds = new Set<string>();
    const addPick = (item?: ICloudMovie) => {
      if (!item || pickedIds.has(item.id) || selected.length >= 5) return false;
      pickedIds.add(item.id);
      selected.push(item);
      return true;
    };

    // 1. Guarantee top-rated pick from each available category (Movie, Web Series, Anime)
    addPick(movies[0]);
    addPick(series[0]);
    addPick(anime[0]);

    // 2. Fill remaining slots up to 5 by highest IMDb rating (capping anime & series at 2 when movies exist)
    const remaining = uniqueSorted.filter((m) => !pickedIds.has(m.id));
    let animeCount = selected.filter((m) => getCategory(m) === "anime").length;
    let seriesCount = selected.filter((m) => getCategory(m) === "series").length;

    for (const m of remaining) {
      if (selected.length >= 5) break;
      const cat = getCategory(m);
      if (cat === "anime" && animeCount >= 2 && movies.length + series.length >= 3) continue;
      if (cat === "series" && seriesCount >= 2 && movies.length + anime.length >= 3) continue;
      if (addPick(m)) {
        if (cat === "anime") animeCount++;
        if (cat === "series") seriesCount++;
      }
    }

    // Fallback: if still < 5 and more unique items exist, fill with top-rated remaining
    for (const m of remaining) {
      if (selected.length >= 5) break;
      addPick(m);
    }

    return selected.sort((a, b) => getScore(b) - getScore(a));
  }, [rawHeroMovies]);

  // 5. Track current slide for indicators & dots
  useEffect(() => {
    if (!api) return;
    const onSelect = () => {
      setCurrentSlide(api.selectedScrollSnap());
    };
    api.on("select", onSelect);
  return () => {
      api.off("select", onSelect);
    };
  }, [api]);

  const handlePlayMovie = (movie: ICloudMovie) => {
    if (!hasConnectedMedia) {
      toast.info("Cloud Drive Disconnected", {
        description: "Connect your Google Drive or TeraBox in Cloud Hub to stream personal cloud media.",
      });
      setSelectedPreviewMovie(movie);
      return;
    }

    let targetUrl = movie.streamUrl;
    let targetId = movie.id;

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
                const targetClean = movie.title.toLowerCase();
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

    if (targetUrl && !targetUrl.includes("-hero")) {
      const epTag =
        movie.mediaType === "tv"
          ? `S${String(movie.season || 1).padStart(2, "0")}E${String(movie.episode || 1).padStart(2, "0")}`
          : "";
      const playTitle =
        movie.mediaType === "tv"
          ? `${movie.seriesTitle || movie.title} ${epTag}${movie.episodeTitle ? ` — ${movie.episodeTitle}` : ""}`
          : movie.title;
      setSelectedWatchLink(targetUrl, playTitle);
      try {
        localStorage.setItem("cloudstreamx_active_video_title", playTitle);
        if (targetId && targetId !== "empty-root" && targetId !== "live-folder-root") {
          localStorage.setItem("cloudstreamx_active_file_id", targetId);
        }
      } catch {}
      toast.success(`Streaming: ${playTitle}`, {
        description: `Source: ${movie.sourceLabel} • Buffer: Temporary Progressive Chunk Active`,
      });
    } else {
      setSelectedPreviewMovie(movie);
    }
  };

  const autoplayPlugin = useRef(
    Autoplay({
      delay: 3000, // 3 seconds per slide
      stopOnInteraction: false,
      stopOnMouseEnter: true, // Pauses so the user can read the synopsis comfortably
    })
  );

  const featureSlides = useMemo(
    () => [
      {
        badge: "ZERO HOME SERVER REQUIRED",
        title: "Stream 4K HDR Directly From Your Cloud",
        subtitle:
          "Connect your personal cloud storage and stream 4K HDR & 10-bit HEVC movies directly in CloudStreamX with zero home server setup.",
        highlights: ["Personal Cloud Sync", "4K HDR & HEVC", "Zero Disk Waste"],
        gradient: "from-emerald-950/60 via-zinc-950 to-black",
        accent: "text-emerald-400",
        pillBorder: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300",
      },
      {
        badge: "ADAPTIVE BUFFER & RESUME",
        title: "Smart Timeline Resume & Smooth Scrubbing",
        subtitle:
          "Automatically saves your exact playback position and lets you resume right where you left off—plus 1-click VLC handoff for heavy MKV files.",
        highlights: ["Auto Timeline Resume", "Progress % Tracking", "1-Click VLC Handoff"],
        gradient: "from-cyan-950/60 via-zinc-950 to-black",
        accent: "text-cyan-400",
        pillBorder: "border-cyan-500/30 bg-cyan-500/15 text-cyan-300",
      },
      {
        badge: "SINGLE-GPU HARDWARE ACCELERATION",
        title: "Silky Smooth Playback Without CPU Spikes",
        subtitle:
          "D3D11VA hardware decode + AMD AMF GPU encoding with TCP backpressure pacing keeps CPU usage low and frame delivery rock solid.",
        highlights: ["D3D11VA + H264 AMF", "TCP Backpressure", "Zero Orphan Processes"],
        gradient: "from-amber-950/50 via-zinc-950 to-black",
        accent: "text-amber-400",
        pillBorder: "border-amber-500/30 bg-amber-500/15 text-amber-300",
      },
      {
        badge: "SMART TMDB AUTO-ENRICHMENT",
        title: "Automatic Posters, Cast, Ratings & Backdrops",
        subtitle:
          "Add your TMDB API Key & Read Access Token to auto-match raw filenames via smart search—with clean temporary local metadata if unmatched.",
        highlights: ["Smart Filename Parser", "Auto Background Sync", "1-Click Fix Match"],
        gradient: "from-purple-950/50 via-zinc-950 to-black",
        accent: "text-purple-400",
        pillBorder: "border-purple-500/30 bg-purple-500/15 text-purple-300",
      },
      {
        badge: "100% PRIVATE & LOCAL-FIRST",
        title: "Your Credentials Never Leave Your Machine",
        subtitle:
          "Use your own personal Google Cloud OAuth Client ID & Secret, auto-hide TMDB keys, and wipe all tokens, caches & metadata anytime in 1 click.",
        highlights: ["Private OAuth Quota", "Hidden TMDB Keys", "1-Click Full Purge"],
        gradient: "from-rose-950/50 via-zinc-950 to-black",
        accent: "text-rose-400",
        pillBorder: "border-rose-500/30 bg-rose-500/15 text-rose-300",
      },
    ],
    []
  );

  if (heroMovies.length === 0) {
    return (
      <section className="relative w-full overflow-hidden bg-black border-b border-zinc-900 group">
        <Carousel
          setApi={setApi}
          opts={{ loop: true, align: "start" }}
          plugins={[autoplayPlugin.current]}
          className="w-full"
        >
          <CarouselContent className="-ml-0">
            {featureSlides.map((slide, idx) => (
              <CarouselItem key={idx} className="pl-0 basis-full">
                <div className={`relative min-h-[420px] md:min-h-[480px] w-full flex items-center bg-gradient-to-br ${slide.gradient}`}>
                  <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(16,185,129,0.14),transparent_55%)] pointer-events-none" />
                  <div className="w-full max-w-7xl mx-auto relative z-10 px-6 md:px-12 py-14 flex flex-col md:flex-row items-start md:items-center justify-between gap-8">
                    <div className="max-w-2xl space-y-4">
                      <div className="flex items-center gap-2">
                        <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border font-extrabold text-[11px] ${slide.pillBorder}`}>
                          <Sparkles className="w-3.5 h-3.5" />
                          {slide.badge}
                        </span>
                        <span className="text-xs font-bold text-zinc-500">
                          {idx + 1} / {featureSlides.length}
                        </span>
                      </div>

                      <h1 className="text-3xl md:text-5xl font-black text-white tracking-tight leading-tight">
                        {slide.title}
                      </h1>

                      <p className="text-sm md:text-base text-zinc-300 leading-relaxed max-w-xl">
                        {slide.subtitle}
                      </p>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {slide.highlights.map((h) => (
                          <span
                            key={h}
                            className="px-2.5 py-1 rounded-md bg-zinc-900/90 border border-zinc-800 text-zinc-300 text-xs font-semibold"
                          >
                            {h}
                          </span>
                        ))}
                      </div>

                      <div className="pt-3 flex flex-wrap items-center gap-3">
                        <Link to="/cloud">
                          <Button
                            size="lg"
                            className="bg-emerald-500 hover:bg-emerald-400 text-black font-extrabold px-6 py-2.5 rounded-xl shadow-xl shadow-emerald-500/25 gap-2 text-sm"
                          >
                            <Cloud className="w-4 h-4" />
                            {drives.length > 0 ? "Scan Cloud Folder" : "Connect Cloud Drive"}
                          </Button>
                        </Link>
                      </div>
                    </div>
                  </div>
                </div>
              </CarouselItem>
            ))}
          </CarouselContent>

          <button
            onClick={() => api?.scrollPrev()}
            className="hidden md:flex absolute left-4 top-1/2 -translate-y-1/2 z-30 w-10 h-10 rounded-full bg-black/50 hover:bg-black/80 border border-zinc-700/60 text-white items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity backdrop-blur-md"
            title="Previous Feature"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            onClick={() => api?.scrollNext()}
            className="hidden md:flex absolute right-4 top-1/2 -translate-y-1/2 z-30 w-10 h-10 rounded-full bg-black/50 hover:bg-black/80 border border-zinc-700/60 text-white items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity backdrop-blur-md"
            title="Next Feature"
          >
            <ChevronRight className="w-5 h-5" />
          </button>

          <div className="absolute bottom-5 right-6 md:right-12 z-30 flex items-center gap-2">
            {featureSlides.map((_, i) => (
              <button
                key={i}
                onClick={() => api?.scrollTo(i)}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  currentSlide === i
                    ? "w-7 bg-emerald-400 shadow-sm shadow-emerald-400/50"
                    : "w-2 bg-zinc-600 hover:bg-zinc-400"
                }`}
                aria-label={`Go to feature slide ${i + 1}`}
              />
            ))}
          </div>
        </Carousel>
      </section>
    );
  }

  return (
    <>
      <section className="relative w-full overflow-hidden bg-black border-b border-zinc-900 group">
        <Carousel
          setApi={setApi}
          opts={{
            loop: true,
            align: "start",
            startIndex: heroMovies.length > 0 ? initialSlideIndex % heroMovies.length : 0,
          }}
          plugins={[autoplayPlugin.current]}
          className="w-full"
        >
          <CarouselContent className="-ml-0">
            {heroMovies.slice(0, 5).map((movie, index) => (
              <CarouselItem key={movie.id || index} className="pl-0 basis-full">
                <div className="relative min-h-[480px] md:min-h-[560px] lg:h-[calc(100vh-28vh)] max-h-[700px] w-full overflow-hidden flex items-center">
                  
                  {/* High-Resolution Ambient Dynamic Backdrop */}
                  <div className="absolute inset-0 pointer-events-none">
                    <img
                      src={movie.backdrop || movie.poster}
                      alt={movie.title}
                      className="w-full h-full object-cover object-top scale-105 filter brightness-75 transition-transform duration-1000 ease-out"
                    />

                    {/* Prime Video / Netflix style multi-layered vignette */}
                    <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/75 to-zinc-950/25" />
                    <div className="absolute inset-0 bg-gradient-to-r from-zinc-950 via-zinc-950/90 to-transparent w-full md:w-3/4" />
                    <div className="absolute top-0 right-0 w-1/3 h-full bg-gradient-to-l from-zinc-950/60 to-transparent hidden md:block" />
                    <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(16,185,129,0.12),transparent_60%)]" />
                  </div>

                  {/* Hero Slide Content Container */}
                  <div className="w-full max-w-7xl mx-auto relative z-10 px-6 md:px-12 py-12 flex items-center justify-between gap-8">
                    
                    {/* Left: Metadata, Title, Synopsis, and Actions */}
                    <div className="max-w-2xl space-y-4">
                      
                      {/* Top Badges Row */}
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {hasConnectedMedia ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 font-bold text-[11px] shadow-sm">
                            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                            CloudStreamX Cinema Active
                          </span>
                        ) : (
                          <Link to="/cloud">
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-900 border border-zinc-700/80 hover:border-emerald-500/50 text-zinc-400 hover:text-emerald-400 font-semibold text-[11px] transition-colors shadow-sm cursor-pointer">
                              <span className="w-2 h-2 rounded-full bg-zinc-600" />
                              Cloud Drive Disconnected • Click to Connect
                            </span>
                          </Link>
                        )}

                        <span className="px-2.5 py-1 rounded-full bg-black/60 backdrop-blur-md border border-zinc-700/80 text-zinc-300 font-semibold text-[11px] flex items-center gap-1">
                          {hasConnectedMedia && movie.source === "gdrive" ? (
                            <HardDrive className="w-3 h-3 text-emerald-400" />
                          ) : hasConnectedMedia && movie.source === "blomp" ? (
                            <Cloud className="w-3 h-3 text-amber-400" />
                          ) : (
                            <Server className="w-3 h-3 text-cyan-400" />
                          )}
                          {hasConnectedMedia
                            ? movie.source === "blomp"
                              ? "Blomp Cloud"
                              : movie.source === "gdrive"
                              ? "Google Drive"
                              : movie.sourceLabel || "Cloud Drive"
                            : "Cinema Library Preview"}
                        </span>

                        <span
                          className={`px-2.5 py-0.5 rounded text-[10px] font-black uppercase tracking-wider ${
                            movie.resolution?.includes("4K")
                              ? "bg-amber-400 text-black shadow-amber-500/20"
                              : "bg-cyan-400 text-black shadow-cyan-500/20"
                          }`}
                        >
                          {movie.resolution || "1080p FHD"}
                        </span>
                      </div>

                      {/* Main Movie Title */}
                      <h1 className="text-3xl sm:text-5xl md:text-6xl font-black text-white tracking-tight leading-none drop-shadow-lg line-clamp-2">
                        {movie.title}
                      </h1>

                      {movie.mediaType === "tv" && movie.episodeTitle && (
                        <div className="text-xs sm:text-sm font-bold text-purple-300 tracking-wide">
                          S{String(movie.season || 1).padStart(2, "0")}E{String(movie.episode || 1).padStart(2, "0")} • {movie.episodeTitle}
                        </div>
                      )}

                      {/* Ratings & Technical Specs Row */}
                      <div className="flex flex-wrap items-center gap-2.5 text-xs font-semibold pt-1">
                        {/* Gold IMDb / TMDB Rating Pill */}
                        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-500/20 border border-amber-500/40 text-amber-400 shadow-sm">
                          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                          <span className="font-black text-white text-xs">
                            {movie.imdbRating || movie.rating || "8.5"}
                          </span>
                          {movie.imdbVotes && movie.imdbVotes !== "0k" && movie.imdbVotes !== "0" && (
                            <span className="text-[10px] text-amber-300/80">
                              ({movie.imdbVotes})
                            </span>
                          )}
                        </div>

                        <span className="px-2.5 py-1 rounded-md bg-zinc-900/90 border border-zinc-800 text-zinc-300">
                          {movie.year || 2025}
                        </span>

                        <span className="px-2.5 py-1 rounded-md bg-zinc-900/90 border border-zinc-800 text-zinc-300 flex items-center gap-1">
                          <Clock className="w-3 h-3 text-zinc-400" />
                          {movie.duration || "2h 15m"}
                        </span>

                        {movie.contentRating && (
                          <span className="px-2.5 py-1 rounded-md bg-zinc-900/90 border border-zinc-800 text-zinc-400">
                            {movie.contentRating}
                          </span>
                        )}

                        {(Array.isArray(movie.genre)
                          ? movie.genre
                          : typeof movie.genre === "string" && movie.genre
                            ? [movie.genre]
                            : []
                        )
                          .slice(0, 3)
                          .map((g) => (
                          <span
                            key={g}
                            className="hidden sm:inline-block px-2.5 py-1 rounded-full bg-zinc-900/80 text-zinc-400 border border-zinc-800 text-[11px]"
                          >
                            {g}
                          </span>
                        ))}
                      </div>

                      {/* Real Synopsis / Overview (Clamped to 3 lines) */}
                      <p className="text-zinc-300 text-sm md:text-base leading-relaxed line-clamp-3 md:line-clamp-4 max-w-2xl font-normal drop-shadow">
                        {movie.overview ||
                          "Direct high-bitrate streaming from Google Drive with zero-disk RAM caching, HTTP 206 progressive chunks, and hardware accelerated decoding."}
                      </p>

                      {/* Action Buttons Row */}
                      <div className="pt-3 flex flex-wrap items-center gap-3">
                        {(() => {
                          void progressTick;
                          const wp = getWatchProgress([
                            movie.streamUrl,
                            ...(movie.episodes?.map((ep: any) => ep.streamUrl) || []),
                            movie.id,
                            movie.title,
                          ]);
                          return (
                            <Button
                              onClick={() => handlePlayMovie(movie)}
                              size="lg"
                              className="relative overflow-hidden bg-emerald-500 hover:bg-emerald-400 text-black font-extrabold px-6 py-2.5 rounded-xl shadow-xl shadow-emerald-500/25 hover:scale-[1.03] active:scale-95 transition-all flex items-center gap-2 text-sm"
                            >
                              <Play className="w-5 h-5 fill-black ml-0.5" />
                              {wp && wp.percent > 0 ? `Resume (${wp.percent}% watched)` : "Play"}
                              {wp && wp.percent > 0 && (
                                <span
                                  className="absolute bottom-0 left-0 h-1 bg-black/40 transition-all"
                                  style={{ width: `${wp.percent}%` }}
                                />
                              )}
                            </Button>
                          );
                        })()}

                        <Button
                          onClick={() => setSelectedPreviewMovie(movie)}
                          variant="outline"
                          size="lg"
                          className="h-11 px-5 rounded-xl border-zinc-700/80 bg-zinc-900/80 hover:bg-zinc-800 text-white font-bold text-xs gap-2 backdrop-blur-md transition-all hover:scale-[1.02]"
                        >
                          <Info className="w-4 h-4 text-emerald-400" />
                          Details & Cast
                        </Button>

                        <Link to="/cloud">
                          <Button
                            variant="ghost"
                            className="h-11 px-4 text-zinc-400 hover:text-white text-xs font-semibold gap-1 hover:bg-zinc-900/60 rounded-xl"
                          >
                            Cloud Drives
                            <ChevronRight className="w-3.5 h-3.5" />
                          </Button>
                        </Link>
                      </div>

                    </div>

                    {/* Right Side: Floating Cinematic Poster Showcase (Desktop) */}
                    <div
                      onClick={() => setSelectedPreviewMovie(movie)}
                      className="hidden lg:flex flex-col items-center shrink-0 cursor-pointer group/poster"
                    >
                      <div className="relative aspect-[2/3] w-52 xl:w-56 rounded-2xl overflow-hidden border border-zinc-700/80 shadow-2xl shadow-black/90 group-hover/poster:scale-105 group-hover/poster:border-emerald-500/60 transition-all duration-300 bg-zinc-900">
                        <img
                          src={movie.poster}
                          alt={movie.title}
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-0 group-hover/poster:opacity-100 transition-opacity flex items-end p-4 justify-center">
                          <span className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5" />
                            View Synopsis
                          </span>
                        </div>
                      </div>
                    </div>

                  </div>

                </div>
              </CarouselItem>
            ))}
          </CarouselContent>
        </Carousel>

        {/* 5-Second Auto-Slide Indicator Bars & Controls at the Bottom */}
        <div className="absolute bottom-5 right-6 md:right-12 z-20 flex items-center gap-2">
          {heroMovies.slice(0, 5).map((_, idx) => (
            <button
              key={idx}
              onClick={() => api?.scrollTo(idx)}
              className={`h-1.5 rounded-full transition-all duration-500 ${
                currentSlide === idx
                  ? "w-8 bg-emerald-400 shadow-lg shadow-emerald-500/50"
                  : "w-2 bg-zinc-700 hover:bg-zinc-500"
              }`}
              title={`Go to slide ${idx + 1}`}
            />
          ))}
          <span className="text-[11px] font-mono text-zinc-500 ml-2 hidden sm:inline">
            3s Autoplay
          </span>
        </div>
      </section>

      {/* Movie Preview & Cast Modal (Same as cards) */}
      {selectedPreviewMovie && (
        <MoviePreviewModal
          movie={selectedPreviewMovie}
          isOpen={!!selectedPreviewMovie}
          onClose={() => setSelectedPreviewMovie(null)}
          onPlayDirectly={(m) => {
            setSelectedPreviewMovie(null);
            handlePlayMovie(m);
          }}
        />
      )}
    </>
  );
}

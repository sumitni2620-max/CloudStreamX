import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MoviePreviewModal } from "@/components/MoviePreviewModal";
import { ConnectCloudModal } from "@/components/ConnectCloudModal";
import { CloudFolderBrowserModal } from "@/components/CloudFolderBrowserModal";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  ICloudDrive,
  ICloudMovie,
  useCloudStorageStore,
} from "@/lib/stores/cloudStorage.store";
import { useWatchStore } from "@/lib/stores/watch.store";
import { MovieMetadataService } from "@/lib/services/movieMetadata.service";
import { autoSyncDriveFolder } from "@/lib/services/cloudAutoSync";
import { GoogleDriveService } from "@/lib/services/cloud/googleDrive.service";
import { createFileRoute } from "@tanstack/react-router";
import {
  Check,
  CheckCircle2,
  Cloud,
  Film,
  FolderOpen,
  FolderSync,
  HardDrive,
  Info,
  Layers,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
  Tv,
  X,
  Zap,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/cloud")({
  component: CloudStorageHub,
});

function CloudStorageHub() {
  const {
    drives,
    movies,
    isScanning,
    selectedFilter,
    setSelectedFilter,
    connectDrive,
    renameDrive,
    disconnectDrive,
    syncDrive,
  } = useCloudStorageStore();

  const setSelectedWatchLink = useWatchStore(
    (state) => state.setSelectedWatchLink
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState<"drives">("drives");
  const [isAddDriveOpen, setIsAddDriveOpen] = useState(false);
  const [isFolderBrowserOpen, setIsFolderBrowserOpen] = useState(false);
  const [folderBrowserDriveKey, setFolderBrowserDriveKey] = useState("gdrive");
  const [editingDriveId, setEditingDriveId] = useState<string | null>(null);
  const [editingDriveName, setEditingDriveName] = useState("");
  const [selectedMovie, setSelectedMovie] = useState<ICloudMovie | null>(null);
  const [isTmdbModalOpen, setIsTmdbModalOpen] = useState(false);
  const [tmdbApiKeyInput, setTmdbApiKeyInput] = useState(() => {
    try { return localStorage.getItem("cloudstreamx_tmdb_api_key") || ""; } catch { return ""; }
  });
  const [tmdbAccessTokenInput, setTmdbAccessTokenInput] = useState(() => {
    try { return localStorage.getItem("cloudstreamx_tmdb_access_token") || ""; } catch { return ""; }
  });
  const [tmdbSaved, setTmdbSaved] = useState(() => {
    try {
      return Boolean(
        (localStorage.getItem("cloudstreamx_tmdb_api_key") || "").trim() ||
        (localStorage.getItem("cloudstreamx_tmdb_access_token") || "").trim()
      );
    } catch {
      return false;
    }
  });
  const [showTmdbInfo, setShowTmdbInfo] = useState(false);
  const [isSavingTmdb, setIsSavingTmdb] = useState(false);

  useEffect(() => {
    fetch("/api/tmdb/config")
      .then((r) => r.json())
      .then((t) => {
        if (t.hasCustomTmdb) setTmdbSaved(true);
      })
      .catch(() => {});
  }, []);

  const handleSaveTmdbConfig = async () => {
    const cleanKey = tmdbApiKeyInput.trim();
    const cleanToken = tmdbAccessTokenInput.trim();
    if (!cleanKey && !cleanToken) {
      toast.error("Please enter a TMDB API Key or Access Token first");
      return;
    }
    setIsSavingTmdb(true);
    try {
      const res = await fetch("/api/tmdb/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: cleanKey, accessToken: cleanToken }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Invalid TMDB API Key or Access Token");
      }

      try {
        if (cleanKey) localStorage.setItem("cloudstreamx_tmdb_api_key", cleanKey);
        else localStorage.removeItem("cloudstreamx_tmdb_api_key");
        if (cleanToken) localStorage.setItem("cloudstreamx_tmdb_access_token", cleanToken);
        else localStorage.removeItem("cloudstreamx_tmdb_access_token");
      } catch {}

      MovieMetadataService.clearCache();
      setTmdbSaved(true);

      // Automatically re-enrich already-scanned movies (Google Drive & Blomp)
      const currentStoreMovies = useCloudStorageStore.getState().movies;
      let toEnrich: ICloudMovie[] = [...currentStoreMovies];
      if (toEnrich.length === 0) {
        try {
          const savedRoot = localStorage.getItem("cloudstreamx_scanned_root");
          if (savedRoot) {
            const parsed = JSON.parse(savedRoot);
            const walk = (node: any) => {
              if (!node) return;
              if (node.type === "video") {
                toEnrich.push({
                  id: node.id,
                  title: node.name,
                  year: new Date().getFullYear(),
                  backdrop: "https://images.unsplash.com/photo-1574375927938-d5a98e8ffe85?w=1280&q=80",
                  poster: "https://images.unsplash.com/photo-1536440136628-849c177e76a1?w=500&q=80",
                  overview: "",
                  source: "gdrive",
                  sourceLabel: "Google Drive",
                  resolution: "1080p 60fps" as any,
                  codec: node.codec || "HEVC",
                  fileSize: node.size || "Cloud",
                  duration: node.duration || "02:00:00",
                  streamUrl: node.streamUrl || `https://drive.google.com/file/d/${node.id}/view`,
                  progress: 0,
                });
              }
              if (Array.isArray(node.children)) node.children.forEach(walk);
            };
            walk(parsed);
          }
        } catch {}
      }

      if (toEnrich.length > 0) {
        const enriched = await MovieMetadataService.enrichMovies(toEnrich);
        const gdriveMovies = enriched.filter((m) => m.source === "gdrive");
        const blompMovies = enriched.filter((m) => m.source === "blomp");
        if (gdriveMovies.length > 0) useCloudStorageStore.getState().setMoviesForSource("gdrive", gdriveMovies);
        if (blompMovies.length > 0) useCloudStorageStore.getState().setMoviesForSource("blomp", blompMovies);
        fetch("/api/cloud-metadata/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ movies: enriched }),
        }).catch(() => {});
        window.dispatchEvent(new Event("cloudstreamx:metadata-updated"));
        toast.success(`TMDB Verified & Refreshed ${enriched.length} Scanned Movies!`, {
          description: "Credentials verified & hidden. Metadata saved to cloud_metadata.",
        });
      } else {
        toast.success("TMDB Credentials Verified & Saved!", {
          description: "Credentials are now hidden for security.",
        });
      }
    } catch (e: any) {
      toast.error(e.message || "TMDB verification failed");
    } finally {
      setIsSavingTmdb(false);
    }
  };

  const handleRemoveTmdbConfig = async () => {
    try {
      try {
        localStorage.removeItem("cloudstreamx_tmdb_api_key");
        localStorage.removeItem("cloudstreamx_tmdb_access_token");
      } catch {}
      setTmdbApiKeyInput("");
      setTmdbAccessTokenInput("");
      setTmdbSaved(false);
      await fetch("/api/tmdb/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: "", accessToken: "" }),
      });
      MovieMetadataService.clearCache();
      toast.success("TMDB credentials removed", {
        description: "Your TMDB API Key & Access Token have been deleted.",
      });
    } catch (e: any) {
      toast.error(e.message || "Failed to remove TMDB credentials");
    }
  };

  // Dynamic capacity formatter (KB, MB, GB, TB)
  const formatCapacity = (bytes: number): string => {
    if (bytes <= 0) return "0 MB";
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    if (bytes < 1024 * 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    return `${(bytes / (1024 * 1024 * 1024 * 1024)).toFixed(2)} TB`;
  };

  // Read live scanned folder summary from localStorage
  const [scannedSummary, setScannedSummary] = useState<{
    bytes: number;
    videoCount: number;
    folderName: string;
  }>(() => {
    try {
      const savedRoot = typeof window !== "undefined" ? localStorage.getItem("cloudstreamx_scanned_root") : null;
      if (!savedRoot) return { bytes: 0, videoCount: 0, folderName: "" };
      const parsed = JSON.parse(savedRoot);
      let bytes = 0;
      let videoCount = 0;
      const recurse = (node: any) => {
        if (!node) return;
        if (node.bytes) bytes += Number(node.bytes);
        if (node.type === "video") videoCount++;
        if (node.children) node.children.forEach(recurse);
      };
      recurse(parsed);
      return { bytes, videoCount, folderName: parsed.name || "Google Drive Folder" };
    } catch {
      return { bytes: 0, videoCount: 0, folderName: "" };
    }
  });

  // Auto-sync scanned folder files into storage & refresh summary on metadata updates
  useEffect(() => {
    const refreshSummary = () => {
      try {
        const savedRoot = typeof window !== "undefined" ? localStorage.getItem("cloudstreamx_scanned_root") : null;
        if (!savedRoot) {
          setScannedSummary({ bytes: 0, videoCount: 0, folderName: "" });
          return;
        }
        const parsed = JSON.parse(savedRoot);
        let scannedBytes = 0;
        let count = 0;
        const recurse = (node: any) => {
          if (!node) return;
          if (node.bytes) scannedBytes += Number(node.bytes);
          if (node.type === "video") count++;
          if (node.children) node.children.forEach(recurse);
        };
        recurse(parsed);

        setScannedSummary({
          bytes: scannedBytes,
          videoCount: count,
          folderName: parsed.name || "Google Drive Folder",
        });

        if (scannedBytes > 0) {
          const gdrive = drives.find((d) => d.type === "gdrive");
          if (gdrive) {
            useCloudStorageStore.getState().updateDriveUsage(gdrive.id, scannedBytes, scannedBytes);
          } else if (drives.length === 0) {
            useCloudStorageStore.getState().connectDrive("gdrive", {
              name: "Google Drive",
              accountEmail: parsed.name || "Google Drive Shared Folder",
              usedBytes: scannedBytes,
              totalBytes: scannedBytes,
              speedProfile: "⚡ Direct Cloud Stream (0ms Buffering)",
            });
          }
        }
      } catch {}
    };
    refreshSummary();
    window.addEventListener("cloudstreamx:metadata-updated", refreshSummary);
    return () => window.removeEventListener("cloudstreamx:metadata-updated", refreshSummary);
  }, [drives.length]);

  useEffect(() => {
    if (useCloudStorageStore.getState().movies.length === 0) {
      autoSyncDriveFolder();
    }
    const timer = setInterval(() => autoSyncDriveFolder(), 300_000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") autoSyncDriveFolder();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const activeFolderBytes =
    drives.reduce(
      (acc, d) => acc + (d.type === "gdrive" ? scannedSummary.bytes || 0 : d.usedBytes || 0),
      0
    ) || scannedSummary.bytes;
  const activeFolderFormatted = formatCapacity(activeFolderBytes);

  // TMDB Metadata Auto-Enrichment for Cloud Library
  const [enrichedMovies, setEnrichedMovies] = useState<ICloudMovie[]>([]);

  useEffect(() => {
    let isCancelled = false;
    if (movies.length > 0) {
      MovieMetadataService.enrichMovies(movies).then((res) => {
        if (!isCancelled) {
          setEnrichedMovies(res);
        }
      });
    }
    return () => {
      isCancelled = true;
    };
  }, [movies]);

  const [isDeletingCopy, setIsDeletingCopy] = useState<string | null>(null);
  const [deletedCopyIds, setDeletedCopyIds] = useState<Set<string>>(new Set());

  const activeMoviesList = (enrichedMovies.length > 0 ? enrichedMovies : movies).filter(
    (m) => !deletedCopyIds.has(m.id)
  );

  // Detect any temporary [Stream Copy] files in the list
  const streamCopies = activeMoviesList.filter(
    (m) =>
      (m.title || "").includes("[Stream Copy]") || (m.overview && m.overview.includes("[Stream Copy]"))
  );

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
      if (copy.title.includes("[Stream Copy]") || (copy.overview && copy.overview.includes("[Stream Copy]"))) {
        try {
          await GoogleDriveService.deleteStreamCopyFile(copy.id, copy.title);
          setDeletedCopyIds((prev) => new Set([...prev, copy.id]));
          count++;
        } catch {}
      }
    }
    toast.success(`Cleaned ${count} stream copies from Google Drive!`, {
      id: "del-all",
      description: "Original movies are 100% safe and untouched.",
    });
  };

  // Filter movies
  const filteredMovies = activeMoviesList.filter((movie) => {
    const resLabel = movie.resolution || (movie as any).quality || "1080p HD";
    const matchesFilter =
      selectedFilter === "all" ||
      movie.source === selectedFilter ||
      (selectedFilter === "4k" && resLabel.includes("4K"));

    const matchesSearch =
      (movie.title || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      (movie.overview || "").toLowerCase().includes(searchQuery.toLowerCase());

    return matchesFilter && matchesSearch;
  });

  const handleStartStream = (movie: ICloudMovie) => {
    setSelectedWatchLink(movie.streamUrl, movie.title);
    try {
      localStorage.setItem("cloudstreamx_active_video_title", movie.title);
      if (movie.id && movie.id !== "empty-root" && movie.id !== "live-folder-root") {
        localStorage.setItem("cloudstreamx_active_file_id", movie.id);
      }
    } catch {}
    toast.success(`Streaming "${movie.title}" (${movie.resolution})`, {
      description: `Source: ${movie.sourceLabel} • Buffer: Temporary Chunk Cache Active`,
    });
    // Open in modal or player
    setSelectedMovie(movie);
  };

  return (
    <div className="min-h-screen bg-black text-white px-4 md:px-10 py-6 pb-24">
      {/* Top Banner / Hero */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-zinc-900 via-zinc-900/90 to-emerald-950/40 border border-zinc-800 p-6 md:p-8 mb-8 shadow-2xl">
        <div className="absolute -right-10 -bottom-10 w-96 h-96 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute right-32 top-0 w-64 h-64 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center gap-1.5">
                <Sparkles className="w-3 h-3" />
                BYOS Personal Streaming Hub
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-zinc-800 text-zinc-300 border border-zinc-700">
                Zero Home Server Required
              </span>
            </div>
            <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-white mb-2">
              Cloud Storage Movies
            </h1>
            <p className="text-sm md:text-base text-zinc-400 max-w-2xl leading-relaxed">
              Stream your movie library straight from <strong>Google Drive</strong>, <strong>OneDrive</strong>, and <strong>Blomp</strong> in <strong>4K HDR & 1080p</strong> with zero buffering using our automated temporary chunk buffer.
            </p>
          </div>

          {/* Quick Storage Stats Gauge */}
          <div className="w-full md:w-80 bg-black/60 backdrop-blur-md rounded-2xl border border-zinc-800 p-4 shrink-0 shadow-lg">
            {drives.length > 0 || scannedSummary.bytes > 0 ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-400 font-medium flex items-center gap-1.5">
                    <FolderOpen className="w-4 h-4 text-emerald-400" />
                    Folder Storage
                  </span>
                  <Badge variant="outline" className="text-[10px] font-bold border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
                    {drives.length > 1
                      ? `${drives.length} Cloud Drives`
                      : drives[0]?.type === "blomp"
                        ? "Blomp"
                        : drives[0]?.type === "terabox"
                          ? "TeraBox"
                          : drives[0]?.type === "onedrive"
                            ? "OneDrive"
                            : "Google Drive"}
                  </Badge>
                </div>
                <div>
                  <div className="text-2xl font-black text-white tracking-tight flex items-baseline gap-2">
                    <span className="text-emerald-400">{activeFolderFormatted}</span>
                    <span className="text-xs font-semibold text-zinc-400">Scanned Media</span>
                  </div>
                  <p className="text-[11px] text-zinc-400 mt-0.5 flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    {(() => {
                      const totalReadyVideos = Math.max(
                        movies.length,
                        scannedSummary.videoCount + movies.filter((m) => m.source !== "gdrive").length
                      );
                      return totalReadyVideos > 0
                        ? `${totalReadyVideos} Video ${totalReadyVideos === 1 ? "File" : "Files"} Ready to Stream`
                        : "0 Video Files • No Folder Scanned Yet";
                    })()}
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex flex-col justify-center py-1">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-zinc-400 font-medium flex items-center gap-1.5">
                    <FolderOpen className="w-4 h-4 text-zinc-500" />
                    Folder Storage
                  </span>
                  <Badge variant="outline" className="text-[10px] text-zinc-400 border-zinc-800 bg-zinc-900">
                    Not Connected
                  </Badge>
                </div>
                <p className="text-[11px] text-zinc-500 leading-relaxed">
                  No cloud folders scanned yet. Open Drive Folder Explorer to load your movies.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Drives Section Header & Action Row */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-2 bg-emerald-500/10 px-3.5 py-2 rounded-xl border border-emerald-500/25 text-emerald-400 text-xs font-bold shadow-sm">
          <Cloud className="w-4 h-4 text-emerald-400" />
          <span>Connected Drives ({drives.length})</span>
        </div>

        <div className="flex items-center gap-3 w-full sm:w-auto">
          {activeTab === "movies" && (
            <div className="relative flex-1 sm:w-64">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
              <Input
                placeholder="Search cloud movies..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 h-9 bg-zinc-900/80 border-zinc-800 text-xs text-white placeholder:text-zinc-500 focus-visible:ring-emerald-500"
              />
            </div>
          )}

          {/* Test 10-Bit HEVC MKV Demo Button */}
          {/* TMDB API Credentials Button & Modal */}
          <Button
            size="sm"
            variant="outline"
            onClick={() => setIsTmdbModalOpen(true)}
            className={`font-bold text-xs gap-1.5 h-9 shrink-0 border ${
              tmdbSaved
                ? "bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border-emerald-500/30"
                : "bg-zinc-900 border-zinc-800 hover:bg-zinc-800 text-zinc-200 hover:text-white"
            }`}
          >
            <Film className="w-4 h-4 text-emerald-400" />
            TMDB API
          </Button>

          <Dialog open={isTmdbModalOpen} onOpenChange={setIsTmdbModalOpen}>
            <DialogContent className="max-w-lg w-[95vw] bg-zinc-950 border border-zinc-800 text-white rounded-3xl p-6 shadow-2xl">
              <DialogHeader>
                <div className="flex items-center justify-between gap-2">
                  <DialogTitle className="text-lg font-bold text-white flex items-center gap-2">
                    <Film className="w-5 h-5 text-emerald-400" />
                    TMDB API Credentials
                    <button
                      type="button"
                      onClick={() => setShowTmdbInfo((v) => !v)}
                      title="What TMDB API does & how it improves your experience"
                      className="inline-flex items-center justify-center rounded-full text-zinc-400 hover:text-emerald-400 transition-colors"
                    >
                      <Info className="w-4 h-4" />
                    </button>
                  </DialogTitle>
                </div>
                <DialogDescription className="text-xs text-zinc-400">
                  Enter your TMDB API Key or Read Access Token to auto-fetch movie posters, cast, ratings &amp; synopses.
                </DialogDescription>
              </DialogHeader>

              {showTmdbInfo && (
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-zinc-300 leading-relaxed">
                  <strong className="text-emerald-300">How TMDB works:</strong>{" "}
                  Smart Search cleans raw Drive/Blomp filenames and fetches official posters, backdrops, cast, ratings &amp; runtime. Already-scanned movies update automatically when you save valid credentials. If a movie isn&apos;t found in TMDB, temporary local metadata is used so playback always works.
                </div>
              )}

              {tmdbSaved ? (
                <div className="space-y-4 pt-2">
                  <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                      <div>
                        <p className="text-xs font-bold text-emerald-300">TMDB Credentials Verified &amp; Hidden</p>
                        <p className="text-[11px] text-zinc-400">Keys are hidden for security. Smart Title Search is active.</p>
                      </div>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleRemoveTmdbConfig}
                    className="w-full h-10 text-xs font-bold border-red-500/30 bg-red-500/10 text-red-300 hover:bg-red-500/20 gap-2"
                  >
                    <Trash2 className="w-4 h-4" />
                    Remove Credentials
                  </Button>
                </div>
              ) : (
                <div className="space-y-3 pt-2">
                  <div className="space-y-1.5">
                    <Label className="text-xs text-zinc-300 font-semibold">TMDB API Key (v3)</Label>
                    <Input
                      type="password"
                      placeholder="Enter TMDB API Key..."
                      value={tmdbApiKeyInput}
                      onChange={(e) => setTmdbApiKeyInput(e.target.value)}
                      className="h-9 text-xs bg-zinc-900 border-zinc-800 text-white placeholder:text-zinc-600"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-zinc-300 font-semibold">TMDB Read Access Token (Bearer)</Label>
                    <Input
                      type="password"
                      placeholder="Enter Bearer eyJ... token"
                      value={tmdbAccessTokenInput}
                      onChange={(e) => setTmdbAccessTokenInput(e.target.value)}
                      className="h-9 text-xs bg-zinc-900 border-zinc-800 text-white placeholder:text-zinc-600"
                    />
                  </div>
                  <Button
                    type="button"
                    onClick={handleSaveTmdbConfig}
                    disabled={isSavingTmdb}
                    className="w-full h-10 bg-emerald-500 hover:bg-emerald-400 text-black font-extrabold text-xs gap-2"
                  >
                    {isSavingTmdb ? "Verifying with TMDB..." : "Verify & Save TMDB"}
                  </Button>
                </div>
              )}
            </DialogContent>
          </Dialog>

          {/* Browse Drive Folders Button */}
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setFolderBrowserDriveKey("gdrive");
              setIsFolderBrowserOpen(true);
            }}
            className="bg-zinc-900 border-zinc-800 hover:bg-zinc-800 text-zinc-200 hover:text-white font-bold text-xs gap-1.5 h-9 shrink-0"
          >
            <FolderOpen className="w-4 h-4 text-emerald-400" />
            Browse Folders
          </Button>

          {/* Add Drive Button Trigger */}
          <Button
            size="sm"
            onClick={() => setIsAddDriveOpen(true)}
            className="bg-emerald-500 hover:bg-emerald-600 text-black font-bold text-xs gap-1.5 h-9 shrink-0 shadow-md shadow-emerald-500/20"
          >
            <Plus className="w-4 h-4" />
            Connect Cloud
          </Button>

          {/* Hard Reset / Purge Stale Connections Button */}
          <Button
            size="sm"
            variant="ghost"
            onClick={async () => {
              try {
                localStorage.clear();
                sessionStorage.clear();
                if (typeof indexedDB !== "undefined") {
                  indexedDB.deleteDatabase("keyval-store");
                }
              } catch {}
              await fetch("/api/blomp/disconnect", { method: "POST" }).catch(() => {});
              await fetch("/api/purge-cache").catch(() => {});
              useCloudStorageStore.getState().clearAllStorage();
              setScannedSummary({ bytes: 0, videoCount: 0, folderName: "" });
              toast.success("All cloud data & mount connections purged permanently!", {
                description: "Storage and daemons reset. You can now click 'Connect Cloud' for a 100% clean connect.",
              });
              setTimeout(() => {
                window.location.reload();
              }, 400);
            }}
            className="text-zinc-500 hover:text-red-400 hover:bg-red-500/10 font-bold text-xs gap-1.5 h-9 shrink-0 border border-transparent hover:border-red-500/20"
            title="Purge all old API data and reset"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Purge Old Data
          </Button>

          {/* Full-Featured Multi-Provider Connection Modal */}
          <ConnectCloudModal
            isOpen={isAddDriveOpen}
            onClose={() => setIsAddDriveOpen(false)}
          />

          {/* Drive Folder Browser & Direct Movie Selector Modal */}
          <CloudFolderBrowserModal
            isOpen={isFolderBrowserOpen}
            onClose={() => setIsFolderBrowserOpen(false)}
            initialDriveId={folderBrowserDriveKey}
            onSelectMovieToPreview={(movie) => setSelectedMovie(movie)}
          />
        </div>
      </div>

      {/* CONTENT: DRIVES MANAGEMENT TAB */}
      {activeTab === "drives" && (
        <>
          {drives.length === 0 ? (
            <div className="text-center py-20 bg-zinc-950/60 rounded-3xl border border-zinc-900 p-8 flex flex-col items-center justify-center">
              <div className="w-14 h-14 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-500 mb-3">
                <Cloud className="w-7 h-7" />
              </div>
              <h3 className="text-base font-bold text-white mb-1">No Cloud Drives Connected</h3>
              <p className="text-xs text-zinc-400 max-w-sm mx-auto mb-4 leading-relaxed">
                Connect your personal Google Drive, OneDrive, or Blomp storage to stream your movies directly.
              </p>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  onClick={() => setIsAddDriveOpen(true)}
                  className="bg-emerald-500 hover:bg-emerald-600 text-black font-bold text-xs gap-1.5 shadow-md shadow-emerald-500/20"
                >
                  <Plus className="w-4 h-4" />
                  Connect Cloud Drive
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setIsFolderBrowserOpen(true)}
                  className="border-zinc-800 text-zinc-300 text-xs font-semibold gap-1.5"
                >
                  <FolderOpen className="w-4 h-4 text-emerald-400" />
                  Browse Folders
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {drives.map((drive) => {
                const driveMovieCount =
                  drive.type === "blomp" && drive.accountEmail
                    ? movies.filter(
                        (m) =>
                          m.source === "blomp" &&
                          (m.streamUrl?.toLowerCase().includes(drive.accountEmail.toLowerCase()) ||
                            m.id.toLowerCase().includes(drive.accountEmail.toLowerCase()) ||
                            !m.streamUrl?.includes("@"))
                      ).length
                    : movies.filter((m) => m.source === drive.type).length;
                const displayCount = drive.type === "gdrive" ? scannedSummary.videoCount : driveMovieCount;
                const displayBytes = drive.type === "gdrive" ? (scannedSummary.bytes || 0) : (drive.usedBytes || 0);
                const folderStorageFormatted = formatCapacity(displayBytes);
                const serviceLabel =
                  drive.type === "gdrive"
                    ? "Google Drive"
                    : drive.type === "blomp"
                    ? "Blomp"
                    : drive.type === "terabox"
                    ? "TeraBox"
                    : drive.type === "onedrive"
                    ? "OneDrive"
                    : "WebDAV";
                const displayName = drive.name || serviceLabel;
                const isEditingName = editingDriveId === drive.id;

                return (
                  <Card key={drive.id} className="bg-zinc-950/80 border-zinc-800 backdrop-blur-md overflow-hidden relative group">
                    <div
                      className={`absolute top-0 left-0 right-0 h-1 bg-gradient-to-r ${
                        drive.type === "onedrive"
                          ? "from-blue-500 to-cyan-400"
                          : "from-emerald-500 to-cyan-500"
                      }`}
                    />
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-emerald-400">
                        {drive.type === "gdrive" ? (
                          <HardDrive className="w-5 h-5 text-emerald-400" />
                        ) : drive.type === "terabox" ? (
                          <Server className="w-5 h-5 text-cyan-400" />
                        ) : drive.type === "onedrive" ? (
                          <Cloud className="w-5 h-5 text-blue-400" />
                        ) : (
                          <Cloud className="w-5 h-5 text-purple-400" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        {isEditingName ? (
                          <div className="flex items-center gap-1.5">
                            <Input
                              value={editingDriveName}
                              onChange={(e) => setEditingDriveName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  const trimmed = editingDriveName.trim();
                                  if (trimmed) {
                                    renameDrive(drive.id, trimmed);
                                    toast.success(`Drive renamed to "${trimmed}"`);
                                  }
                                  setEditingDriveId(null);
                                } else if (e.key === "Escape") {
                                  setEditingDriveId(null);
                                }
                              }}
                              autoFocus
                              maxLength={40}
                              className="h-7 px-2 text-sm font-bold bg-zinc-900 border-emerald-500/60 text-white"
                              placeholder="Enter drive name"
                            />
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => {
                                const trimmed = editingDriveName.trim();
                                if (trimmed) {
                                  renameDrive(drive.id, trimmed);
                                  toast.success(`Drive renamed to "${trimmed}"`);
                                }
                                setEditingDriveId(null);
                              }}
                              className="h-7 w-7 text-emerald-400 hover:bg-zinc-900 shrink-0"
                              title="Save Drive Name"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => setEditingDriveId(null)}
                              className="h-7 w-7 text-zinc-400 hover:bg-zinc-900 shrink-0"
                              title="Cancel"
                            >
                              <X className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                        ) : (
                          <CardTitle className="text-base text-white font-bold flex items-center gap-2">
                            <span className="truncate max-w-[150px]" title={displayName}>{displayName}</span>
                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => {
                                setEditingDriveId(drive.id);
                                setEditingDriveName(displayName);
                              }}
                              className="h-6 w-6 text-zinc-500 hover:text-emerald-400 hover:bg-zinc-900 shrink-0"
                              title="Edit Drive Name"
                            >
                              <Pencil className="w-3 h-3" />
                            </Button>
                          </CardTitle>
                        )}
                        <CardDescription className="text-xs text-zinc-400 truncate max-w-[200px]" title={drive.accountEmail || ""}>
                          {drive.accountEmail?.includes("Drive:") ? drive.accountEmail : `Connected: ${serviceLabel}`}
                        </CardDescription>
                      </div>
                    </div>

                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={async () => {
                        if (drive.type === "gdrive") {
                          try {
                            localStorage.removeItem("cloudstreamx_scanned_root");
                            localStorage.removeItem("cloudstreamx_folder_url");
                            localStorage.removeItem("cloudstreamx_folder_urls");
                            localStorage.removeItem("cloudstreamx_token");
                            localStorage.removeItem("cloudstreamx_oauth_token");
                            localStorage.removeItem("cloudstreamx_active_video_title");
                            localStorage.removeItem("cloudstreamx_active_file_id");
                          } catch {}
                          setScannedSummary({ bytes: 0, videoCount: 0, folderName: "" });
                          await fetch("/api/rclone/disconnect", { method: "POST" }).catch(() => {});
                        } else if (drive.type === "onedrive") {
                          await fetch("/api/onedrive/disconnect", { method: "POST" }).catch(() => {});
                        }
                        disconnectDrive(drive.id);
                        toast.success(`${serviceLabel} disconnected permanently`, {
                          description: "Drive mount, tokens, and scanned folder caches removed.",
                        });
                      }}
                      className="text-zinc-500 hover:text-red-400 hover:bg-zinc-900 h-8 w-8"
                      title="Disconnect Service"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4 text-xs">
                  {/* Real Folder Storage Display */}
                  <div className="p-3 rounded-2xl bg-zinc-900/70 border border-zinc-800 flex items-center justify-between">
                    <div>
                      <span className="text-zinc-400 text-[11px] block">Folder Storage</span>
                      <span className="text-emerald-400 text-lg font-black tracking-tight">{folderStorageFormatted}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-zinc-400 text-[11px] block">Indexed Media</span>
                      <span className="text-white text-xs font-bold">
                        {displayCount > 0
                          ? `${displayCount} Video ${displayCount === 1 ? "File" : "Files"}`
                          : "0 Video Files"}
                      </span>
                    </div>
                  </div>

                  <div className="p-2.5 rounded-xl bg-zinc-900/60 border border-zinc-800/80 flex items-center justify-between">
                    <span className="text-zinc-400 font-medium">Stream Profile</span>
                    <Badge variant="outline" className="text-[11px] font-semibold border-zinc-700 bg-black/40 text-emerald-400">
                      {drive.speedProfile || "⚡ Direct Cloud Stream (0ms Buffering)"}
                    </Badge>
                  </div>

                  <div className="flex items-center justify-between text-zinc-400 text-[11px]">
                    <span>Service Status</span>
                    <span className="text-emerald-400 font-semibold flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      Active & Connected
                    </span>
                  </div>
                </CardContent>

                <CardFooter className="pt-0 flex gap-2">
                  <Button
                    size="sm"
                    onClick={() => {
                      setFolderBrowserDriveKey(drive.type);
                      setIsFolderBrowserOpen(true);
                    }}
                    className="flex-1 text-xs bg-emerald-500 hover:bg-emerald-400 text-black font-extrabold h-8 gap-1.5 shadow-sm shadow-emerald-500/20"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Browse Folders
                  </Button>

                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isScanning}
                    onClick={() => {
                      syncDrive(drive.id);
                      toast.info(`Scanning ${drive.name} for video files...`);
                    }}
                    className="flex-1 text-xs border-zinc-800 hover:bg-zinc-900 text-zinc-300 font-semibold h-8 gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isScanning ? "animate-spin" : ""}`} />
                    {isScanning ? "Scanning..." : "Sync Movies"}
                  </Button>
                </CardFooter>
              </Card>
            );
          })}
            </div>
          )}
        </>
      )}

      {/* CONTENT: MOVIES GRID TAB */}
      {activeTab === "movies" && (
        <>
          {/* Quick Filter Pills & Cleanup Action */}
          <div className="flex items-center justify-between gap-3 mb-6 overflow-x-auto pb-1 text-xs">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setSelectedFilter("all")}
                className={`px-3 py-1 rounded-full font-semibold transition-colors shrink-0 ${
                  selectedFilter === "all"
                    ? "bg-white text-black"
                    : "bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800"
                }`}
              >
                All Cloud Movies ({filteredMovies.length})
              </button>
              <button
                onClick={() => setSelectedFilter("gdrive")}
                className={`px-3 py-1 rounded-full font-semibold transition-colors shrink-0 flex items-center gap-1.5 ${
                  selectedFilter === "gdrive"
                    ? "bg-emerald-500 text-black font-bold"
                    : "bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800"
                }`}
              >
                <HardDrive className="w-3 h-3" />
                Google Drive (4K)
              </button>
            </div>

            {streamCopies.length > 0 && (
              <button
                onClick={handleDeleteAllCopies}
                className="px-3 py-1 rounded-full bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-400 font-bold flex items-center gap-1.5 transition-colors shadow-sm shrink-0 cursor-pointer"
                title="Delete all temporary stream copies from Google Drive without harming original files"
              >
                <Trash2 className="w-3.5 h-3.5 text-red-400" />
                Delete Stream Copies ({streamCopies.length})
              </button>
            )}
          </div>

          {/* Movies Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 md:gap-6">
            {filteredMovies.map((movie) => (
              <div
                key={movie.id}
                onClick={() => setSelectedMovie(movie)}
                className="group relative rounded-2xl bg-zinc-950 border border-zinc-800/80 overflow-hidden hover:border-emerald-500/50 hover:shadow-xl hover:shadow-emerald-500/10 transition-all duration-300 flex flex-col cursor-pointer"
              >
                {/* Poster Container */}
                <div className="relative aspect-[2/3] overflow-hidden bg-zinc-900">
                  <img
                    src={movie.poster}
                    alt={movie.title}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    loading="lazy"
                  />

                  {/* Gradient Overlay */}
                  <div className="absolute inset-0 bg-gradient-to-t from-black via-black/20 to-transparent opacity-80 group-hover:opacity-60 transition-opacity" />

                  {/* Resolution Badge */}
                  <div className="absolute top-2.5 left-2.5">
                    <span
                      className={`text-[10px] font-black px-2 py-0.5 rounded shadow-lg backdrop-blur-md ${
                        (movie.resolution || (movie as any).quality || "").includes("4K")
                          ? "bg-amber-500 text-black"
                          : "bg-cyan-500 text-black"
                      }`}
                    >
                      {movie.resolution || (movie as any).quality || "1080p HD"}
                    </span>
                  </div>

                  {/* Cloud Source Tag */}
                  <div className="absolute top-2.5 right-2.5">
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-black/80 text-zinc-300 border border-zinc-700/80 flex items-center gap-1">
                      {movie.source === "gdrive" ? (
                        <HardDrive className="w-2.5 h-2.5 text-emerald-400" />
                      ) : movie.source === "blomp" ? (
                        <Cloud className="w-2.5 h-2.5 text-amber-400" />
                      ) : (
                        <Server className="w-2.5 h-2.5 text-cyan-400" />
                      )}
                      {movie.source === "gdrive" ? "GDrive" : movie.source === "blomp" ? "Blomp" : "TeraBox"}
                    </span>
                  </div>

                  {/* Play Button Overlay (Opens Preview) */}
                  <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-300">
                    <div
                      className="w-12 h-12 rounded-full bg-emerald-500 text-black flex items-center justify-center shadow-lg shadow-emerald-500/50 hover:scale-110 active:scale-95 transition-transform"
                    >
                      <Play className="w-5 h-5 fill-black ml-0.5" />
                    </div>
                  </div>

                  {/* If this is a [Stream Copy], show a dedicated red Delete button */}
                  {((movie.title || "").includes("[Stream Copy]") || (movie.overview && movie.overview.includes("[Stream Copy]"))) && (
                    <div className="absolute bottom-2.5 right-2.5 z-20 flex items-center">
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

                  {/* Progress Bar (if watched partially) */}
                  {movie.progress > 0 && (
                    <div className="absolute bottom-0 left-0 right-0 h-1.5 bg-zinc-800">
                      <div
                        className="h-full bg-emerald-500"
                        style={{ width: `${movie.progress}%` }}
                      />
                    </div>
                  )}
                </div>

                {/* Movie Details Info */}
                <div className="p-3 flex-1 flex flex-col justify-between">
                  <div>
                    <h3 className="font-bold text-sm text-white line-clamp-1 group-hover:text-emerald-400 transition-colors">
                      {movie.title}
                    </h3>
                    <div className="flex items-center gap-2 text-[11px] text-zinc-400 mt-1">
                      <span>{movie.year}</span>
                      <span>•</span>
                      <span>{movie.duration}</span>
                      <span>•</span>
                      <span className="text-zinc-500">{movie.fileSize}</span>
                    </div>
                  </div>

                  <div className="pt-2 mt-2 border-t border-zinc-900 flex items-center justify-between text-[11px]">
                    <span className="text-zinc-500">Rating: <strong className="text-amber-400 font-bold">★ {movie.imdbRating || movie.rating}</strong></span>
                    <span
                      className="text-emerald-400 font-bold hover:underline flex items-center gap-1"
                    >
                      Preview
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {movies.length === 0 ? (
            <div className="text-center py-20 bg-zinc-950/60 rounded-3xl border border-zinc-900 p-8 flex flex-col items-center justify-center">
              <div className="w-14 h-14 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-500 mb-3">
                <Film className="w-7 h-7 text-zinc-500" />
              </div>
              <h3 className="text-base font-bold text-white mb-1">No Cloud Movies Indexed</h3>
              <p className="text-xs text-zinc-400 max-w-sm mx-auto mb-4 leading-relaxed">
                You haven't connected or scanned any cloud movies yet. Browse your cloud folders to stream directly.
              </p>
              <Button
                size="sm"
                onClick={() => setIsFolderBrowserOpen(true)}
                className="bg-emerald-500 hover:bg-emerald-600 text-black font-bold text-xs gap-1.5 shadow-md shadow-emerald-500/20"
              >
                <FolderOpen className="w-4 h-4" />
                Browse Cloud Folders
              </Button>
            </div>
          ) : filteredMovies.length === 0 ? (
            <div className="text-center py-16 bg-zinc-950/60 rounded-3xl border border-zinc-900 p-8">
              <Cloud className="w-12 h-12 text-zinc-600 mx-auto mb-3" />
              <h3 className="text-base font-bold text-white mb-1">No movies found</h3>
              <p className="text-xs text-zinc-500 max-w-sm mx-auto mb-4">
                No video files matching your query were found in your connected cloud storage folders.
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setSearchQuery("");
                  setSelectedFilter("all");
                }}
                className="text-xs border-zinc-800"
              >
                Reset Filters
              </Button>
            </div>
          ) : null}
        </>
      )}

      {/* Prime Video Style Movie Preview & Details Modal */}
      <MoviePreviewModal
        movie={selectedMovie}
        isOpen={!!selectedMovie}
        onClose={() => setSelectedMovie(null)}
      />
    </div>
  );
}

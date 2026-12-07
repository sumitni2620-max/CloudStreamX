import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  ICloudDrive,
  ICloudMovie,
  useCloudStorageStore,
} from "@/lib/stores/cloudStorage.store";
import { useWatchStore } from "@/lib/stores/watch.store";
import {
  Activity,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  Clapperboard,
  Clock,
  Cloud,
  Copy,
  Cpu,
  ExternalLink,
  FileVideo,
  Film,
  Folder,
  FolderOpen,
  FolderSearch,
  Gauge,
  HardDrive,
  Info,
  Key,
  Link as LinkIcon,
  Loader2,
  Monitor,
  Play,
  Radio,
  RotateCcw,
  Search,
  Server,
  Sparkles,
  Volume2,
  X,
  Zap,
  Trash2,
} from "lucide-react";
import { useState, useEffect, useRef } from "react";
import { toast } from "sonner";
import { GoogleDriveService } from "@/lib/services/cloud/googleDrive.service";
import { VideoProbeService, VideoQualityProfile } from "@/lib/services/cloud/videoProbe.service";
import { MovieMetadataService } from "@/lib/services/movieMetadata.service";

export interface ICloudFileNode {
  id: string;
  name: string;
  type: "folder" | "video";
  size?: string;
  bytes?: number;
  resolution?: "4K HDR" | "1080p 60fps" | "1080p" | "720p" | "SD" | string;
  codec?: string;
  audio?: string;
  duration?: string;
  modified: string;
  streamUrl?: string;
  poster?: string;
  fps?: string;
  bitrate?: string;
  children?: ICloudFileNode[];
}

/**
 * Accurately formats raw bytes to dynamic human-readable units (MB, GB, KB)
 */
function formatFileSize(bytes?: string | number): string {
  if (!bytes) return "Direct Stream";
  const num = typeof bytes === "string" ? parseInt(bytes, 10) : bytes;
  if (isNaN(num) || num <= 0) return "Direct Stream";
  if (num >= 1024 * 1024 * 1024) {
    return `${(num / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  if (num >= 1024 * 1024) {
    return `${(num / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(num / 1024).toFixed(0)} KB`;
}

/**
 * Identifies video resolution, codec, and audio tracks using both
 * Google Drive media metadata and scene filename conventions
 */
function detectVideoQuality(file: any): {
  resolution: "4K HDR" | "1080p 60fps" | "1080p" | "720p" | "SD";
  codec: string;
  audio: string;
} {
  const name = (file.name || "").toLowerCase();
  const width = file.videoMediaMetadata?.width || 0;
  const height = file.videoMediaMetadata?.height || 0;

  // 1. Resolution Identification: Google metadata width/height takes precedence, fallback to filename parsing
  let resolution: "4K HDR" | "1080p 60fps" | "1080p" | "720p" | "SD" = "1080p";
  if (width >= 3800 || height >= 2100 || name.includes("2160p") || name.includes("4k") || name.includes("uhd")) {
    resolution = "4K HDR";
  } else if (width >= 1900 || height >= 1050 || name.includes("1080p") || name.includes("fhd")) {
    resolution = name.includes("60fps") ? "1080p 60fps" : "1080p";
  } else if (width >= 1200 || height >= 700 || name.includes("720p") || name.includes("hd")) {
    resolution = "720p";
  } else if ((width > 0 && width < 1200) || name.includes("480p") || name.includes("sd")) {
    resolution = "SD";
  }

  // 2. Codec Identification
  let codec = "H.264 / AVC";
  if (name.includes("hevc") || name.includes("x265") || name.includes("h265") || name.includes("h.265")) {
    codec = "HEVC (H.265)";
  } else if (name.includes("av1")) {
    codec = "AV1";
  } else if (name.includes("x264") || name.includes("h264") || name.includes("h.264")) {
    codec = "H.264 High";
  } else if (name.includes("vp9")) {
    codec = "VP9";
  }

  // 3. Audio Stream Identification
  let audio = "Stereo 2.0";
  if (name.includes("atmos")) {
    audio = "Dolby Atmos 5.1";
  } else if (name.includes("dts")) {
    audio = "DTS Digital";
  } else if (name.includes("5.1") || name.includes("ddp") || name.includes("ac3") || name.includes("eac3")) {
    audio = "Dolby 5.1";
  }

  return { resolution, codec, audio };
}

interface CloudFolderBrowserModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialDriveId?: string;
  onSelectMovieToPreview?: (movie: ICloudMovie) => void;
}

// Empty root node placeholder when no drive folder is scanned
const EMPTY_ROOT: ICloudFileNode = {
  id: "empty-root",
  name: "Google Drive",
  type: "folder",
  modified: "",
  children: [],
};

const MOCK_DRIVE_TREES: Record<string, ICloudFileNode> = {
  gdrive: EMPTY_ROOT,
  onedrive: EMPTY_ROOT,
  terabox: EMPTY_ROOT,
};

export function CloudFolderBrowserModal({
  isOpen,
  onClose,
  initialDriveId = "gdrive",
  onSelectMovieToPreview,
}: CloudFolderBrowserModalProps) {
  const drives = useCloudStorageStore((state) => state.drives);
  const movies = useCloudStorageStore((state) => state.movies);
  const setSelectedWatchLink = useWatchStore(
    (state) => state.setSelectedWatchLink
  );

  const [selectedDriveKey, setSelectedDriveKey] = useState<string>("gdrive");
  const [currentPath, setCurrentPath] = useState<ICloudFileNode[]>([]);
  const [searchFilter, setSearchFilter] = useState("");

  // Method 1: FFprobe Stream Quality Inspection Cache & State
  const [probedMap, setProbedMap] = useState<Record<string, VideoQualityProfile>>(() => {
    try {
      const saved = localStorage.getItem("cloudstreamx_probed_cache");
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });
  const [probingIds, setProbingIds] = useState<Record<string, boolean>>({});
  const [isProbingAll, setIsProbingAll] = useState(false);
  const [deletedCopyIds, setDeletedCopyIds] = useState<Set<string>>(new Set());

  const handleDeleteStreamCopy = async (item: ICloudFileNode, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!item.name.includes("[Stream Copy]")) {
      toast.error("Safety Guard: Only [Stream Copy] temporary files can be deleted.");
      return;
    }
    const confirmed = window.confirm(
      `Permanently delete temporary stream clone "${item.name}" from Google Drive?\n\nOriginal movies are never touched.`
    );
    if (!confirmed) return;

    try {
      toast.loading(`Deleting ${item.name} from Google Drive...`, { id: `del-${item.id}` });
      const success = await GoogleDriveService.deleteStreamCopyFile(item.id, item.name);
      if (success) {
        toast.success(`Deleted temporary clone "${item.name}"`, { id: `del-${item.id}` });
        setDeletedCopyIds((prev) => new Set(prev).add(item.id));
      }
    } catch (err: any) {
      toast.error(`Delete failed: ${err.message || "Unknown error"}`, { id: `del-${item.id}` });
    }
  };
  const [inspectModalItem, setInspectModalItem] = useState<{
    file: ICloudFileNode;
    profile?: VideoQualityProfile;
  } | null>(null);

  // Live Google Drive Folder integration with persistent state
  const [liveFolderInput, setLiveFolderInput] = useState(() => {
    return localStorage.getItem("cloudstreamx_folder_url") || "";
  });
  const [liveCredentialInput, setLiveCredentialInput] = useState(() => {
    return localStorage.getItem("cloudstreamx_token") || "";
  });
  const [rcloneConfigured, setRcloneConfigured] = useState(false);
  const [isConnectingRclone, setIsConnectingRclone] = useState(false);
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

  const handleSaveTmdbConfig = async () => {
    const cleanKey = tmdbApiKeyInput.trim();
    const cleanToken = tmdbAccessTokenInput.trim();
    if (!cleanKey && !cleanToken) {
      toast.error("Please enter a TMDB API Key or Access Token first");
      return;
    }
    setIsSavingTmdb(true);
    try {
      try {
        if (cleanKey) localStorage.setItem("cloudstreamx_tmdb_api_key", cleanKey);
        else localStorage.removeItem("cloudstreamx_tmdb_api_key");
        if (cleanToken) localStorage.setItem("cloudstreamx_tmdb_access_token", cleanToken);
        else localStorage.removeItem("cloudstreamx_tmdb_access_token");
      } catch {}

      await fetch("/api/tmdb/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: cleanKey, accessToken: cleanToken }),
      });
      MovieMetadataService.clearCache();
      setTmdbSaved(true);

      // Immediately re-fetch TMDB metadata for already-scanned movies
      const existingVideos: ICloudMovie[] = [];
      if (liveScannedRoot?.children) {
        const collectVideos = (node: ICloudFileNode) => {
          if (node.type === "video") {
            existingVideos.push({
              id: node.id,
              title: node.name,
              year: new Date().getFullYear(),
              backdrop: "https://images.unsplash.com/photo-1574375927938-d5a98e8ffe85?w=1280&q=80",
              poster: "https://images.unsplash.com/photo-1536440136628-849c177e76a1?w=500&q=80",
              overview: "",
              source: "gdrive",
              sourceLabel: "Google Drive",
              resolution: (node.resolution?.includes("4K")
                ? "4K HDR"
                : node.resolution?.includes("1080")
                ? "1080p 60fps"
                : "720p") as any,
              codec: node.codec || "HEVC",
              fileSize: node.size || "Cloud",
              duration: node.duration || "02:00:00",
              streamUrl: node.streamUrl || `https://drive.google.com/file/d/${node.id}/view`,
              progress: 0,
            });
          }
          if (node.children) node.children.forEach(collectVideos);
        };
        collectVideos(liveScannedRoot);
      }

      if (existingVideos.length > 0) {
        const enriched = await MovieMetadataService.enrichMovies(existingVideos);
        useCloudStorageStore.getState().setMoviesForSource("gdrive", enriched);
        fetch("/api/cloud-metadata/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ movies: enriched, scannedRoot: liveScannedRoot }),
        }).catch(() => {});
        window.dispatchEvent(new Event("cloudstreamx:metadata-updated"));
        toast.success(`TMDB Saved & Refreshed ${enriched.length} Scanned Movies!`, {
          description: "Posters, ratings, and metadata updated in cloud_metadata.",
        });
      } else {
        toast.success("TMDB API Key & Access Token saved!", {
          description: "Smart title search will use your TMDB credentials on scan.",
        });
      }
    } catch (e: any) {
      toast.error(e.message || "Failed to save TMDB config");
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

  const handleConnectRclone = async () => {
    setIsConnectingRclone(true);
    toast.loading("Opening browser for Google Drive authentication...", { id: "rclone-login-scan" });
    try {
      const loginRes = await fetch("/api/rclone/login");
      const loginData = await loginRes.json().catch(() => ({}));
      if (loginData?.error) {
        throw new Error(loginData.error);
      }
      if (loginData?.authUrl) {
        if ((window as any).electronAPI?.invoke) {
          (window as any).electronAPI.invoke("gdrive:open-oauth", { authUrl: loginData.authUrl }).catch(() => {
            window.open(loginData.authUrl, "_blank", "noopener,noreferrer");
          });
        } else {
          window.open(loginData.authUrl, "_blank", "noopener,noreferrer");
        }
      }
      let attempts = 0;
      const interval = setInterval(async () => {
        attempts++;
        try {
          const res = await fetch("/api/rclone/status");
          if (res.ok) {
            const data = await res.json();
            if (data.configured && data.hasRefreshToken) {
              clearInterval(interval);
              setIsConnectingRclone(false);
              setRcloneConfigured(true);
              if (data.accessToken) {
                setLiveCredentialInput(data.accessToken);
                localStorage.setItem("cloudstreamx_token", data.accessToken);
              }
              toast.success("Google Drive Connected!", {
                id: "rclone-login-scan",
                description: "Account authenticated. You can now scan folders.",
              });
              fetch("/api/rclone/start-webdav").catch(() => {});
              return;
            }
          }
        } catch {}
        if (attempts > 60) {
          clearInterval(interval);
          setIsConnectingRclone(false);
          toast.dismiss("rclone-login-scan");
        }
      }, 2000);
    } catch (e: any) {
      setIsConnectingRclone(false);
      toast.error(e.message || "Failed to start Google sign-in", { id: "rclone-login-scan" });
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetch("/api/tmdb/config")
        .then((r) => r.json())
        .then((t) => {
          if (t.hasCustomTmdb) setTmdbSaved(true);
        })
        .catch(() => {});
      fetch("/api/rclone/status")
        .then((r) => r.json())
        .then((d) => {
          const isConfigured = Boolean(d.configured && d.hasRefreshToken);
          setRcloneConfigured(isConfigured);
          if (isConfigured && d.accessToken) {
            setLiveCredentialInput(d.accessToken);
            localStorage.setItem("cloudstreamx_token", d.accessToken);
          }
        })
        .catch(() => {});
      if (selectedDriveKey === "terabox" && !teraboxRoot && !isScanningTerabox) {
        handleScanTerabox();
      } else if (selectedDriveKey === "onedrive" && !onedriveRoot && !isScanningOnedrive) {
        handleScanOnedrive();
      } else if (selectedDriveKey === "blomp" && !blompRoot && !isScanningBlomp) {
        handleScanBlomp();
      }
    }
  }, [isOpen, selectedDriveKey]);
  const [isScanningLive, setIsScanningLive] = useState(false);
  const [liveScannedRoot, setLiveScannedRoot] = useState<ICloudFileNode | null>(() => {
    try {
      const saved = localStorage.getItem("cloudstreamx_scanned_root");
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [showLiveScanner, setShowLiveScanner] = useState(() => {
    return !localStorage.getItem("cloudstreamx_scanned_root");
  });

  type SavedGdriveFolder = { id: string; url: string; name: string };
  const [savedGdriveFolders, setSavedGdriveFolders] = useState<SavedGdriveFolder[]>(() => {
    try {
      const raw = localStorage.getItem("cloudstreamx_saved_gdrive_folders");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
      const existingUrl = localStorage.getItem("cloudstreamx_folder_url") || "";
      const existingId = GoogleDriveService.extractFolderId(existingUrl) || existingUrl;
      if (existingId) {
        return [{ id: existingId, url: existingUrl || existingId, name: `Folder ${existingId.slice(0, 6)}` }];
      }
    } catch {}
    return [];
  });
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const folderClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gdriveFolderCacheRef = useRef<Record<string, { root: ICloudFileNode; scannedAt: number }>>(
    (() => {
      try {
        const raw = localStorage.getItem("cloudstreamx_gdrive_folder_cache");
        const parsed = raw ? JSON.parse(raw) : {};
        if (parsed && typeof parsed === "object") {
          const activeUrl = localStorage.getItem("cloudstreamx_folder_url") || "";
          const activeId = GoogleDriveService.extractFolderId(activeUrl) || activeUrl;
          const activeRootRaw = localStorage.getItem("cloudstreamx_scanned_root");
          if (activeId && activeRootRaw && !parsed[activeId]) {
            parsed[activeId] = { root: JSON.parse(activeRootRaw), scannedAt: Date.now() };
          }
          return parsed;
        }
      } catch {}
      return {};
    })()
  );

  const saveFolderCacheToStorage = () => {
    try {
      localStorage.setItem(
        "cloudstreamx_gdrive_folder_cache",
        JSON.stringify(gdriveFolderCacheRef.current)
      );
    } catch {}
  };

  const persistGdriveFolders = (next: SavedGdriveFolder[]) => {
    setSavedGdriveFolders(next);
    try {
      localStorage.setItem("cloudstreamx_saved_gdrive_folders", JSON.stringify(next));
    } catch {}
  };

  const handleRenameGdriveFolder = (folderId: string, newName: string) => {
    const clean = newName.trim();
    if (!clean) {
      setRenamingFolderId(null);
      return;
    }
    const updated = savedGdriveFolders.map((f) =>
      f.id === folderId ? { ...f, name: clean } : f
    );
    persistGdriveFolders(updated);

    if (gdriveFolderCacheRef.current[folderId]?.root) {
      gdriveFolderCacheRef.current[folderId].root = {
        ...gdriveFolderCacheRef.current[folderId].root,
        name: `Drive: ${clean}`,
      };
      saveFolderCacheToStorage();
    }

    const activeId = GoogleDriveService.extractFolderId(liveFolderInput) || liveFolderInput.trim();
    if (activeId === folderId && liveScannedRoot) {
      const updatedRoot = { ...liveScannedRoot, name: `Drive: ${clean}` };
      setLiveScannedRoot(updatedRoot);
      try {
        localStorage.setItem("cloudstreamx_scanned_root", JSON.stringify(updatedRoot));
      } catch {}
    }
    setRenamingFolderId(null);
    toast.success(`Renamed folder to "${clean}"`);
  };

  const handleDeleteGdriveFolder = (folderId: string) => {
    const updated = savedGdriveFolders.filter((f) => f.id !== folderId);
    persistGdriveFolders(updated);
    if (gdriveFolderCacheRef.current[folderId]) {
      delete gdriveFolderCacheRef.current[folderId];
      saveFolderCacheToStorage();
    }
    if (renamingFolderId === folderId) setRenamingFolderId(null);
  };

  const [blompRoot, setBlompRoot] = useState<ICloudFileNode | null>(null);
  const [isScanningBlomp, setIsScanningBlomp] = useState(false);

  const handleScanBlomp = async () => {
    setIsScanningBlomp(true);
    try {
      const statusRes = await fetch("/api/blomp/status");
      const statusData = statusRes.ok ? await statusRes.json() : null;
      const accounts: Array<{ email: string }> =
        Array.isArray(statusData?.accounts) && statusData.accounts.length > 0
          ? statusData.accounts
          : statusData?.email
          ? [{ email: statusData.email }]
          : [{ email: "" }];

      const allChildren: ICloudFileNode[] = [];
      const accountFolders: ICloudFileNode[] = [];

      for (const acct of accounts) {
        const acctEmail = (acct.email || "").trim();
        const scanUrl = acctEmail
          ? `/api/blomp/scan?email=${encodeURIComponent(acctEmail)}`
          : "/api/blomp/scan";
        const res = await fetch(scanUrl);
        const data = await res.json();
        if (data.error) {
          if (accounts.length === 1) {
            toast.error("Blomp Scan Notice", { description: data.error });
            return;
          }
          continue;
        }
        const effectiveEmail = (data.email || acctEmail).trim();
        const acctChildren: ICloudFileNode[] = (data.items || []).map((f: any) => ({
          id: f.ID || `blomp:${effectiveEmail || "default"}:${f.Path}`,
          name: f.Name,
          type: "video" as const,
          size: formatFileSize(f.Size ? f.Size.toString() : undefined),
          bytes: f.Size,
          resolution: f.Name.includes("4K") || f.Name.includes("2160p") ? "4K UHD HDR" : f.Name.includes("1080p") ? "1080p FHD" : "720p HD",
          codec: f.Name.toLowerCase().includes("hevc") || f.Name.toLowerCase().includes("x265") ? "HEVC / x265 10bit" : "H.264 / AVC",
          modified: f.ModTime ? f.ModTime.slice(0, 10) : "Recent",
          streamUrl: effectiveEmail ? `blomp://${effectiveEmail}/${f.Path}` : `blomp://${f.Path}`,
        }));

        allChildren.push(...acctChildren);
        const totalAcctBytes = acctChildren.reduce((sum, item) => sum + (item.bytes || 0), 0);
        if (effectiveEmail) {
          useCloudStorageStore.getState().updateDriveUsage(effectiveEmail, totalAcctBytes, totalAcctBytes);
        }
        if (accounts.length > 1) {
          accountFolders.push({
            id: `blomp-acct-${effectiveEmail}`,
            name: effectiveEmail || "Blomp Account",
            type: "folder",
            modified: `${acctChildren.length} files`,
            children: acctChildren,
          });
        }
      }

      const newBlompRoot: ICloudFileNode = {
        id: "blomp-root",
        name: "Blomp Cloud Storage",
        type: "folder",
        modified: "Live",
        children: accounts.length > 1 ? accountFolders : allChildren,
      };
      setBlompRoot(newBlompRoot);
      setCurrentPath([]);

      if (allChildren.length > 0) {
        const rawMovies: ICloudMovie[] = allChildren.map((item) => ({
          id: item.id,
          title: item.name,
          year: new Date().getFullYear(),
          backdrop: "https://images.unsplash.com/photo-1574375927938-d5a98e8ffe85?w=1280&q=80",
          poster: "https://images.unsplash.com/photo-1536440136628-849c177e76a1?w=500&q=80",
          overview: "",
          source: "blomp",
          sourceLabel: "Blomp Cloud",
          resolution: (item.resolution?.includes("4K")
            ? "4K HDR"
            : item.resolution?.includes("1080")
            ? "1080p 60fps"
            : "720p") as any,
          codec: item.codec || "HEVC",
          fileSize: item.size || "Cloud",
          duration: item.duration || "02:00:00",
          streamUrl: item.streamUrl || `blomp://${item.name}`,
          progress: 0,
        }));
        const enriched = await MovieMetadataService.enrichMovies(rawMovies);
        useCloudStorageStore.getState().setMoviesForSource("blomp", enriched);
        window.dispatchEvent(new Event("cloudstreamx:metadata-updated"));
      } else {
        useCloudStorageStore.getState().setMoviesForSource("blomp", []);
        window.dispatchEvent(new Event("cloudstreamx:metadata-updated"));
      }
      toast.success(`Loaded ${allChildren.length} videos from Blomp!`);
    } catch (e: any) {
      toast.error(e.message || "Blomp scan failed");
    } finally {
      setIsScanningBlomp(false);
    }
  };

  const [onedriveRoot, setOnedriveRoot] = useState<ICloudFileNode | null>(null);
  const [isScanningOnedrive, setIsScanningOnedrive] = useState(false);

  const handleScanOnedrive = async () => {
    setIsScanningOnedrive(true);
    try {
      const res = await fetch("/api/onedrive/scan");
      const data = await res.json();
      if (data.error) {
        toast.error("OneDrive Scan Notice", { description: data.error });
        return;
      }
      const children: ICloudFileNode[] = (data.items || []).map((f: any) => ({
        id: f.ID || `onedrive:${f.Path}`,
        name: f.Name,
        type: "video" as const,
        size: formatFileSize(f.Size ? f.Size.toString() : undefined),
        bytes: f.Size,
        resolution: f.Name.includes("4K") || f.Name.includes("2160p") ? "4K UHD HDR" : f.Name.includes("1080p") ? "1080p FHD" : "720p HD",
        codec: f.Name.toLowerCase().includes("hevc") || f.Name.toLowerCase().includes("x265") ? "HEVC / x265 10bit" : "H.264 / AVC",
        modified: f.ModTime ? f.ModTime.slice(0, 10) : "Recent",
        streamUrl: `onedrive://${f.Path}`,
      }));

      const newOnedriveRoot: ICloudFileNode = {
        id: "onedrive-root",
        name: "Microsoft OneDrive",
        type: "folder",
        modified: "Live",
        children,
      };
      setOnedriveRoot(newOnedriveRoot);
      setCurrentPath([]);

      const totalBytes = children.reduce((sum, item) => sum + (item.bytes || 0), 0);
      useCloudStorageStore.getState().updateDriveUsage("onedrive", totalBytes, totalBytes);

      if (children.length > 0) {
        const rawMovies: ICloudMovie[] = children.map((item) => ({
          id: item.id,
          title: item.name,
          year: new Date().getFullYear(),
          backdrop: "https://images.unsplash.com/photo-1574375927938-d5a98e8ffe85?w=1280&q=80",
          poster: "https://images.unsplash.com/photo-1536440136628-849c177e76a1?w=500&q=80",
          overview: "",
          source: "onedrive",
          sourceLabel: "OneDrive",
          resolution: (item.resolution?.includes("4K")
            ? "4K HDR"
            : item.resolution?.includes("1080")
            ? "1080p 60fps"
            : "720p") as any,
          codec: item.codec || "HEVC",
          fileSize: item.size || "Cloud",
          duration: item.duration || "02:00:00",
          streamUrl: item.streamUrl || `onedrive://${item.name}`,
          progress: 0,
        }));
        const enriched = await MovieMetadataService.enrichMovies(rawMovies);
        useCloudStorageStore.getState().setMoviesForSource("onedrive", enriched);
        window.dispatchEvent(new Event("cloudstreamx:metadata-updated"));
      } else {
        useCloudStorageStore.getState().setMoviesForSource("onedrive", []);
        window.dispatchEvent(new Event("cloudstreamx:metadata-updated"));
      }
      toast.success(`Loaded ${children.length} videos from OneDrive!`);
    } catch (e: any) {
      toast.error(e.message || "OneDrive scan failed");
    } finally {
      setIsScanningOnedrive(false);
    }
  };

  const [teraboxRoot, setTeraboxRoot] = useState<ICloudFileNode | null>(null);
  const [isScanningTerabox, setIsScanningTerabox] = useState(false);

  const handleScanTerabox = async () => {
    setIsScanningTerabox(true);
    try {
      const res = await fetch("/api/terabox/scan");
      const data = await res.json();
      if (data.error) {
        toast.error("TeraBox Scan Notice", { description: data.error });
        return;
      }
      const items: any[] = Array.isArray(data.items) ? data.items : [];
      const rootNodeBuilt: ICloudFileNode = {
        id: "terabox-root",
        name: "TeraBox Cloud",
        type: "folder",
        children: [],
      };
      const folderMap = new Map<string, ICloudFileNode>();
      folderMap.set("", rootNodeBuilt);

      const getOrCreateFolder = (dirParts: string[]): ICloudFileNode => {
        let curPath = "";
        let parent = rootNodeBuilt;
        for (const part of dirParts) {
          curPath = `${curPath}/${part}`;
          let folder = folderMap.get(curPath);
          if (!folder) {
            folder = {
              id: `terabox-dir:${curPath}`,
              name: part,
              type: "folder",
              children: [],
            };
            folderMap.set(curPath, folder);
            parent.children = parent.children || [];
            parent.children.push(folder);
          }
          parent = folder;
        }
        return parent;
      };

      const flatFiles: ICloudFileNode[] = [];
      for (const f of items) {
        const cleanPath = String(f.Path || f.Name || "").replace(/^\/+/, "");
        const parts = cleanPath.split("/").filter(Boolean);
        const fileName = parts.pop() || f.Name || "Video";
        const parentFolder = getOrCreateFolder(parts);
        const fileNode: ICloudFileNode = {
          id: f.ID || `terabox:${f.Path}`,
          name: fileName,
          type: "file",
          size: `${((f.Size || 0) / (1024 * 1024 * 1024)).toFixed(2)} GB`,
          bytes: Number(f.Size || 0),
          quality: fileName.toLowerCase().includes("4k") ? "4K UHD" : "1080p HD",
          codec: fileName.toLowerCase().includes("265") || fileName.toLowerCase().includes("hevc") ? "HEVC" : "H.264",
          audio: "AAC",
          streamUrl: `terabox://${f.Path}`,
        };
        parentFolder.children = parentFolder.children || [];
        parentFolder.children.push(fileNode);
        flatFiles.push(fileNode);
      }

      setTeraboxRoot(rootNodeBuilt);
      setCurrentPath([]);

      const totalBytes = flatFiles.reduce((sum, item) => sum + (item.bytes || 0), 0);
      useCloudStorageStore.getState().updateDriveUsage("terabox", totalBytes, Math.max(totalBytes, 1024 * 1024 * 1024 * 1024));

      if (flatFiles.length > 0) {
        const rawTb: ICloudMovie[] = flatFiles.map((item) => ({
          id: item.id,
          title: item.name.replace(/\.(mp4|mkv|avi|mov|wmv|webm)$/i, "").replace(/[._]/g, " "),
          overview: `Direct stream from TeraBox (${item.size || ""}).`,
          poster: "",
          backdrop: "",
          rating: 8.1,
          year: 2026,
          duration: "02:10:00",
          genre: "TeraBox Media",
          source: "terabox",
          sourceLabel: "TeraBox",
          resolution: item.quality || "1080p HD",
          quality: item.quality || "1080p HD",
          codec: item.codec || "H.264",
          fileSize: item.size || "",
          bytes: item.bytes || 0,
          mimeType: "video/mp4",
          fileId: item.id,
          isSeries: false,
          streamUrl: item.streamUrl || `terabox:///${item.name}`,
        }));
        const enriched = await MovieMetadataService.enrichMovies(rawTb);
        useCloudStorageStore.getState().setMoviesForSource("terabox", enriched);
      } else {
        useCloudStorageStore.getState().setMoviesForSource("terabox", []);
      }

      toast.success(`Loaded ${flatFiles.length} videos from TeraBox!`);
    } catch (e: any) {
      toast.error(e.message || "TeraBox scan failed");
    } finally {
      setIsScanningTerabox(false);
    }
  };

  const baseRootNode: ICloudFileNode =
    MOCK_DRIVE_TREES[selectedDriveKey] || MOCK_DRIVE_TREES["gdrive"] || EMPTY_ROOT;
  const rootNode: ICloudFileNode =
    selectedDriveKey === "gdrive" && liveScannedRoot
      ? liveScannedRoot
      : selectedDriveKey === "blomp" && blompRoot
      ? blompRoot
      : selectedDriveKey === "onedrive" && onedriveRoot
      ? onedriveRoot
      : selectedDriveKey === "terabox" && teraboxRoot
      ? teraboxRoot
      : baseRootNode;

  const currentNode: ICloudFileNode =
    currentPath.length > 0 ? (currentPath[currentPath.length - 1] ?? rootNode) : rootNode;

  const currentItems = currentNode?.children || [];

  const handleOpenSavedFolder = (folder: SavedGdriveFolder) => {
    const cached = gdriveFolderCacheRef.current[folder.id];
    if (cached?.root) {
      const updatedRoot = { ...cached.root, name: `Drive: ${folder.name}` };
      setLiveFolderInput(folder.url);
      setLiveScannedRoot(updatedRoot);
      setCurrentPath([]);
      setShowLiveScanner(false);
      try {
        localStorage.setItem("cloudstreamx_folder_url", folder.url);
        localStorage.setItem("cloudstreamx_scanned_root", JSON.stringify(updatedRoot));
      } catch {}
      return;
    }
    handleScanLiveFolder(folder.url);
  };

  const handleScanLiveFolder = async (overrideUrl?: string) => {
    const targetInput = (typeof overrideUrl === "string" ? overrideUrl : liveFolderInput).trim();
    if (!targetInput) {
      toast.error("Please enter a Google Drive folder link or folder ID");
      return;
    }
    if (typeof overrideUrl === "string") {
      setLiveFolderInput(targetInput);
    }
    if (!rcloneConfigured) {
      toast.info("Google Drive Sign-In Required", {
        description: "Opening Google authentication window. Please authorize to continue.",
      });
      handleConnectRclone();
      return;
    }
    setIsScanningLive(true);
    try {
      const res = await fetch(`/api/rclone/scan?folderId=${encodeURIComponent(targetInput)}`);
      const data = await res.json();
      if (!data.items || data.items.length === 0) {
        if (data.error && (data.error.includes("empty token") || data.error.includes("reconnect") || data.error.includes("Failed to create file system"))) {
          setRcloneConfigured(false);
          toast.error("Google Drive Authentication Expired", {
            description: "Launching Google authorization tab...",
          });
          handleConnectRclone();
        } else {
          // Prune stale movie banners & separate metadata folder when Drive folder is empty
          setLiveScannedRoot(null);
          try {
            localStorage.removeItem("cloudstreamx_scanned_root");
          } catch {}
          useCloudStorageStore.getState().setMoviesForSource("gdrive", []);
          fetch("/api/cloud-metadata/sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ movies: [], scannedRoot: null }),
          }).catch(() => {});
          window.dispatchEvent(new Event("cloudstreamx:metadata-updated"));
          toast.warning("No files found in this folder", {
            description: data.error || "Cleared previous movie banners because Drive folder is empty.",
            duration: 7000,
          });
        }
      } else {
        const children: ICloudFileNode[] = data.items.map((f: any) => {
          const isFolder = Boolean(f.IsDir);
          const fullPath = f.Path || f.Name;
          const encodedPath = fullPath.split("/").map(encodeURIComponent).join("/");

          return {
            id: f.ID || fullPath,
            name: f.Name,
            type: (isFolder ? "folder" : "video") as "folder" | "video",
            size: isFolder ? undefined : formatFileSize(f.Size ? f.Size.toString() : undefined),
            bytes: f.Size,
            resolution: f.Name.includes("4K") || f.Name.includes("2160p") ? "4K UHD HDR" : f.Name.includes("1080p") ? "1080p FHD" : "720p HD",
            codec: f.Name.toLowerCase().includes("hevc") || f.Name.toLowerCase().includes("x265") ? "HEVC / x265 10bit" : "H.264 / AVC",
            modified: f.ModTime ? f.ModTime.slice(0, 10) : "Recent",
            streamUrl: isFolder ? undefined : `http://127.0.0.1:8080/${encodedPath}`,
            folderPath: isFolder ? fullPath : undefined,
          };
        });

        const scannedFolderId = GoogleDriveService.extractFolderId(targetInput) || targetInput;
        const existingFolder = savedGdriveFolders.find((f) => f.id === scannedFolderId);
        const folderDisplayName = existingFolder?.name || `Folder ${scannedFolderId.slice(0, 6)}`;
        const nextSaved = existingFolder
          ? savedGdriveFolders.map((f) =>
              f.id === scannedFolderId ? { ...f, url: targetInput } : f
            )
          : [...savedGdriveFolders, { id: scannedFolderId, url: targetInput, name: folderDisplayName }];
        persistGdriveFolders(nextSaved);

        const newRoot: ICloudFileNode = {
          id: "live-folder-root",
          name: `Drive: ${folderDisplayName}`,
          type: "folder",
          modified: "Live",
          children,
        };
        gdriveFolderCacheRef.current[scannedFolderId] = {
          root: newRoot,
          scannedAt: Date.now(),
        };
        saveFolderCacheToStorage();
        setLiveScannedRoot(newRoot);
        setCurrentPath([]);
        try {
          localStorage.setItem("cloudstreamx_folder_url", targetInput);
          localStorage.setItem("cloudstreamx_scanned_root", JSON.stringify(newRoot));
        } catch {
          // Ignore quota
        }
        setShowLiveScanner(false);

        // Sync scanned folder size into Cloud Storage capacity dashboard
        const totalScannedBytes = children.reduce((sum, item) => sum + (item.bytes || 0), 0);
        const gdrive = useCloudStorageStore.getState().drives.find((d) => d.type === "gdrive");
        if (gdrive) {
          useCloudStorageStore.getState().updateDriveUsage(gdrive.id, totalScannedBytes, totalScannedBytes);
        } else {
          useCloudStorageStore.getState().connectDrive("gdrive", {
            name: "Google Drive",
            accountEmail: newRoot.name || "Google Drive Shared Folder",
            usedBytes: totalScannedBytes,
            totalBytes: totalScannedBytes,
            speedProfile: "⚡ Direct Cloud Stream (0ms Buffering)",
          });
        }

        // Smart TMDB Search + Temporary Fallback + Save to Separate App Metadata Folder
        const rawMovies: ICloudMovie[] = children
          .filter((item) => item.type === "video")
          .map((item) => ({
            id: item.id,
            title: item.name,
            year: new Date().getFullYear(),
            backdrop: "https://images.unsplash.com/photo-1574375927938-d5a98e8ffe85?w=1280&q=80",
            poster: "https://images.unsplash.com/photo-1536440136628-849c177e76a1?w=500&q=80",
            overview: "",
            source: "gdrive",
            sourceLabel: "Google Drive",
            resolution: (item.resolution?.includes("4K")
              ? "4K HDR"
              : item.resolution?.includes("1080")
              ? "1080p 60fps"
              : "720p") as any,
            codec: item.codec || "HEVC",
            fileSize: item.size || "Cloud",
            duration: item.duration || "02:00:00",
            streamUrl: item.streamUrl || `https://drive.google.com/file/d/${item.id}/view`,
            progress: 0,
          }));

        let enrichedMovies = rawMovies;
        try {
          enrichedMovies = await MovieMetadataService.enrichMovies(rawMovies);
        } catch {}

        // Save folder URL into persistent list of scanned Google Drive folders (never overwrite previous folders!)
        try {
          const folderUrlTrimmed = liveFolderInput.trim();
          const prevListRaw = localStorage.getItem("cloudstreamx_folder_urls");
          const prevList: string[] = prevListRaw ? JSON.parse(prevListRaw) : [];
          const prevSingle = localStorage.getItem("cloudstreamx_folder_url");
          if (prevSingle && !prevList.includes(prevSingle)) prevList.push(prevSingle);
          if (folderUrlTrimmed && !prevList.includes(folderUrlTrimmed)) prevList.push(folderUrlTrimmed);
          localStorage.setItem("cloudstreamx_folder_urls", JSON.stringify(prevList));
        } catch {}

        // Merge with existing Google Drive movies instead of replacing them
        const prevGdriveMovies = useCloudStorageStore
          .getState()
          .movies.filter((m) => m.source === "gdrive");
        const mergedGdrive = [...prevGdriveMovies];
        for (const m of enrichedMovies) {
          const idx = mergedGdrive.findIndex((p) => p.id === m.id || p.streamUrl === m.streamUrl);
          if (idx >= 0) mergedGdrive[idx] = m;
          else mergedGdrive.push(m);
        }

        useCloudStorageStore.getState().setMoviesForSource("gdrive", mergedGdrive);
        fetch("/api/cloud-metadata/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ movies: useCloudStorageStore.getState().movies, scannedRoot: newRoot }),
        }).catch(() => {});
        window.dispatchEvent(new Event("cloudstreamx:metadata-updated"));

        toast.success(`Successfully loaded ${children.length} items from Google Drive!`, {
          description: `Matched ${enrichedMovies.length} movies via smart TMDB search & saved metadata.`,
        });
      }
    } catch (err: any) {
      toast.error("Google Drive Scan Error", {
        description: err.message || "Could not scan folder via Rclone.",
      });
    } finally {
      setIsScanningLive(false);
    }
  };

  const [directVideoInput, setDirectVideoInput] = useState("");

  const handlePlayDirectVideo = () => {
    if (!directVideoInput.trim()) {
      toast.error("Please enter a direct video or Google Drive file URL");
      return;
    }
    let url = directVideoInput.trim();
    const gdriveFileMatch = url.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    const fileId = gdriveFileMatch?.[1];
    const videoTitle = fileId
      ? `Cloud Stream (${fileId.slice(0, 10)})`
      : "Direct Stream Video";
    if (fileId) {
      url = `https://drive.google.com/file/d/${fileId}/preview`;
    }
    setSelectedWatchLink(url, videoTitle);
    try {
      localStorage.setItem("cloudstreamx_active_video_title", videoTitle);
    } catch {}
    toast.success("Streaming Movie from Google Drive", {
      description: "Launching CloudStreamX Full Cinema Player...",
    });
    onClose();
  };

  // Filter items
  const filteredItems = currentItems.filter((item) =>
    item.name.toLowerCase().includes(searchFilter.toLowerCase())
  );

  // Folder navigation with dynamic Rclone subfolder loading
  const handleOpenFolder = async (folder: ICloudFileNode) => {
    if (!folder.children || folder.children.length === 0) {
      const folderTarget = (folder as any).folderPath || folder.name;
      try {
        const res = await fetch(`/api/rclone/scan?path=${encodeURIComponent(folderTarget)}`);
        const data = await res.json();
        if (data.items && data.items.length > 0) {
          folder.children = data.items.map((f: any) => {
            const isFolder = Boolean(f.IsDir);
            const fullPath = `${folderTarget}/${f.Name}`;
            const encodedPath = fullPath.split("/").map(encodeURIComponent).join("/");
            return {
              id: f.ID || fullPath,
              name: f.Name,
              type: (isFolder ? "folder" : "video") as "folder" | "video",
              size: isFolder ? undefined : formatFileSize(f.Size ? f.Size.toString() : undefined),
              bytes: f.Size,
              resolution: f.Name.includes("4K") || f.Name.includes("2160p") ? "4K UHD HDR" : f.Name.includes("1080p") ? "1080p FHD" : "720p HD",
              codec: f.Name.toLowerCase().includes("hevc") || f.Name.toLowerCase().includes("x265") ? "HEVC / x265 10bit" : "H.264 / AVC",
              modified: f.ModTime ? f.ModTime.slice(0, 10) : "Recent",
              streamUrl: isFolder ? undefined : `http://127.0.0.1:8080/${encodedPath}`,
              folderPath: isFolder ? fullPath : undefined,
            };
          });
        }
      } catch (err) {
        console.warn("Subfolder fetch notice:", err);
      }
    }
    setCurrentPath([...currentPath, folder]);
    setSearchFilter("");
  };

  const handleNavigateBreadcrumb = (index: number) => {
    if (index === -1) {
      setCurrentPath([]);
    } else {
      setCurrentPath(currentPath.slice(0, index + 1));
    }
    setSearchFilter("");
  };

  const handleGoBack = () => {
    if (currentPath.length > 0) {
      setCurrentPath(currentPath.slice(0, currentPath.length - 1));
    }
  };

  // Play video immediately
  const handlePlayVideo = (file: ICloudFileNode) => {
    if (!file.streamUrl) return;

    const parsedMeta = MovieMetadataService.parseMovieFilename(file.name);
    let cleanTitle = parsedMeta.title || file.name;
    if (/nobita|undersea\s*devil/i.test(file.name)) {
      cleanTitle = "Doraemon: New Nobita and the Castle of the Undersea Devil";
    } else if (/dhurandhar/i.test(file.name)) {
      cleanTitle = "Dhurandhar";
    }

    setSelectedWatchLink(file.streamUrl, cleanTitle);
    try {
      localStorage.setItem("cloudstreamx_active_video_title", cleanTitle);
      if (file.id && file.id !== "empty-root" && file.id !== "live-folder-root") {
        localStorage.setItem("cloudstreamx_active_file_id", file.id);
      }
    } catch {}
    toast.success(`Now Streaming: ${cleanTitle}`, {
      description: `Resolution: ${file.resolution || "Direct File"} • Buffer: Temporary Chunk Cache Active`,
    });
    onClose();
  };

  // Match file to rich movie preview
  const handleOpenMovieInfo = (file: ICloudFileNode) => {
    const matchedMovie = movies.find(
      (m) =>
        m.title.toLowerCase().includes(file.name.slice(0, 8).toLowerCase()) ||
        file.name.toLowerCase().includes(m.title.toLowerCase())
    );

    if (matchedMovie && onSelectMovieToPreview) {
      onSelectMovieToPreview(matchedMovie);
      onClose();
    } else {
      handlePlayVideo(file);
    }
  };

  // Probing single video stream using Method 1 FFprobe
  const handleProbeItem = async (file: ICloudFileNode, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!file.streamUrl) {
      toast.error("No stream URL available for this file");
      return null;
    }

    setProbingIds((prev) => ({ ...prev, [file.id]: true }));
    try {
      const profile = await VideoProbeService.probeVideo(file.streamUrl);
      setProbedMap((prev) => {
        const next = { ...prev, [file.id]: profile };
        try {
          localStorage.setItem("cloudstreamx_probed_cache", JSON.stringify(next));
        } catch {}
        return next;
      });
      setInspectModalItem((current) =>
        current && current.file.id === file.id
          ? { ...current, profile }
          : current
      );
      toast.success(`Method 1 Probed: ${profile.resolution}`, {
        description: `${profile.codec} • ${profile.fps} • ${profile.bitrate} • ${profile.fileSize || file.size}`,
      });
      return profile;
    } catch (err: any) {
      toast.error("Probe Inspection Failed", {
        description: err.message || "Could not read video container headers.",
      });
      return null;
    } finally {
      setProbingIds((prev) => ({ ...prev, [file.id]: false }));
    }
  };

  // Bulk probe all video files in current view
  const handleProbeAll = async () => {
    const videoItems = currentItems.filter((i) => i.type === "video" && i.streamUrl);
    if (videoItems.length === 0) {
      toast.info("No video files to inspect in this folder");
      return;
    }
    setIsProbingAll(true);
    let count = 0;
    for (const item of videoItems) {
      if (!probedMap[item.id]) {
        await handleProbeItem(item);
        count++;
      }
    }
    setIsProbingAll(false);
    toast.success(`Completed Method 1 inspection for ${count} videos!`);
  };

  // Open detailed quality inspection modal
  const handleOpenDetails = (file: ICloudFileNode, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const existing = probedMap[file.id];
    setInspectModalItem({ file, profile: existing });
    if (!existing && file.streamUrl) {
      handleProbeItem(file);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-4xl w-[95vw] bg-zinc-950 border border-zinc-800 text-white rounded-3xl p-6 shadow-2xl overflow-y-auto kinnema-scrollbar flex flex-col max-h-[85vh]">
        {/* Header with Drive Selector */}
        <DialogHeader className="pb-3 border-b border-zinc-800/80">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
                <FolderOpen className="w-5 h-5" />
              </div>
              <div>
                <DialogTitle className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
                  Drive Folder Explorer
                  <Badge variant="outline" className="text-[10px] border-emerald-500/30 text-emerald-400 font-bold">
                    DIRECT CLOUD STREAMING
                  </Badge>
                </DialogTitle>
                <DialogDescription className="text-xs text-zinc-400">
                  Select any movie file in your cloud folders to stream instantly with 0ms buffering.
                </DialogDescription>
              </div>
            </div>

            {/* Cloud Drive Switcher & Live Folder Scanner */}
            <div className="flex flex-wrap items-center gap-1.5 bg-zinc-900 border border-zinc-800 p-1 rounded-xl">
              <button
                onClick={() => {
                  setSelectedDriveKey("gdrive");
                  setCurrentPath([]);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                  selectedDriveKey === "gdrive"
                    ? "bg-emerald-500 text-black shadow-md shadow-emerald-500/20"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                <HardDrive className="w-3.5 h-3.5" />
                Google Drive
              </button>

              <button
                onClick={() => {
                  setSelectedDriveKey("blomp");
                  setCurrentPath([]);
                  setSearchFilter("");
                  handleScanBlomp();
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                  selectedDriveKey === "blomp"
                    ? "bg-amber-500 text-black shadow-md shadow-amber-500/20"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                {isScanningBlomp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Cloud className="w-3.5 h-3.5" />}
                Blomp
              </button>

              <button
                onClick={() => {
                  setSelectedDriveKey("onedrive");
                  setCurrentPath([]);
                  setSearchFilter("");
                  handleScanOnedrive();
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                  selectedDriveKey === "onedrive"
                    ? "bg-blue-500 text-white shadow-md shadow-blue-500/20"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                {isScanningOnedrive ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Cloud className="w-3.5 h-3.5" />}
                OneDrive
              </button>
            </div>
          </div>

          {/* Google Drive Tab Features (Folder Scanner, Direct Video Streamer, TMDB Config) */}
          {selectedDriveKey === "gdrive" && (
            <div className="mt-3 p-3.5 rounded-2xl bg-zinc-900/90 border border-emerald-500/30 flex flex-col gap-3 animate-in fade-in duration-200">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1.5">
                  <LinkIcon className="w-3.5 h-3.5" />
                  Live Google Drive Folder Scanner
                </span>
                {rcloneConfigured ? (
                  <span className="text-[11px] text-emerald-400 font-bold flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5" />
                    Connected via Rclone • Ready to Stream
                  </span>
                ) : (
                  <button
                    onClick={handleConnectRclone}
                    disabled={isConnectingRclone}
                    className="text-[11px] bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 font-bold px-2.5 py-1 rounded-full flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    {isConnectingRclone ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <HardDrive className="w-3.5 h-3.5 text-amber-400" />}
                    {isConnectingRclone ? "Connecting to Google..." : "Connect Google Drive (1-Click)"}
                  </button>
                )}
              </div>

              {/* Folder URL input - No manual token needed! */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <div className="sm:col-span-10 relative">
                  <Input
                    placeholder="Paste your Google Drive Folder URL or Folder ID (e.g. 1Hmf0nivdFFSFCzqMPM...)"
                    value={liveFolderInput}
                    onChange={(e) => setLiveFolderInput(e.target.value)}
                    className="h-9 text-xs bg-zinc-950 border-zinc-800 text-white placeholder:text-zinc-500 focus-visible:ring-emerald-500"
                  />
                </div>
                <div className="sm:col-span-2 flex items-center gap-1.5">
                  <Button
                    size="sm"
                    onClick={() => handleScanLiveFolder()}
                    disabled={isScanningLive}
                    className="h-9 text-xs bg-emerald-500 hover:bg-emerald-400 text-black font-extrabold w-full gap-1.5 shadow-md shadow-emerald-500/20"
                  >
                    {isScanningLive ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FolderSearch className="w-3.5 h-3.5" />
                    )}
                    {isScanningLive ? "Scanning..." : "Scan"}
                  </Button>
                  {liveScannedRoot && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setLiveScannedRoot(null);
                        setCurrentPath([]);
                        try {
                          localStorage.removeItem("cloudstreamx_scanned_root");
                        } catch {}
                        setShowLiveScanner(true);
                        toast.info("Cleared scanned folders");
                      }}
                      className="h-8 px-2 text-zinc-400 hover:text-white"
                      title="Clear scanned library"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
              </div>

              {/* Mode B: Direct Single Video Link Streamer */}
              <div className="pt-2 border-t border-zinc-800/80 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <span className="text-[11px] text-zinc-400 shrink-0 font-medium flex items-center gap-1">
                  <FileVideo className="w-3.5 h-3.5 text-cyan-400" />
                  Or Stream Single Video URL:
                </span>
                <Input
                  placeholder="Paste Google Drive File link (https://drive.google.com/file/d/...) or direct .mp4 / .mkv stream URL"
                  value={directVideoInput}
                  onChange={(e) => setDirectVideoInput(e.target.value)}
                  className="h-8 text-xs bg-zinc-950 border-zinc-800 text-white placeholder:text-zinc-500 flex-1"
                />
                <Button
                  size="sm"
                  onClick={handlePlayDirectVideo}
                  className="h-8 text-xs bg-cyan-500 hover:bg-cyan-600 text-black font-bold shrink-0 gap-1"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Stream Movie
                </Button>
              </div>
            </div>
          )}
        </DialogHeader>

        {/* Saved Google Drive Folders Bar (Click to open, Double-click to rename) */}
        {selectedDriveKey === "gdrive" && (
          <div className="pt-2.5 pb-1 flex flex-wrap items-center gap-2 border-b border-zinc-900/80">
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mr-1">
              Folders:
            </span>
            {savedGdriveFolders.map((folder) => {
              const activeFolderId =
                GoogleDriveService.extractFolderId(liveFolderInput) || liveFolderInput.trim();
              const isActive = activeFolderId === folder.id && Boolean(liveScannedRoot);

              if (renamingFolderId === folder.id) {
                return (
                  <div
                    key={folder.id}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-900 border border-emerald-500/60"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <input
                      autoFocus
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onBlur={() => handleRenameGdriveFolder(folder.id, renameDraft)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleRenameGdriveFolder(folder.id, renameDraft);
                        } else if (e.key === "Escape") {
                          setRenamingFolderId(null);
                        }
                      }}
                      className="w-32 bg-transparent text-xs font-semibold text-white outline-none"
                    />
                  </div>
                );
              }

              return (
                <div
                  key={folder.id}
                  className={`group inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold transition-all select-none cursor-pointer ${
                    isActive
                      ? "bg-emerald-500/15 border-emerald-500/50 text-emerald-300 shadow-sm"
                      : "bg-zinc-900/80 hover:bg-zinc-800 border-zinc-800 text-zinc-300"
                  }`}
                  title="Click to open folder • Double-click to rename"
                  onClick={() => {
                    if (folderClickTimerRef.current) {
                      clearTimeout(folderClickTimerRef.current);
                    }
                    folderClickTimerRef.current = setTimeout(() => {
                      folderClickTimerRef.current = null;
                      handleOpenSavedFolder(folder);
                    }, 220);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (folderClickTimerRef.current) {
                      clearTimeout(folderClickTimerRef.current);
                      folderClickTimerRef.current = null;
                    }
                    setRenamingFolderId(folder.id);
                    setRenameDraft(folder.name);
                  }}
                >
                  {isActive ? (
                    <FolderOpen className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <Folder className="w-3.5 h-3.5 text-zinc-400 group-hover:text-emerald-400 shrink-0" />
                  )}
                  <span className="max-w-[160px] truncate">{folder.name}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteGdriveFolder(folder.id);
                    }}
                    title="Remove saved folder"
                    className="ml-0.5 opacity-60 hover:opacity-100 hover:text-red-400 transition-opacity cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setShowLiveScanner(true);
                setLiveFolderInput("");
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-dashed border-emerald-500/40 bg-emerald-500/5 hover:bg-emerald-500/15 text-emerald-400 text-xs font-semibold transition-colors cursor-pointer"
            >
              <span>+ Add Folder</span>
            </button>
            {liveScannedRoot && (
              <button
                type="button"
                disabled={isScanningLive}
                onClick={() => handleScanLiveFolder()}
                title="Rescan active Google Drive folder"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-zinc-800 bg-zinc-900/80 hover:bg-zinc-800 text-zinc-300 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className={`w-3 h-3 ${isScanningLive ? "animate-spin text-emerald-400" : ""}`} />
                <span>{isScanningLive ? "Scanning..." : "Rescan"}</span>
              </button>
            )}
            {savedGdriveFolders.length > 0 && (
              <span className="text-[10px] text-zinc-500 ml-auto hidden sm:inline">
                Click to open • Double-click to rename
              </span>
            )}
          </div>
        )}

        {/* Toolbar: Breadcrumbs & Search */}
        <div className="py-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-zinc-900">
          {/* Breadcrumb Trail */}
          <div className="flex items-center gap-1.5 overflow-x-auto text-xs font-semibold py-1 max-w-full">
            <button
              onClick={handleGoBack}
              disabled={currentPath.length === 0}
              title="Go back up"
              className="p-1 rounded-md bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 text-zinc-300 disabled:cursor-not-allowed mr-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => handleNavigateBreadcrumb(-1)}
              onDoubleClick={() => {
                if (selectedDriveKey !== "gdrive") return;
                const activeId =
                  GoogleDriveService.extractFolderId(liveFolderInput) || liveFolderInput.trim();
                const currentFolder = savedGdriveFolders.find((f) => f.id === activeId);
                if (currentFolder) {
                  setRenamingFolderId(currentFolder.id);
                  setRenameDraft(currentFolder.name);
                }
              }}
              title={selectedDriveKey === "gdrive" ? "Double-click folder button above to rename" : undefined}
              className={`hover:text-emerald-400 transition-colors flex items-center gap-1 ${
                currentPath.length === 0 ? "text-emerald-400 font-bold" : "text-zinc-400"
              }`}
            >
              <Cloud className="w-3.5 h-3.5" />
              {selectedDriveKey === "blomp" && !blompRoot
                ? "Blomp Cloud Storage"
                : selectedDriveKey === "onedrive" && !onedriveRoot
                ? "Microsoft OneDrive"
                : selectedDriveKey === "terabox" && !teraboxRoot
                ? "TeraBox Cloud"
                : rootNode?.name || "Root"}
            </button>

            {currentPath.map((node, index) => (
              <div key={node.id} className="flex items-center gap-1.5 shrink-0">
                <ChevronRight className="w-3 h-3 text-zinc-600" />
                <button
                  onClick={() => handleNavigateBreadcrumb(index)}
                  className={`hover:text-emerald-400 transition-colors ${
                    index === currentPath.length - 1
                      ? "text-emerald-400 font-bold"
                      : "text-zinc-400"
                  }`}
                >
                  {node.name}
                </button>
              </div>
            ))}
          </div>

          {/* Quick Search inside folder */}
          <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
            {selectedDriveKey === "onedrive" && (
              <Button
                size="sm"
                variant="outline"
                disabled={isScanningOnedrive}
                onClick={handleScanOnedrive}
                className="h-8 text-xs font-semibold border-blue-500/30 bg-blue-500/10 hover:bg-blue-500/20 text-blue-300 gap-1.5 shrink-0"
              >
                {isScanningOnedrive ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-300" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5 text-blue-300" />
                )}
                {isScanningOnedrive ? "Scanning..." : "Rescan OneDrive"}
              </Button>
            )}
            {selectedDriveKey === "terabox" && (
              <Button
                size="sm"
                variant="outline"
                disabled={isScanningTerabox}
                onClick={handleScanTerabox}
                className="h-8 text-xs font-semibold border-cyan-500/30 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 gap-1.5 shrink-0"
              >
                {isScanningTerabox ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-300" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5 text-cyan-300" />
                )}
                {isScanningTerabox ? "Scanning..." : "Rescan TeraBox"}
              </Button>
            )}
            {selectedDriveKey === "blomp" && (
              <Button
                size="sm"
                variant="outline"
                disabled={isScanningBlomp}
                onClick={handleScanBlomp}
                className="h-8 text-xs font-semibold border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 gap-1.5 shrink-0"
              >
                {isScanningBlomp ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-300" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5 text-amber-300" />
                )}
                {isScanningBlomp ? "Scanning..." : "Rescan Blomp"}
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              disabled={isProbingAll}
              onClick={handleProbeAll}
              className="h-8 text-xs font-semibold border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 gap-1.5 shrink-0"
              title="Inspect quality and stream profiles for all videos in this folder via Method 1 FFprobe"
            >
              {isProbingAll ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
              ) : (
                <Zap className="w-3.5 h-3.5 text-emerald-400" />
              )}
              {isProbingAll ? "Probing Videos..." : "Inspect Streams"}
            </Button>

            <div className="relative w-full sm:w-60 shrink-0">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
              <Input
                placeholder="Search in folder..."
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                className="pl-8 h-8 bg-zinc-900 border-zinc-800 text-xs text-white placeholder:text-zinc-500"
              />
            </div>
          </div>
        </div>

        {/* File and Folder List Content */}
        <div className="flex-1 overflow-y-auto kinnema-scrollbar py-2 space-y-1.5 pr-2 min-h-[200px]">
          {filteredItems.map((item) => {
            if (deletedCopyIds.has(item.id)) return null;
            if (item.type === "folder") {
              const childCount = item.children?.length || 0;
              return (
                <div
                  key={item.id}
                  onClick={() => handleOpenFolder(item)}
                  className="flex items-center justify-between p-3 rounded-2xl bg-zinc-900/50 hover:bg-zinc-900 border border-zinc-800/60 hover:border-zinc-700 transition-all cursor-pointer group select-none"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center group-hover:scale-105 transition-transform">
                      <Folder className="w-4 h-4 fill-amber-400/20" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-white group-hover:text-amber-400 transition-colors">
                        {item.name}
                      </p>
                      <p className="text-[11px] text-zinc-500">
                        {childCount} {childCount === 1 ? "item" : "items"} • Modified {item.modified}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 text-zinc-500 group-hover:text-white transition-colors">
                    <span className="text-xs font-semibold hidden sm:inline">Open Folder</span>
                    <ChevronRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                </div>
              );
            }

            // Video File Row
            const probed = probedMap[item.id];
            const effectiveResolution = probed ? probed.resolution : item.resolution;
            const effectiveSize =
              probed?.fileSize ||
              (item.size === "0.0 GB" && item.bytes ? formatFileSize(item.bytes) : item.size);
            const effectiveCodec = probed ? probed.codec : item.codec;
            const effectiveBitrate = probed ? probed.bitrate : item.bitrate;
            const effectiveFps = probed ? probed.fps : item.fps;
            const effectiveDuration = probed ? probed.runtime : item.duration;
            const effectiveAudio = probed
              ? `${probed.audioCodec || "AAC"} ${probed.channels || ""}`.trim()
              : item.audio;
            const isProbingThis = !!probingIds[item.id];

            return (
              <div
                key={item.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between p-3 rounded-2xl bg-zinc-900/70 hover:bg-zinc-900 border border-zinc-800/80 hover:border-emerald-500/40 transition-all group gap-3"
              >
                <div className="flex items-start sm:items-center gap-3 flex-1 min-w-0">
                  {/* Video Icon / Thumbnail */}
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
                    <FileVideo className="w-4 h-4" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 mb-0.5">
                      <p className="text-xs font-bold text-white group-hover:text-emerald-400 transition-colors truncate">
                        {item.name}
                      </p>
                      {effectiveResolution && (
                        <span
                          className={`text-[9px] font-black px-1.5 py-0.2 rounded ${
                            effectiveResolution.includes("4K")
                              ? "bg-amber-400 text-black font-extrabold"
                              : effectiveResolution.includes("1080p")
                              ? "bg-cyan-400 text-black font-extrabold"
                              : effectiveResolution.includes("720p")
                              ? "bg-emerald-400 text-black font-extrabold"
                              : "bg-zinc-700 text-zinc-300 font-extrabold"
                          }`}
                        >
                          {effectiveResolution}
                        </span>
                      )}
                      {probed && (
                        <span className="text-[9px] font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-1.5 py-0.2 rounded flex items-center gap-1">
                          <CheckCircle2 className="w-2.5 h-2.5" /> Probed
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
                      <span className="font-semibold text-white">{effectiveSize}</span>
                      <span>•</span>
                      <span>{effectiveCodec || "H.264 / AVC"}</span>
                      {effectiveFps && (
                        <>
                          <span>•</span>
                          <span className="text-zinc-300 font-medium">{effectiveFps}</span>
                        </>
                      )}
                      {effectiveBitrate && (
                        <>
                          <span>•</span>
                          <span className="text-emerald-400 font-bold flex items-center gap-0.5">
                            <Zap className="w-2.5 h-2.5" />
                            {effectiveBitrate}
                          </span>
                        </>
                      )}
                      {effectiveDuration && (
                        <>
                          <span>•</span>
                          <span className="text-zinc-400 flex items-center gap-1">
                            <Clock className="w-3 h-3 text-zinc-500" />
                            {effectiveDuration}
                          </span>
                        </>
                      )}
                      {effectiveAudio && (
                        <>
                          <span>•</span>
                          <span className="text-emerald-400 flex items-center gap-1">
                            <Volume2 className="w-3 h-3" />
                            {effectiveAudio}
                          </span>
                        </>
                      )}
                      <span>•</span>
                      <span className="text-zinc-500">Modified {item.modified}</span>
                    </div>
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={isProbingThis}
                    onClick={(e) => handleProbeItem(item, e)}
                    className={`h-8 px-2.5 text-xs font-semibold gap-1.5 transition-all ${
                      probed
                        ? "text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 hover:bg-emerald-500/20"
                        : "text-amber-400 bg-amber-500/10 border border-amber-500/20 hover:bg-amber-500/20"
                    }`}
                    title={
                      probed
                        ? "Method 1: FFprobe Inspected (Click to re-probe)"
                        : "Inspect Stream Quality (Method 1 FFprobe HTTP Range)"
                    }
                  >
                    {isProbingThis ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                    ) : probed ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Zap className="w-3.5 h-3.5 text-amber-400" />
                    )}
                    <span>{isProbingThis ? "Probing..." : probed ? "Probed" : "Inspect"}</span>
                  </Button>

                  <Button
                    size="sm"
                    variant="outline"
                    onClick={(e) => handleOpenDetails(item, e)}
                    className="h-8 text-xs font-bold border-zinc-800 hover:bg-zinc-800 text-zinc-300 gap-1.5"
                  >
                    <Info className="w-3.5 h-3.5 text-zinc-400" />
                    Details
                  </Button>

                  {item.name.includes("[Stream Copy]") && (
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={(e) => handleDeleteStreamCopy(item, e)}
                      className="h-8 text-xs font-bold bg-rose-500/20 hover:bg-rose-600 border border-rose-500/30 text-rose-300 hover:text-white gap-1.5"
                      title="Permanently delete this temporary stream copy from Google Drive"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete Copy
                    </Button>
                  )}

                  <Button
                    size="sm"
                    onClick={() => handlePlayVideo(item)}
                    className="h-8 text-xs font-extrabold bg-emerald-500 hover:bg-emerald-400 text-black gap-1.5 shadow-md shadow-emerald-500/20"
                  >
                    <Play className="w-3.5 h-3.5 fill-black" />
                    Play Now
                  </Button>
                </div>
              </div>
            );
          })}

          {!liveScannedRoot ? (
            <div className="text-center py-20 bg-zinc-900/30 rounded-3xl border border-dashed border-zinc-800 p-8 flex flex-col items-center justify-center">
              <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center mb-3">
                <FolderSearch className="w-7 h-7" />
              </div>
              <p className="text-base font-bold text-white mb-1">No Cloud Folder Loaded</p>
              <p className="text-xs text-zinc-400 max-w-sm mx-auto mb-4 leading-relaxed">
                Enter your Google Drive folder link and credentials in the scanner above, then click <strong>Scan</strong> to load your movies.
              </p>
              {!rcloneConfigured ? (
                <Button
                  size="sm"
                  onClick={handleConnectRclone}
                  disabled={isConnectingRclone}
                  className="bg-emerald-500 hover:bg-emerald-400 text-black font-extrabold text-xs rounded-xl px-5 gap-2 shadow-lg shadow-emerald-500/20"
                >
                  {isConnectingRclone ? <Loader2 className="w-4 h-4 animate-spin" /> : <HardDrive className="w-4 h-4" />}
                  {isConnectingRclone ? "Connecting to Google..." : "Connect Google Drive (1-Click)"}
                </Button>
              ) : (
                <Button
                  size="sm"
                  onClick={() => setShowLiveScanner(true)}
                  className="bg-emerald-500 hover:bg-emerald-600 text-black font-bold text-xs gap-1.5 shadow-md shadow-emerald-500/20"
                >
                  <FolderSearch className="w-4 h-4" />
                  Open Folder Scanner
                </Button>
              )}
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="text-center py-16 bg-zinc-900/30 rounded-2xl border border-dashed border-zinc-800">
              <Folder className="w-10 h-10 text-zinc-600 mx-auto mb-2" />
              <p className="text-sm font-bold text-white">This folder is empty</p>
              <p className="text-xs text-zinc-500 mt-1">
                No video files or subfolders found in this directory.
              </p>
            </div>
          ) : null}
        </div>

        {/* Footer info */}
        <div className="pt-3 border-t border-zinc-900 flex flex-col sm:flex-row items-start sm:items-center justify-between text-xs text-zinc-500 gap-2">
          <div className="flex items-center gap-2">
            <Zap className="w-3.5 h-3.5 text-emerald-400" />
            <span className="text-zinc-400 font-medium">
              Clicking <strong>Play Now</strong> streams with <strong>Temporary Chunk Buffer</strong> (Zero disk waste).
            </span>
          </div>

          <Button variant="ghost" size="sm" onClick={onClose} className="text-xs text-zinc-400 hover:text-white self-end sm:self-auto">
            Close Explorer
          </Button>
        </div>
      </DialogContent>

      {/* Method 1: FFprobe Stream Quality Profile Modal */}
      {inspectModalItem && (
        <Dialog
          open={!!inspectModalItem}
          onOpenChange={(open) => !open && setInspectModalItem(null)}
        >
          <DialogContent className="max-w-2xl bg-zinc-950 border border-zinc-800 text-white rounded-3xl p-6 shadow-2xl z-[220]">
            <DialogHeader className="pb-3 border-b border-zinc-800/80">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
                    <Activity className="w-5 h-5" />
                  </div>
                  <div>
                    <DialogTitle className="text-lg font-bold text-white flex items-center gap-2">
                      Stream Quality Profile
                      <Badge variant="outline" className="text-[10px] border-emerald-500/30 text-emerald-400 font-bold">
                        METHOD 1 ACTIVE
                      </Badge>
                    </DialogTitle>
                    <DialogDescription className="text-xs text-zinc-400 truncate max-w-md">
                      {inspectModalItem.file.name}
                    </DialogDescription>
                  </div>
                </div>
              </div>
            </DialogHeader>

            {/* Inspector Details Grid */}
            <div className="py-4 space-y-4">
              {probingIds[inspectModalItem.file.id] ? (
                <div className="py-12 flex flex-col items-center justify-center gap-3">
                  <Loader2 className="w-8 h-8 animate-spin text-emerald-400" />
                  <p className="text-sm font-semibold text-zinc-300">
                    Probing video stream headers via HTTP range probe...
                  </p>
                  <p className="text-xs text-zinc-500">
                    Reading video codec, bitrate, fps & audio without full download (~2s)
                  </p>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="p-3 rounded-2xl bg-zinc-900/80 border border-zinc-800/80">
                      <span className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold block mb-1">
                        Resolution
                      </span>
                      <span className="text-base font-extrabold text-white">
                        {inspectModalItem.profile?.resolution || inspectModalItem.file.resolution || "1080p FHD"}
                      </span>
                      <span className="text-[10px] text-zinc-400 block mt-0.5">
                        {inspectModalItem.profile?.width && inspectModalItem.profile?.height
                          ? `${inspectModalItem.profile.width} x ${inspectModalItem.profile.height}`
                          : "Standard Display"}
                      </span>
                    </div>

                    <div className="p-3 rounded-2xl bg-zinc-900/80 border border-zinc-800/80">
                      <span className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold block mb-1">
                        Stream Bitrate
                      </span>
                      <span className="text-base font-extrabold text-emerald-400 flex items-center gap-1">
                        <Zap className="w-4 h-4 fill-emerald-400/20" />
                        {inspectModalItem.profile?.bitrate || "Dynamic"}
                      </span>
                      <span className="text-[10px] text-zinc-400 block mt-0.5">
                        Direct CDN Range
                      </span>
                    </div>

                    <div className="p-3 rounded-2xl bg-zinc-900/80 border border-zinc-800/80">
                      <span className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold block mb-1">
                        Video Codec
                      </span>
                      <span className="text-base font-extrabold text-cyan-400">
                        {inspectModalItem.profile?.codec || inspectModalItem.file.codec || "H.264"}
                      </span>
                      <span className="text-[10px] text-zinc-400 block mt-0.5">
                        {inspectModalItem.profile?.pixFmt || "yuv420p"}
                      </span>
                    </div>

                    <div className="p-3 rounded-2xl bg-zinc-900/80 border border-zinc-800/80">
                      <span className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold block mb-1">
                        Frame Rate
                      </span>
                      <span className="text-base font-extrabold text-amber-400">
                        {inspectModalItem.profile?.fps || "30.00 fps"}
                      </span>
                      <span className="text-[10px] text-zinc-400 block mt-0.5">
                        Constant Frame
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="p-3 rounded-2xl bg-zinc-900/60 border border-zinc-800/60">
                      <span className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold block mb-1">
                        Audio Track
                      </span>
                      <span className="text-sm font-bold text-white flex items-center gap-1.5">
                        <Volume2 className="w-4 h-4 text-emerald-400" />
                        {inspectModalItem.profile?.audioCodec || "AAC"} • {inspectModalItem.profile?.channels || "Stereo"}
                      </span>
                    </div>

                    <div className="p-3 rounded-2xl bg-zinc-900/60 border border-zinc-800/60">
                      <span className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold block mb-1">
                        Exact Runtime
                      </span>
                      <span className="text-sm font-bold text-white flex items-center gap-1.5">
                        <Clock className="w-4 h-4 text-cyan-400" />
                        {inspectModalItem.profile?.runtime || inspectModalItem.file.duration || "Direct Stream"}
                      </span>
                    </div>

                    <div className="p-3 rounded-2xl bg-zinc-900/60 border border-zinc-800/60">
                      <span className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold block mb-1">
                        Cloud File Size
                      </span>
                      <span className="text-sm font-bold text-white">
                        {inspectModalItem.profile?.fileSize ||
                          (inspectModalItem.file.bytes ? formatFileSize(inspectModalItem.file.bytes) : inspectModalItem.file.size)}
                      </span>
                    </div>
                  </div>

                  {/* Stream Verification Notice */}
                  <div className="p-3 rounded-2xl bg-emerald-500/5 border border-emerald-500/20 flex items-start gap-2.5 text-xs text-zinc-300">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold text-white block">
                        CloudStreamX Zero-Download Engine Ready
                      </span>
                      <span className="text-zinc-400 text-[11px] leading-relaxed">
                        Headers and moov atom verified via FFprobe HTTP Range request without downloading the full media file.
                        Streaming will buffer dynamically in RAM with zero disk consumption.
                      </span>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Modal Actions */}
            <div className="pt-3 border-t border-zinc-800/80 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => handleProbeItem(inspectModalItem.file)}
                  disabled={probingIds[inspectModalItem.file.id]}
                  className="h-9 text-xs text-amber-400 hover:text-amber-300 hover:bg-zinc-900 gap-1.5"
                >
                  <Zap className="w-3.5 h-3.5" />
                  Re-Probe Stream
                </Button>

                {inspectModalItem.file.streamUrl && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      navigator.clipboard.writeText(inspectModalItem.file.streamUrl || "");
                      toast.success("Stream URL copied to clipboard!");
                    }}
                    className="h-9 text-xs border-zinc-800 hover:bg-zinc-900 text-zinc-300 gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copy URL
                  </Button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setInspectModalItem(null)}
                  className="h-9 text-xs text-zinc-400 hover:text-white"
                >
                  Close
                </Button>

                <Button
                  size="sm"
                  onClick={() => {
                    handlePlayVideo(inspectModalItem.file);
                    setInspectModalItem(null);
                  }}
                  className="h-9 text-xs font-extrabold bg-emerald-500 hover:bg-emerald-400 text-black gap-1.5 shadow-md shadow-emerald-500/20"
                >
                  <Play className="w-3.5 h-3.5 fill-black" />
                  Play Now in Cinema
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </Dialog>
  );
}

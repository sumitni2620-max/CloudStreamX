import { MovieMetadataService } from "./movieMetadata.service";
import { ICloudMovie, useCloudStorageStore } from "../stores/cloudStorage.store";

let isAutoSyncing = false;
let lastAutoSyncAt = 0;

function formatFileSize(bytes?: string | number): string {
  if (!bytes) return "Cloud";
  const b = typeof bytes === "string" ? parseInt(bytes, 10) : bytes;
  if (!b || isNaN(b)) return "Cloud";
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function getPreviousVideoIds(): string[] {
  try {
    const raw = localStorage.getItem("cloudstreamx_scanned_root");
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const ids: string[] = [];
    const walk = (n: any) => {
      if (!n) return;
      if (n.type === "video" && n.id) ids.push(n.id);
      if (Array.isArray(n.children)) n.children.forEach(walk);
    };
    walk(parsed);
    return ids.sort();
  } catch {
    return [];
  }
}

/**
 * Automatically polls the user's scanned Google Drive folder in the background.
 * When a new movie is uploaded or an existing movie is deleted, it immediately
 * fetches TMDB metadata (or temporary fallback), saves to cloud_metadata, and updates banners.
 */
function isPlaybackActive(): boolean {
  if (typeof document === "undefined") return false;
  const videos = Array.from(document.querySelectorAll("video"));
  return videos.some((v) => !v.paused && !v.ended) || videos.length > 0;
}

export async function autoSyncDriveFolder(force = false): Promise<void> {
  if (typeof window === "undefined" || isAutoSyncing) return;
  if (!force && isPlaybackActive()) return;
  const now = Date.now();
  if (!force && now - lastAutoSyncAt < 300_000) return;

  isAutoSyncing = true;
  lastAutoSyncAt = now;

  try {
    const syncGdrive = async () => {
      const singleUrl = (localStorage.getItem("cloudstreamx_folder_url") || "").trim();
      let folderUrls: string[] = [];
      try {
        const saved = JSON.parse(localStorage.getItem("cloudstreamx_folder_urls") || "[]");
        if (Array.isArray(saved)) {
          folderUrls = saved.map((u) => String(u || "").trim()).filter(Boolean);
        }
      } catch {}
      if (singleUrl && !folderUrls.includes(singleUrl)) {
        folderUrls.push(singleUrl);
      }

      try {
        const statusRes = await fetch("/api/rclone/status");
        const status = statusRes.ok ? await statusRes.json() : null;
        if (status?.configured && status?.hasRefreshToken) {
          const store = useCloudStorageStore.getState();
          if (!store.drives.some((d) => d.type === "gdrive")) {
            store.connectDrive("gdrive", {
              name: "Google Drive",
              accountEmail: "Connected via Rclone",
            });
          }

          if (folderUrls.length === 0) return;

          const seenKeys = new Set<string>();
          const items: any[] = [];
          let anySuccess = false;

          for (const url of folderUrls) {
            try {
              const scanRes = await fetch(`/api/rclone/scan?recursive=1&folderId=${encodeURIComponent(url)}`);
              const data = scanRes.ok ? await scanRes.json() : null;
              if (data && !data.error && Array.isArray(data.items)) {
                anySuccess = true;
                for (const f of data.items) {
                  const key = f.ID || f.Path || f.Name;
                  if (key && !seenKeys.has(key)) {
                    seenKeys.add(key);
                    items.push(f);
                  }
                }
              }
            } catch {}
          }

          if (anySuccess) {
            const videoItems = items.filter((f) => !f.IsDir);
            const nextIds = videoItems.map((f) => f.ID || f.Path || f.Name).sort();
            const prevIds = getPreviousVideoIds();
            const existingGdriveCount = useCloudStorageStore
              .getState()
              .movies.filter((m) => m.source === "gdrive").length;

            if (
              force ||
              (videoItems.length > 0 && existingGdriveCount === 0) ||
              nextIds.length !== prevIds.length ||
              !nextIds.every((id, idx) => id === prevIds[idx])
            ) {
              if (items.length === 0) {
                localStorage.removeItem("cloudstreamx_scanned_root");
                useCloudStorageStore.getState().setMoviesForSource("gdrive", []);
                window.dispatchEvent(new Event("cloudstreamx:metadata-updated"));
              } else {
                const children = items.map((f: any) => {
                  const isFolder = Boolean(f.IsDir);
                  const fullPath = f.Path || f.Name;
                  const encodedPath = fullPath.split("/").map(encodeURIComponent).join("/");
                  return {
                    id: f.ID || fullPath,
                    name: f.Name,
                    type: isFolder ? "folder" : "video",
                    size: isFolder ? undefined : formatFileSize(f.Size),
                    bytes: f.Size,
                    resolution: f.Name.includes("4K") || f.Name.includes("2160p") ? "4K UHD HDR" : f.Name.includes("1080p") ? "1080p FHD" : "720p HD",
                    codec: f.Name.toLowerCase().includes("hevc") || f.Name.toLowerCase().includes("x265") ? "HEVC / x265 10bit" : "H.264 / AVC",
                    modified: f.ModTime ? f.ModTime.slice(0, 10) : "Recent",
                    streamUrl: isFolder ? undefined : `http://127.0.0.1:8080/${encodedPath}`,
                    folderPath: isFolder ? fullPath : undefined,
                  };
                });

                const newRoot = {
                  id: "live-folder-root",
                  name: folderUrls.length > 1 ? `Google Drive (${folderUrls.length} folders)` : `Drive: ${folderUrls[0]}`,
                  type: "folder",
                  modified: "Live",
                  children,
                };

                try {
                  localStorage.setItem("cloudstreamx_scanned_root", JSON.stringify(newRoot));
                } catch {}

                const rawMovies: ICloudMovie[] = children
                  .filter((c) => c.type === "video")
                  .map((c) => ({
                    id: c.id,
                    title: c.name,
                    year: new Date().getFullYear(),
                    backdrop: "https://images.unsplash.com/photo-1574375927938-d5a98e8ffe85?w=1280&q=80",
                    poster: "https://images.unsplash.com/photo-1536440136628-849c177e76a1?w=500&q=80",
                    overview: "",
                    source: "gdrive",
                    sourceLabel: "Google Drive",
                    resolution: (c.resolution?.includes("4K")
                      ? "4K HDR"
                      : c.resolution?.includes("1080")
                      ? "1080p 60fps"
                      : "720p") as any,
                    codec: c.codec || "HEVC",
                    fileSize: c.size || "Cloud",
                    duration: "02:00:00",
                    streamUrl: c.streamUrl || `https://drive.google.com/file/d/${c.id}/view`,
                    progress: 0,
                  }));

                const enriched = await MovieMetadataService.enrichMovies(rawMovies);
                useCloudStorageStore.getState().setMoviesForSource("gdrive", enriched);

                const totalBytes = children.reduce((sum, item) => sum + (item.bytes || 0), 0);
                const gdrive = useCloudStorageStore.getState().drives.find((d) => d.type === "gdrive");
                if (gdrive) {
                  useCloudStorageStore.getState().updateDriveUsage(gdrive.id, totalBytes, totalBytes);
                }

                fetch("/api/cloud-metadata/sync", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ movies: useCloudStorageStore.getState().movies, scannedRoot: newRoot }),
                }).catch(() => {});

                window.dispatchEvent(new Event("cloudstreamx:metadata-updated"));
              }
            }
          }
        }
      } catch {}
    };

    const syncBlomp = async () => {
      try {
        const blompStatusRes = await fetch("/api/blomp/status");
        const blompStatus = blompStatusRes.ok ? await blompStatusRes.json() : null;
        const accounts: Array<{ email: string }> = Array.isArray(blompStatus?.accounts) && blompStatus.accounts.length > 0
          ? blompStatus.accounts
          : blompStatus?.email
          ? [{ email: blompStatus.email }]
          : [];

        if (blompStatus?.configured && accounts.length > 0) {
          const allRawBlomp: ICloudMovie[] = [];
          let allScanOk = true;

          for (const acct of accounts) {
            const acctEmail = (acct.email || "").trim();
            if (!acctEmail) continue;

            const store = useCloudStorageStore.getState();
            let drive = store.drives.find(
              (d) => d.type === "blomp" && d.accountEmail?.toLowerCase() === acctEmail.toLowerCase()
            );
            if (!drive) {
              store.connectDrive("blomp", {
                name: "Blomp",
                accountEmail: acctEmail,
              });
              drive = useCloudStorageStore
                .getState()
                .drives.find(
                  (d) => d.type === "blomp" && d.accountEmail?.toLowerCase() === acctEmail.toLowerCase()
                );
            }

            const blompScanRes = await fetch(`/api/blomp/scan?email=${encodeURIComponent(acctEmail)}`);
            const blompData = blompScanRes.ok ? await blompScanRes.json() : null;
            if (blompData && !blompData.error) {
              const items: any[] = Array.isArray(blompData.items) ? blompData.items : [];
              const totalBlompBytes = items.reduce((sum, f) => sum + Number(f.Size || 0), 0);
              useCloudStorageStore
                .getState()
                .updateDriveUsage(drive?.id || acctEmail, totalBlompBytes, totalBlompBytes);

              for (const f of items) {
                allRawBlomp.push({
                  id: f.ID || `blomp:${acctEmail}:${f.Path}`,
                  title: f.Name,
                  year: new Date().getFullYear(),
                  backdrop: "https://images.unsplash.com/photo-1574375927938-d5a98e8ffe85?w=1280&q=80",
                  poster: "https://images.unsplash.com/photo-1536440136628-849c177e76a1?w=500&q=80",
                  overview: "",
                  source: "blomp",
                  sourceLabel: accounts.length > 1 ? `Blomp (${acctEmail})` : "Blomp Cloud",
                  resolution: (f.Name.includes("4K") || f.Name.includes("2160p")
                    ? "4K HDR"
                    : f.Name.includes("1080p")
                    ? "1080p 60fps"
                    : "720p") as any,
                  codec: f.Name.toLowerCase().includes("hevc") || f.Name.toLowerCase().includes("x265") ? "HEVC / x265 10bit" : "H.264 / AVC",
                  fileSize: formatFileSize(f.Size),
                  duration: "02:00:00",
                  streamUrl: `blomp://${acctEmail}/${f.Path}`,
                  progress: 0,
                });
              }
            } else {
              allScanOk = false;
            }
          }

          if (allScanOk) {
            const nextBlompIds = allRawBlomp.map((m) => m.id).sort();
            const existingBlompMovies = useCloudStorageStore
              .getState()
              .movies.filter((m) => m.source === "blomp");
            const prevBlompIds = existingBlompMovies.map((m) => m.id).sort();

            if (
              force ||
              (allRawBlomp.length > 0 && existingBlompMovies.length === 0) ||
              nextBlompIds.length !== prevBlompIds.length ||
              !nextBlompIds.every((id, idx) => id === prevBlompIds[idx])
            ) {
              if (allRawBlomp.length === 0) {
                useCloudStorageStore.getState().setMoviesForSource("blomp", []);
              } else {
                const enrichedBlomp = await MovieMetadataService.enrichMovies(allRawBlomp);
                useCloudStorageStore.getState().setMoviesForSource("blomp", enrichedBlomp);
              }

              fetch("/api/cloud-metadata/sync", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ movies: useCloudStorageStore.getState().movies }),
              }).catch(() => {});
              window.dispatchEvent(new Event("cloudstreamx:metadata-updated"));
            }
          }
        }
      } catch {}
    };

    const syncOnedrive = async () => {
      try {
        const odStatusRes = await fetch("/api/onedrive/status");
        const odStatus = odStatusRes.ok ? await odStatusRes.json() : null;
        if (odStatus?.configured) {
          const store = useCloudStorageStore.getState();
          if (!store.drives.some((d) => d.type === "onedrive")) {
            store.connectDrive("onedrive", {
              name: "Microsoft OneDrive",
              accountEmail: "OneDrive (Rclone)",
            });
          }
          const odScanRes = await fetch("/api/onedrive/scan");
          const odData = odScanRes.ok ? await odScanRes.json() : null;
          if (odData && !odData.error) {
            const items: any[] = Array.isArray(odData.items) ? odData.items : [];
            const totalBytes = items.reduce((sum, f) => sum + Number(f.Size || 0), 0);
            useCloudStorageStore.getState().updateDriveUsage("onedrive", totalBytes, Math.max(totalBytes, 5 * 1024 * 1024 * 1024));
            const nextIds = items.map((f) => f.ID || `onedrive:${f.Path}`).sort();
            const existing = useCloudStorageStore.getState().movies.filter((m) => m.source === "onedrive");
            const prevIds = existing.map((m) => m.id).sort();
            if (force || (items.length > 0 && existing.length === 0) || nextIds.length !== prevIds.length || !nextIds.every((id, i) => id === prevIds[i])) {
              if (items.length === 0) {
                useCloudStorageStore.getState().setMoviesForSource("onedrive", []);
              } else {
                const rawOd: ICloudMovie[] = items.map((f) => ({
                  id: f.ID || `onedrive:${f.Path}`,
                  title: f.Name,
                  year: new Date().getFullYear(),
                  backdrop: "https://images.unsplash.com/photo-1574375927938-d5a98e8ffe85?w=1280&q=80",
                  poster: "https://images.unsplash.com/photo-1536440136628-849c177e76a1?w=500&q=80",
                  overview: "",
                  source: "onedrive",
                  sourceLabel: "OneDrive",
                  resolution: (f.Name.includes("4K") || f.Name.includes("2160p") ? "4K HDR" : f.Name.includes("1080p") ? "1080p 60fps" : "720p") as any,
                  codec: f.Name.toLowerCase().includes("hevc") || f.Name.toLowerCase().includes("x265") ? "HEVC / x265 10bit" : "H.264 / AVC",
                  fileSize: formatFileSize(f.Size),
                  duration: "02:00:00",
                  streamUrl: `onedrive://${f.Path}`,
                  progress: 0,
                }));
                const enrichedOd = await MovieMetadataService.enrichMovies(rawOd);
                useCloudStorageStore.getState().setMoviesForSource("onedrive", enrichedOd);
              }
              window.dispatchEvent(new Event("cloudstreamx:metadata-updated"));
            }
          }
        }
      } catch {}
    };

    const syncTerabox = async () => {
      try {
        const tbStatusRes = await fetch("/api/terabox/status");
        const tbStatus = tbStatusRes.ok ? await tbStatusRes.json() : null;
        if (tbStatus?.configured) {
          const store = useCloudStorageStore.getState();
          if (!store.drives.some((d) => d.type === "terabox")) {
            store.connectDrive("terabox", {
              name: "TeraBox (Alist Bridge)",
              accountEmail: `${tbStatus.host} (${tbStatus.path})`,
            });
          }
          const tbScanRes = await fetch("/api/terabox/scan");
          const tbData = tbScanRes.ok ? await tbScanRes.json() : null;
          if (tbData && !tbData.error) {
            const items: any[] = Array.isArray(tbData.items) ? tbData.items : [];
            const totalBytes = items.reduce((sum, f) => sum + Number(f.Size || 0), 0);
            useCloudStorageStore.getState().updateDriveUsage("terabox", totalBytes, Math.max(totalBytes, 1024 * 1024 * 1024 * 1024));
            const nextIds = items.map((f) => f.ID || `terabox:${f.Path}`).sort();
            const existing = useCloudStorageStore.getState().movies.filter((m) => m.source === "terabox");
            const prevIds = existing.map((m) => m.id).sort();
            if (force || (items.length > 0 && existing.length === 0) || nextIds.length !== prevIds.length || !nextIds.every((id, i) => id === prevIds[i])) {
              if (items.length === 0) {
                useCloudStorageStore.getState().setMoviesForSource("terabox", []);
              } else {
                const rawTb: ICloudMovie[] = items.map((f) => ({
                  id: f.ID || `terabox:${f.Path}`,
                  title: f.Name,
                  year: new Date().getFullYear(),
                  backdrop: "https://images.unsplash.com/photo-1574375927938-d5a98e8ffe85?w=1280&q=80",
                  poster: "https://images.unsplash.com/photo-1536440136628-849c177e76a1?w=500&q=80",
                  overview: "",
                  source: "terabox",
                  sourceLabel: "TeraBox",
                  resolution: (f.Name.includes("4K") || f.Name.includes("2160p") ? "4K HDR" : f.Name.includes("1080p") ? "1080p 60fps" : "720p") as any,
                  codec: f.Name.toLowerCase().includes("hevc") || f.Name.toLowerCase().includes("x265") ? "HEVC / x265 10bit" : "H.264 / AVC",
                  fileSize: formatFileSize(f.Size),
                  duration: "02:00:00",
                  streamUrl: `terabox://${f.Path}`,
                  progress: 0,
                }));
                const enrichedTb = await MovieMetadataService.enrichMovies(rawTb);
                useCloudStorageStore.getState().setMoviesForSource("terabox", enrichedTb);
              }
              window.dispatchEvent(new Event("cloudstreamx:metadata-updated"));
            }
          }
        }
      } catch {}
    };

    await Promise.allSettled([syncGdrive(), syncBlomp(), syncOnedrive(), syncTerabox()]);
  } catch {
    // Silent background check
  } finally {
    isAutoSyncing = false;
  }
}

export interface AudioTrackInfo {
  index: number;
  audioIndex: number;
  codec: string;
  language: string;
  title: string;
  channels?: string;
}

export interface SubtitleTrackInfo {
  index: number;
  subtitleIndex: number;
  codec: string;
  language: string;
  title: string;
  isTextBased?: boolean;
}

export interface VideoQualityProfile {
  resolution: "4K UHD HDR" | "1080p FHD" | "720p HD" | "SD";
  width: number;
  height: number;
  codec: string;
  pixFmt?: string;
  fps: string;
  bitrate: string;
  colorSpace?: string;
  audioCodec?: string;
  channels?: string;
  runtime?: string;
  durationSeconds?: number;
  fileSize?: string;
  streamUrl: string;
  audioTracks?: AudioTrackInfo[];
  subtitleTracks?: SubtitleTrackInfo[];
}

const probeMemoryCache = new Map<string, VideoQualityProfile>();

export class VideoProbeService {
  /**
   * Resolves Google Drive links to direct streaming usercontent URLs
   */
  static resolveDirectVideoUrl(rawUrl: string): string {
    if (!rawUrl) return "";

    let processed = rawUrl;
    if (processed.startsWith("/google-proxy")) {
      processed = "https://www.googleapis.com" + processed.replace(/^\/google-proxy/, "");
    }

    const activeToken =
      typeof window !== "undefined"
        ? localStorage.getItem("cloudstreamx_token") || localStorage.getItem("cloudstreamx_oauth_token")
        : null;

    // Strip dead/expired Google Cloud API keys (AIza...)
    if (processed.includes("key=AIza")) {
      processed = processed.replace(/[?&]key=AIza[^&]+(&|$)/, "$1").replace(/[?&]$/, "");
    }

    const gdriveMatch =
      processed.match(/\/drive\/v3\/files\/([a-zA-Z0-9_-]+)/) ||
      processed.match(/\/(?:file\/)?d\/([a-zA-Z0-9_-]+)/) ||
      processed.match(/[?&]id=([a-zA-Z0-9_-]+)/);

    if (gdriveMatch && gdriveMatch[1]) {
      const fileId = gdriveMatch[1];
      return `https://drive.usercontent.google.com/download?id=${fileId}&export=download&confirm=t`;
    }

    return processed;
  }

  /**
   * Probes any video stream URL using CloudStreamX's FFprobe backend
   */
  static async probeVideo(videoUrl: string, fileId?: string): Promise<VideoQualityProfile> {
    if (!videoUrl) {
      return {
        resolution: "1080p FHD",
        width: 1920,
        height: 1080,
        codec: "h264",
        fps: "24",
        bitrate: "4000k",
        streamUrl: videoUrl,
      };
    }

    const cacheKey = fileId ? `${videoUrl}::${fileId}` : videoUrl;
    const cached = probeMemoryCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const resolvedUrl = this.resolveDirectVideoUrl(videoUrl);
    const resolvedCacheKey = fileId ? `${resolvedUrl}::${fileId}` : resolvedUrl;
    if (probeMemoryCache.has(resolvedCacheKey)) {
      return probeMemoryCache.get(resolvedCacheKey)!;
    }

    // 1. Try Electron IPC if running in desktop app mode
    if (typeof window !== "undefined" && (window as any).electronAPI?.invoke) {
      try {
        const result = await (window as any).electronAPI.invoke(
          "media:probeVideo",
          resolvedUrl
        );
        if (result && result.width) {
          probeMemoryCache.set(cacheKey, result);
          probeMemoryCache.set(resolvedCacheKey, result);
          return result;
        }
      } catch (err) {
        console.warn("Electron probe error, falling back to HTTP probe:", err);
      }
    }

    // 2. Try Vite / API probe backend (works in all web browsers)
    try {
      const activeToken =
        typeof window !== "undefined"
          ? localStorage.getItem("cloudstreamx_token") || localStorage.getItem("cloudstreamx_oauth_token") || ""
          : "";
      const res = await fetch(
        `/api/probe-video?url=${encodeURIComponent(resolvedUrl)}${
          fileId ? `&fileId=${encodeURIComponent(fileId)}` : ""
        }${
          activeToken ? `&token=${encodeURIComponent(activeToken)}` : ""
        }`
      );
      if (res.ok) {
        const data = await res.json();
        if (data && data.width) {
          probeMemoryCache.set(cacheKey, data);
          probeMemoryCache.set(resolvedCacheKey, data);
          return data;
        }
      }
    } catch (err) {
      console.warn("HTTP probe endpoint error:", err);
    }

    // 3. Fallback: Fast client-side HTML5 Video Header inspection
    return new Promise((resolve) => {
      const video = document.createElement("video");
      video.preload = "metadata";
      video.src = resolvedUrl;

      const timeout = setTimeout(() => {
        // Fallback profile if probe takes too long
        let resolvedFileName = "";
        try {
          const fileIdMatch = resolvedUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/);
          if (fileIdMatch && typeof window !== "undefined") {
            const rawTree = localStorage.getItem("cloudstreamx_scanned_root");
            if (rawTree) {
              const root = JSON.parse(rawTree);
              const findNode = (n: any): string | null => {
                if (n.id === fileIdMatch[1]) return n.name || "";
                if (n.children) {
                  for (const c of n.children) {
                    const found = findNode(c);
                    if (found) return found;
                  }
                }
                return null;
              };
              resolvedFileName = findNode(root) || "";
            }
          }
        } catch {}

        const checkStr = (resolvedUrl + " " + resolvedFileName).toLowerCase();
        const isHevc =
          checkStr.includes("x265") ||
          checkStr.includes("hevc") ||
          checkStr.includes("10bit") ||
          checkStr.includes(".mkv");

        let resolution: "4K UHD HDR" | "1080p FHD" | "720p HD" | "SD" = "1080p FHD";
        if (checkStr.includes("4k") || checkStr.includes("2160p")) resolution = "4K UHD HDR";
        else if (checkStr.includes("720p")) resolution = "720p HD";
        else if (checkStr.includes("1080p")) resolution = "1080p FHD";

        resolve({
          resolution,
          width: resolution === "4K UHD HDR" ? 3840 : resolution === "720p HD" ? 1280 : 1920,
          height: resolution === "4K UHD HDR" ? 2160 : resolution === "720p HD" ? 720 : 1080,
          codec: isHevc ? "HEVC / x265 10bit" : "H.264 / AVC",
          fps: isHevc ? "23.98 fps" : "30.00 fps",
          bitrate: "Dynamic",
          audioCodec: isHevc ? "AC3 / AAC" : "AAC",
          channels: "2ch (Stereo)",
          streamUrl: resolvedUrl,
        });
      }, 4000);

      video.onloadedmetadata = () => {
        clearTimeout(timeout);
        const width = video.videoWidth || 1920;
        const height = video.videoHeight || 1080;
        let resolution: "4K UHD HDR" | "1080p FHD" | "720p HD" | "SD" =
          "1080p FHD";

        if (width >= 3800 || height >= 2100) resolution = "4K UHD HDR";
        else if (width >= 1900 || height >= 1050) resolution = "1080p FHD";
        else if (width >= 1200 || height >= 700) resolution = "720p HD";
        else resolution = "SD";

        const mins = Math.floor(video.duration / 60);
        const secs = Math.floor(video.duration % 60);

        resolve({
          resolution,
          width,
          height,
          codec: "H.264 High",
          fps: "30.00 fps",
          bitrate: "Stream Optimized",
          runtime: `${mins}m ${secs}s`,
          audioCodec: "AAC",
          channels: "2ch",
          streamUrl: resolvedUrl,
        });
      };

      video.onerror = () => {
        clearTimeout(timeout);
        resolve({
          resolution: "1080p FHD",
          width: 1920,
          height: 1080,
          codec: "H.264 / AVC",
          fps: "30.00 fps",
          bitrate: "Dynamic",
          streamUrl: resolvedUrl,
        });
      };
    });
  }
}

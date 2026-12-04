import shaka from "shaka-player/dist/shaka-player.compiled";

export interface ShakaConfigOptions {
  bufferingGoal?: number; // seconds, default 300 (5 minutes)
  rebufferingGoal?: number; // seconds, default 2
  bufferBehind?: number; // seconds, default 60
}

export interface ShakaAudioTrack {
  id: number;
  language: string;
  label: string;
  channelsCount?: number;
  active: boolean;
}

export interface ShakaTextTrack {
  id: number;
  language: string;
  label: string;
  active: boolean;
}

export interface ShakaStatsInfo {
  estimatedBandwidth: number; // bps
  droppedFrames: number;
  decodedFrames: number;
  streamBandwidth: number;
  bufferAhead: number; // seconds
}

export class ShakaPlayerService {
  private player: shaka.Player | null = null;
  private videoElement: HTMLVideoElement | null = null;
  private static isPolyfilled = false;

  constructor() {
    if (!ShakaPlayerService.isPolyfilled && typeof window !== "undefined") {
      try {
        shaka.polyfill.installAll();
        ShakaPlayerService.isPolyfilled = true;
      } catch (e) {
        console.warn("[Shaka] Polyfill install notice:", e);
      }
    }
  }

  public setBufferingGoal(seconds: number): void {
    if (!this.player) return;
    try {
      this.player.configure({
        streaming: {
          bufferingGoal: seconds,
        },
      });
    } catch {}
  }

  public isSupported(): boolean {
    if (typeof window === "undefined") return false;
    return shaka.Player.isBrowserSupported();
  }

  public async attach(
    videoElement: HTMLVideoElement,
    options: ShakaConfigOptions = {}
  ): Promise<shaka.Player | null> {
    if (!this.isSupported()) {
      console.warn("[Shaka] Browser does not support MediaSource or Shaka Player.");
      return null;
    }

    try {
      if (this.player) {
        await this.destroy();
      }

      this.videoElement = videoElement;
      this.player = new shaka.Player();
      await this.player.attach(videoElement);

      // Configure fast-start zero-delay progressive streaming buffer
      this.player.configure({
        streaming: {
          bufferingGoal: options.bufferingGoal ?? 20, // 20s forward pre-buffer for instant start
          rebufferingGoal: options.rebufferingGoal ?? 2, // resume instantly with 2s
          bufferBehind: options.bufferBehind ?? 30, // 30s behind for rewinding
          retryParameters: {
            maxAttempts: 4,
            baseDelay: 500,
            backoffFactor: 1.5,
            fuzzFactor: 0.2,
          },
        },
      });

      this.player.addEventListener("error", (event: any) => {
        const error = event.detail;
        console.warn("[Shaka] Error event:", error);
      });

      return this.player;
    } catch (err) {
      console.error("[Shaka] Failed to attach player:", err);
      return null;
    }
  }

  public async load(url: string, startTime: number = 0, mimeType?: string): Promise<boolean> {
    if (!this.player) {
      console.warn("[Shaka] Player not attached, cannot load URL.");
      return false;
    }

    try {
      const effectiveMime =
        mimeType ||
        (url.includes(".m3u8")
          ? "application/x-mpegurl"
          : url.includes(".mpd")
          ? "application/dash+xml"
          : "video/mp4");

      await this.player.load(url, startTime > 0 ? startTime : undefined, effectiveMime);
      return true;
    } catch (err: any) {
      // If load was interrupted by a new request or destroyed, ignore cleanly
      if (err?.code === shaka.util?.Error?.Code?.LOAD_INTERRUPTED) {
        return false;
      }
      console.warn("[Shaka] Load error:", err);
      return false;
    }
  }

  public getPlayer(): shaka.Player | null {
    return this.player;
  }

  public getBufferedRanges(): { start: number; end: number }[] {
    if (!this.player) return [];
    try {
      const info = this.player.getBufferedInfo();
      return info.total || [];
    } catch {
      return [];
    }
  }

  public getBufferAhead(currentTime: number): number {
    const ranges = this.getBufferedRanges();
    for (const r of ranges) {
      if (currentTime >= r.start && currentTime <= r.end) {
        return Math.max(0, r.end - currentTime);
      }
    }
    return 0;
  }

  public getAudioTracks(): ShakaAudioTrack[] {
    if (!this.player) return [];
    try {
      const tracks = this.player.getVariantTracks();
      const unique = new Map<string, ShakaAudioTrack>();
      for (const t of tracks) {
        const key = `${t.language}-${t.channelsCount || 2}`;
        if (!unique.has(key)) {
          unique.set(key, {
            id: t.id,
            language: t.language || "und",
            label: t.label || t.language || `Track ${t.id}`,
            channelsCount: t.channelsCount,
            active: t.active,
          });
        }
      }
      return Array.from(unique.values());
    } catch {
      return [];
    }
  }

  public selectAudioTrack(trackId: number): void {
    if (!this.player) return;
    try {
      const tracks = this.player.getVariantTracks();
      const match = tracks.find((t) => t.id === trackId);
      if (match) {
        this.player.selectVariantTrack(match, true);
      }
    } catch (e) {
      console.warn("[Shaka] selectAudioTrack error:", e);
    }
  }

  public getTextTracks(): ShakaTextTrack[] {
    if (!this.player) return [];
    try {
      const tracks = this.player.getTextTracks();
      return tracks.map((t) => ({
        id: t.id,
        language: t.language || "und",
        label: t.label || t.language || `Subtitle ${t.id}`,
        active: t.active,
      }));
    } catch {
      return [];
    }
  }

  public selectTextTrack(trackId: number): void {
    if (!this.player) return;
    try {
      const tracks = this.player.getTextTracks();
      const match = tracks.find((t) => t.id === trackId);
      if (match) {
        this.player.selectTextTrack(match);
        this.player.setTextTrackVisibility(true);
      }
    } catch (e) {
      console.warn("[Shaka] selectTextTrack error:", e);
    }
  }

  public setTextTrackVisibility(visible: boolean): void {
    if (!this.player) return;
    try {
      this.player.setTextTrackVisibility(visible);
    } catch {}
  }

  public getStats(): ShakaStatsInfo | null {
    if (!this.player) return null;
    try {
      const stats = this.player.getStats();
      const ct = this.videoElement?.currentTime || 0;
      return {
        estimatedBandwidth: stats.estimatedBandwidth || 0,
        droppedFrames: stats.droppedFrames || 0,
        decodedFrames: stats.decodedFrames || 0,
        streamBandwidth: stats.streamBandwidth || 0,
        bufferAhead: this.getBufferAhead(ct),
      };
    } catch {
      return null;
    }
  }

  public async destroy(): Promise<void> {
    if (this.player) {
      try {
        await this.player.destroy();
      } catch {}
      this.player = null;
    }
    if (this.videoElement) {
      try {
        this.videoElement.removeAttribute("src");
        this.videoElement.load();
      } catch {}
    }
    this.videoElement = null;
  }
}

export const shakaService = new ShakaPlayerService();

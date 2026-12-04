import { installMSEIntercept } from "@hevcjs/core";

class HevcDecoderService {
  private isInitialized = false;

  public init() {
    if (this.isInitialized || typeof window === "undefined") return;

    try {
      if (typeof MediaSource !== "undefined") {
        installMSEIntercept({
          workerUrl: "/transcode-worker.js",
          wasmUrl: "/hevc-decode.js",
          wasmBinaryUrl: "/hevc-decode.wasm",
          poolSize: 2,
        });
        this.isInitialized = true;
        console.log("⚡ [Kinnema] HEVC.js WebAssembly Transcoder Active!");
      }
    } catch (err) {
      console.warn("[Kinnema] HEVC.js initialization notice:", err);
    }
  }

  public isHevcSupported(): boolean {
    if (typeof document === "undefined") return false;
    const video = document.createElement("video");
    const nativeHevc = Boolean(
      video.canPlayType('video/mp4; codecs="hev1.1.6.L93.B0"') ||
      video.canPlayType('video/mp4; codecs="hvc1.1.6.L93.B0"')
    );
    return nativeHevc || this.isInitialized;
  }
}

export const hevcDecoderService = new HevcDecoderService();

/**
 * Hardware Detection & Hardware Engine Auto-Selection Service
 * Detects user GPU, CPU, WebGL renderer, and Media Capabilities (HEVC 10-bit, AV1, VP9).
 * Automatically picks the best hardware decoder engine and allows manual override.
 */

export type HardwareEngineId = "auto" | "nvdec" | "qsv" | "amf" | "d3d11va" | "videotoolbox" | "cpu";

export interface HardwareInfo {
  gpuName: string;
  vendor: string;
  backend: string;
  cpuCores: number;
  systemMemoryGB: number;
  screenHz: number;
  screenResolution: string;
  isElectron: boolean;
  recommendedEngine: HardwareEngineId;
  recommendedEngineName: string;
  supportedEngines: HardwareEngineId[];
  codecs: {
    hevc10bit: boolean;
    hevc8bit: boolean;
    av1: boolean;
    vp9: boolean;
    h264: boolean;
  };
}

export interface HardwareSettings {
  selectedEngine: HardwareEngineId;
  zeroDiskBufferSizeMB: number;
  hardwareAccelerationEnabled: boolean;
  prefer10BitColor: boolean;
}

const STORAGE_KEY = "cloudstreamx_hardware_settings";

export class HardwareDetectionService {
  private static cachedInfo: HardwareInfo | null = null;

  /**
   * Probes the client device for GPU, CPU, screen specs, and video codec capabilities.
   */
  static async detectHardware(forceRefresh = false): Promise<HardwareInfo> {
    if (this.cachedInfo && !forceRefresh) return this.cachedInfo;

    let gpuName = "Generic Direct3D 11 Display";
    let vendor = "Standard Graphics Adapter";
    let backend = "Direct3D 11 (D3D11)";
    let cpuCores = navigator.hardwareConcurrency || 8;
    let systemMemoryGB = (navigator as any).deviceMemory || 16;
    let supportedEngines: HardwareEngineId[] | null = null;
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const screenResolution = `${Math.round(window.screen.width * dpr)}x${Math.round(window.screen.height * dpr)}`;
    const screenHz = 60; // Standard baseline
    const isElectron = typeof window !== "undefined" && !!(window as any).electronAPI;

    // 1. Probe WebGL unmasked renderer & vendor
    try {
      const canvas = document.createElement("canvas");
      const gl =
        canvas.getContext("webgl2") ||
        canvas.getContext("webgl") ||
        (canvas.getContext("experimental-webgl") as any);

      if (gl) {
        const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
        if (debugInfo) {
          const rawVendor = gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) || "";
          const rawRenderer = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || "";

          vendor = rawVendor;
          gpuName = this.cleanGpuName(rawRenderer);
          if (rawRenderer.includes("D3D11")) backend = "Direct3D 11 (D3D11)";
          else if (rawRenderer.includes("D3D12")) backend = "Direct3D 12 (D3D12)";
          else if (rawRenderer.includes("Metal")) backend = "Apple Metal";
          else if (rawRenderer.includes("Vulkan")) backend = "Vulkan";
          else if (rawRenderer.includes("OpenGL")) backend = "OpenGL Core";
        }
      }
    } catch (e) {
      console.warn("WebGL hardware probing fallback notice:", e);
    }

    // 2. Query host backend for real GPU, RAM, CPU, and FFmpeg-verified hardware encoders
    try {
      const res = await fetch(`/api/hardware/detect${forceRefresh ? "?refresh=1" : ""}`);
      if (res.ok) {
        const host = await res.json();
        if (host.gpuName) {
          gpuName = host.gpuName;
          const gLower = host.gpuName.toLowerCase();
          if (gLower.includes("amd") || gLower.includes("radeon")) vendor = "AMD";
          else if (gLower.includes("nvidia") || gLower.includes("geforce")) vendor = "NVIDIA";
          else if (gLower.includes("intel")) vendor = "Intel";
        }
        if (host.cpuCores) cpuCores = host.cpuCores;
        if (host.systemMemoryGB) systemMemoryGB = host.systemMemoryGB;
        if (Array.isArray(host.supportedEngines) && host.supportedEngines.length > 0) {
          supportedEngines = host.supportedEngines;
        }
      }
    } catch {}

    // 3. If running inside Electron, query low-level Electron system info
    if (isElectron) {
      try {
        const electronSys = await (window as any).electronAPI.invoke("system:getHardwareInfo");
        if (electronSys?.gpuInfo?.gpuDevice?.[0]) {
          const dev = electronSys.gpuInfo.gpuDevice[0];
          if (dev.driverVendor) vendor = dev.driverVendor;
        }
      } catch {}
    }

    // 4. Test Media Capabilities for HEVC, AV1, VP9, H.264
    const codecs = await this.probeCodecs();

    // 5. Auto-select best hardware engine
    const { recommendedEngine, recommendedEngineName } = this.resolveBestEngine(gpuName, vendor);
    if (!supportedEngines) {
      supportedEngines = ["auto", recommendedEngine];
      if (!supportedEngines.includes("d3d11va") && navigator.userAgent.includes("Windows")) {
        supportedEngines.push("d3d11va");
      }
      supportedEngines.push("cpu");
    }

    const info: HardwareInfo = {
      gpuName,
      vendor,
      backend,
      cpuCores,
      systemMemoryGB,
      screenHz,
      screenResolution,
      isElectron,
      recommendedEngine,
      recommendedEngineName,
      supportedEngines,
      codecs,
    };

    this.cachedInfo = info;
    return info;
  }

  /**
   * Cleans messy ANGLE / WebGL wrapper strings to get the human-readable GPU name.
   */
  private static cleanGpuName(raw: string): string {
    if (!raw) return "Integrated Graphics";

    // Example raw: "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)"
    const match = raw.match(/ANGLE \([^,]+,\s*([^,]+?)(?:\s+Direct3D|\s+vs_|\s+ps_|\))/i);
    if (match && match[1]) {
      return match[1].trim();
    }

    return raw.replace(/ANGLE \(/i, "").replace(/\)$/, "").trim();
  }

  /**
   * Tests hardware decoding capabilities using MediaCapabilities API
   */
  private static async probeCodecs() {
    const results = {
      hevc10bit: true, // Baseline support through our custom HEVC engine
      hevc8bit: true,
      av1: true,
      vp9: true,
      h264: true,
    };

    if (typeof navigator !== "undefined" && navigator.mediaCapabilities) {
      try {
        // Test HEVC Main 10
        const hevc10 = await navigator.mediaCapabilities.decodingInfo({
          type: "file",
          video: {
            contentType: 'video/mp4; codecs="hvc1.2.4.L153.B0"',
            width: 3840,
            height: 2160,
            bitrate: 20000000,
            framerate: 60,
          },
        });
        results.hevc10bit = hevc10.supported;
      } catch {}

      try {
        // Test AV1 4K
        const av1 = await navigator.mediaCapabilities.decodingInfo({
          type: "file",
          video: {
            contentType: 'video/mp4; codecs="av01.0.08M.10"',
            width: 3840,
            height: 2160,
            bitrate: 20000000,
            framerate: 60,
          },
        });
        results.av1 = av1.supported;
      } catch {}
    }

    return results;
  }

  /**
   * Analyzes GPU vendor and model string to determine the optimal hardware decoder.
   */
  private static resolveBestEngine(
    gpuName: string,
    vendor: string
  ): { recommendedEngine: HardwareEngineId; recommendedEngineName: string } {
    const lower = `${gpuName} ${vendor}`.toLowerCase();

    // 1. NVIDIA Dedicated GPU -> NVDEC (CUDA / D3D11)
    if (lower.includes("nvidia") || lower.includes("geforce") || lower.includes("quadro") || lower.includes("rtx") || lower.includes("gtx")) {
      return {
        recommendedEngine: "nvdec",
        recommendedEngineName: "NVIDIA NVDEC (CUDA / D3D11 Accelerated)",
      };
    }

    // 2. Intel GPU -> Intel QuickSync Video (QSV)
    if (lower.includes("intel") || lower.includes("iris") || lower.includes("uhd") || lower.includes("arc")) {
      return {
        recommendedEngine: "qsv",
        recommendedEngineName: "Intel QuickSync Video (QSV Hardware Decoder)",
      };
    }

    // 3. AMD Dedicated / APU -> AMD AMF / D3D11VA
    if (lower.includes("amd") || lower.includes("radeon") || lower.includes("vega") || lower.includes("ryzen")) {
      return {
        recommendedEngine: "amf",
        recommendedEngineName: "AMD AMF (D3D11VA Hardware Accelerated)",
      };
    }

    // 4. Apple Silicon -> VideoToolbox
    if (lower.includes("apple") || lower.includes("m1") || lower.includes("m2") || lower.includes("m3") || lower.includes("m4")) {
      return {
        recommendedEngine: "videotoolbox",
        recommendedEngineName: "Apple VideoToolbox (Metal Hardware Engine)",
      };
    }

    // 5. Default Windows / DirectX
    return {
      recommendedEngine: "d3d11va",
      recommendedEngineName: "DirectX 11 (D3D11VA Hardware Acceleration)",
    };
  }

  /**
   * Retrieves saved hardware settings from persistent local storage.
   */
  static getSettings(): HardwareSettings {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        return JSON.parse(saved);
      }
    } catch {}

    return {
      selectedEngine: "auto",
      zeroDiskBufferSizeMB: 128,
      hardwareAccelerationEnabled: true,
      prefer10BitColor: true,
    };
  }

  /**
   * Saves hardware settings to persistent local storage.
   */
  static saveSettings(settings: Partial<HardwareSettings>): HardwareSettings {
    const current = this.getSettings();
    const updated = { ...current, ...settings };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    } catch {}
    return updated;
  }

  /**
   * Resolves the active engine ID (if "auto", returns the detected optimal engine).
   */
  static getActiveEngineId(info: HardwareInfo, settings: HardwareSettings): HardwareEngineId {
    if (settings.selectedEngine === "auto") {
      return info.recommendedEngine;
    }
    return settings.selectedEngine;
  }
}

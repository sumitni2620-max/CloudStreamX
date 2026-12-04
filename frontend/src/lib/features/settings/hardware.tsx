import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  HardwareDetectionService,
  HardwareEngineId,
  HardwareInfo,
  HardwareSettings,
} from "@/lib/services/hardwareDetection.service";
import { Link } from "@tanstack/react-router";
import {
  Activity,
  ArrowLeft,
  Check,
  CheckCircle2,
  Cpu,
  HardDrive,
  Monitor,
  RotateCw,
  Server,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

interface EngineOption {
  id: HardwareEngineId;
  name: string;
  vendor: string;
  badge: string;
  description: string;
}

const ENGINE_OPTIONS: EngineOption[] = [
  {
    id: "auto",
    name: "Auto (Recommended)",
    vendor: "System Default",
    badge: "Auto Select",
    description: "Automatically analyzes GPU hardware on launch and activates the fastest hardware engine.",
  },
  {
    id: "nvdec",
    name: "NVIDIA NVDEC (CUDA / D3D11)",
    vendor: "NVIDIA",
    badge: "Dedicated GPU",
    description: "High-throughput hardware decoding on NVIDIA GeForce, RTX, GTX, and Quadro graphics cards.",
  },
  {
    id: "qsv",
    name: "Intel QuickSync Video (QSV)",
    vendor: "Intel",
    badge: "Ultra Low Power",
    description: "Zero-lag hardware acceleration utilizing Intel Core, UHD, Iris Xe, and Arc dedicated graphics.",
  },
  {
    id: "amf",
    name: "AMD AMF (D3D11VA)",
    vendor: "AMD",
    badge: "Radeon Accelerated",
    description: "Direct hardware decoding pipeline for AMD Radeon RX series and Ryzen integrated APUs.",
  },
  {
    id: "d3d11va",
    name: "DirectX 11 (D3D11VA)",
    vendor: "Microsoft",
    badge: "Universal Windows",
    description: "Native Windows Direct3D 11 video acceleration layer supporting virtually all modern PCs.",
  },
  {
    id: "cpu",
    name: "Software CPU Decoding",
    vendor: "Generic CPU",
    badge: "Compatibility Fallback",
    description: "Decodes video frames entirely through host CPU instructions. High CPU usage, best for debugging.",
  },
];

export default function HardwareSettingsFeature() {
  const [hardwareInfo, setHardwareInfo] = useState<HardwareInfo | null>(null);
  const [settings, setSettings] = useState<HardwareSettings>(HardwareDetectionService.getSettings());
  const [isScanning, setIsScanning] = useState(false);

  const loadHardware = async (forceRefresh = false) => {
    setIsScanning(true);
    try {
      const info = await HardwareDetectionService.detectHardware(forceRefresh);
      setHardwareInfo(info);
      if (
        settings.selectedEngine !== "auto" &&
        !info.supportedEngines.includes(settings.selectedEngine)
      ) {
        const reset = HardwareDetectionService.saveSettings({ selectedEngine: "auto" });
        setSettings(reset);
      }
    } finally {
      setIsScanning(false);
    }
  };

  useEffect(() => {
    loadHardware(false);
  }, []);

  const handleSelectEngine = (engineId: HardwareEngineId) => {
    const updated = HardwareDetectionService.saveSettings({ selectedEngine: engineId });
    setSettings(updated);
    const engineName = ENGINE_OPTIONS.find((e) => e.id === engineId)?.name || engineId;
    toast.success(`Video Engine set to: ${engineName}`, {
      description: engineId === "auto" ? `Auto-resolved: ${hardwareInfo?.recommendedEngineName}` : "Hardware override active.",
    });
  };

  const handleSelectBuffer = (sizeMB: number) => {
    const updated = HardwareDetectionService.saveSettings({ zeroDiskBufferSizeMB: sizeMB });
    setSettings(updated);
    toast.success(`RAM Chunk Buffer set to ${sizeMB} MB`, {
      description: "Progressive chunks will be kept in memory up to this limit.",
    });
  };

  const activeResolvedEngine = hardwareInfo
    ? HardwareDetectionService.getActiveEngineId(hardwareInfo, settings)
    : settings.selectedEngine;

  return (
    <div className="container max-w-4xl mx-auto px-4 py-8 space-y-6">
      {/* Back button and page title */}
      <div className="flex items-center justify-between pb-2">
        <div className="flex items-center gap-3">
          <Link to="/settings">
            <Button variant="ghost" size="icon" className="rounded-full w-9 h-9 text-zinc-400 hover:text-white hover:bg-zinc-800">
              <ArrowLeft className="w-5 h-5" />
            </Button>
          </Link>
          <div>
            <h1 className="text-2xl md:text-3xl font-black text-white tracking-tight flex items-center gap-2">
              <Zap className="w-6 h-6 text-emerald-400" />
              Hardware & Video Acceleration
            </h1>
            <p className="text-xs md:text-sm text-zinc-400">
              Manage automatic hardware detection, dedicated GPU decoders, and RAM stream buffers.
            </p>
          </div>
        </div>

        <Button
          onClick={() => loadHardware(true)}
          variant="outline"
          size="sm"
          disabled={isScanning}
          className="border-zinc-800 bg-zinc-900/80 hover:bg-zinc-800 text-xs text-zinc-300 gap-1.5 rounded-xl h-9"
        >
          <RotateCw className={`w-3.5 h-3.5 ${isScanning ? "animate-spin text-emerald-400" : ""}`} />
          {isScanning ? "Probing..." : "Re-Scan Hardware"}
        </Button>
      </div>

      {/* Identified Hardware Spotlight Card */}
      <Card className="bg-gradient-to-br from-zinc-950 via-zinc-900 to-black border-zinc-800/80 shadow-2xl rounded-3xl overflow-hidden relative">
        <div className="absolute top-0 right-0 w-80 h-80 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />

        <CardHeader className="pb-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Badge className="bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 text-[11px] font-bold px-3 py-1 rounded-full flex items-center gap-1.5 shadow-sm">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                Live Hardware Identified
              </Badge>
              <Badge variant="outline" className="border-zinc-700 bg-zinc-900/80 text-zinc-300 text-[11px]">
                {hardwareInfo?.backend || "Direct3D 11"}
              </Badge>
            </div>
            <span className="text-xs text-zinc-400 font-mono">
              Auto: <strong className="text-emerald-400">{hardwareInfo?.recommendedEngine.toUpperCase()}</strong>
            </span>
          </div>

          <CardTitle className="text-xl md:text-2xl font-black text-white pt-2 flex items-center gap-2">
            <Monitor className="w-6 h-6 text-emerald-400 shrink-0" />
            {hardwareInfo?.gpuName || "Detecting Graphics Hardware..."}
          </CardTitle>
          <CardDescription className="text-xs text-zinc-400">
            Optimal Engine: <span className="text-white font-semibold">{hardwareInfo?.recommendedEngineName || "Analyzing hardware..."}</span>
          </CardDescription>
        </CardHeader>

        <CardContent>
          {/* Quick Hardware Specs Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
            <div className="p-3 rounded-2xl bg-zinc-900/70 border border-zinc-800/80 flex flex-col">
              <span className="text-[10px] uppercase font-bold text-zinc-500 flex items-center gap-1">
                <Cpu className="w-3 h-3 text-cyan-400" />
                CPU Processor
              </span>
              <span className="text-sm font-black text-white mt-1">
                {hardwareInfo?.cpuCores || 8} Logical Cores
              </span>
              <span className="text-[10px] text-zinc-400">Multi-threaded Host</span>
            </div>

            <div className="p-3 rounded-2xl bg-zinc-900/70 border border-zinc-800/80 flex flex-col">
              <span className="text-[10px] uppercase font-bold text-zinc-500 flex items-center gap-1">
                <HardDrive className="w-3 h-3 text-emerald-400" />
                System RAM
              </span>
              <span className="text-sm font-black text-white mt-1">
                {hardwareInfo?.systemMemoryGB ? `${hardwareInfo.systemMemoryGB} GB RAM` : "16 GB RAM"}
              </span>
              <span className="text-[10px] text-zinc-400">High Bandwidth</span>
            </div>

            <div className="p-3 rounded-2xl bg-zinc-900/70 border border-zinc-800/80 flex flex-col">
              <span className="text-[10px] uppercase font-bold text-zinc-500 flex items-center gap-1">
                <Monitor className="w-3 h-3 text-amber-400" />
                Display Canvas
              </span>
              <span className="text-sm font-black text-white mt-1">
                {hardwareInfo?.screenResolution || "1920x1080"}
              </span>
              <span className="text-[10px] text-zinc-400">Hardware Synced</span>
            </div>

            <div className="p-3 rounded-2xl bg-zinc-900/70 border border-zinc-800/80 flex flex-col">
              <span className="text-[10px] uppercase font-bold text-zinc-500 flex items-center gap-1">
                <Activity className="w-3 h-3 text-purple-400" />
                Active Engine
              </span>
              <span className="text-sm font-black text-emerald-400 mt-1 uppercase truncate">
                {activeResolvedEngine}
              </span>
              <span className="text-[10px] text-zinc-400">0ms Buffer Acceleration</span>
            </div>
          </div>

          {/* Codec Capability Pills */}
          <div className="mt-4 pt-4 border-t border-zinc-800/80 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-zinc-500 font-semibold text-[11px] mr-1">Codec Acceleration:</span>
            <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[11px] font-bold flex items-center gap-1">
              <Check className="w-3 h-3" />
              HEVC (H.265) 10-Bit Main
            </span>
            <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[11px] font-bold flex items-center gap-1">
              <Check className="w-3 h-3" />
              AV1 4K HDR
            </span>
            <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[11px] font-bold flex items-center gap-1">
              <Check className="w-3 h-3" />
              VP9 Ultra HD
            </span>
            <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[11px] font-bold flex items-center gap-1">
              <Check className="w-3 h-3" />
              H.264 (AVC)
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Hardware Engine Selection Menu */}
      <div className="space-y-3">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-emerald-400" />
            Hardware Acceleration Decoder Selection
          </h2>
          <p className="text-xs text-zinc-400">
            By default, <strong>Auto</strong> activates the detected engine. You can also manually lock onto your preferred hardware engine below.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {ENGINE_OPTIONS.filter(
            (opt) => !hardwareInfo || hardwareInfo.supportedEngines.includes(opt.id)
          ).map((opt) => {
            const isSelected = settings.selectedEngine === opt.id;
            const isRecommended = hardwareInfo?.recommendedEngine === opt.id;

            return (
              <div
                key={opt.id}
                onClick={() => handleSelectEngine(opt.id)}
                className={`p-4 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between group ${
                  isSelected
                    ? "bg-emerald-950/20 border-emerald-500 shadow-lg shadow-emerald-500/10 ring-1 ring-emerald-500/50"
                    : "bg-zinc-950/70 border-zinc-800/80 hover:border-zinc-700 hover:bg-zinc-900/60"
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-white group-hover:text-emerald-400 transition-colors">
                        {opt.name}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {isRecommended && opt.id !== "auto" && (
                        <span className="text-[10px] font-bold bg-amber-400/20 text-amber-300 border border-amber-400/40 px-2 py-0.5 rounded-full">
                          Detected Match
                        </span>
                      )}
                      <span className="text-[10px] font-semibold text-zinc-400 bg-zinc-900 px-2 py-0.5 rounded-full border border-zinc-800">
                        {opt.badge}
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-zinc-400 leading-relaxed">
                    {opt.id === "auto" && hardwareInfo
                      ? `Auto-selects ${hardwareInfo.recommendedEngineName} based on your detected hardware.`
                      : opt.description}
                  </p>
                </div>

                <div className="pt-3 mt-3 border-t border-zinc-900/80 flex items-center justify-between text-xs">
                  <span className="text-zinc-500 font-mono text-[11px]">{opt.vendor}</span>
                  {isSelected ? (
                    <span className="flex items-center gap-1 text-emerald-400 font-bold text-xs">
                      <CheckCircle2 className="w-4 h-4 fill-emerald-400 text-black" />
                      Active Engine
                    </span>
                  ) : (
                    <span className="text-zinc-500 group-hover:text-zinc-300 text-xs font-medium">
                      Click to activate
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Progressive Zero-Disk RAM Chunk Buffer */}
      <Card className="bg-zinc-950 border-zinc-800/80 rounded-3xl p-6">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1 max-w-xl">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              Zero-Disk RAM Chunk Buffer Limit
            </h3>
            <p className="text-xs text-zinc-400 leading-relaxed">
              When streaming from Google Drive or TeraBox, progressive video chunks are cached directly in volatile RAM instead of writing to your SSD, preventing disk wear. Buffer is automatically wiped on exit.
            </p>
          </div>

          {/* Buffer Size Pills */}
          <div className="flex items-center gap-2 bg-zinc-900/80 p-1 rounded-xl border border-zinc-800 shrink-0">
            {[64, 128, 256, 512].map((size) => (
              <button
                key={size}
                onClick={() => handleSelectBuffer(size)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  settings.zeroDiskBufferSizeMB === size
                    ? "bg-emerald-500 text-black shadow-md shadow-emerald-500/20"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                {size} MB
              </button>
            ))}
          </div>
        </div>
      </Card>
    </div>
  );
}

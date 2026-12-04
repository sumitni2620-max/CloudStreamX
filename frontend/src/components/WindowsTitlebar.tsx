import { Button } from "@/components/ui/button";
import { Cloud, Minus, Square, X, HardDrive } from "lucide-react";
import { useEffect, useState } from "react";
import { useCloudStorageStore } from "@/lib/stores/cloudStorage.store";

export function WindowsTitlebar() {
  const [isMaximized, setIsMaximized] = useState(false);
  const drives = useCloudStorageStore((state) => state.drives);
  const connectedCount = drives.filter((d) => d.status === "connected").length;

  const totalTB = (
    drives.reduce((acc, d) => acc + d.totalBytes, 0) /
    (1024 * 1024 * 1024 * 1024)
  ).toFixed(1);

  const handleMinimize = () => {
    if (window.electronAPI?.invoke) {
      window.electronAPI.invoke("window:minimize");
    }
  };

  const handleMaximize = () => {
    if (window.electronAPI?.invoke) {
      window.electronAPI.invoke("window:maximize").then((max) => {
        setIsMaximized(!!max);
      });
    } else {
      setIsMaximized(!isMaximized);
    }
  };

  const handleClose = () => {
    if (window.electronAPI?.invoke) {
      window.electronAPI.invoke("window:close");
    }
  };

  return (
    <div
      className="h-10 w-full bg-zinc-950/90 backdrop-blur-md border-b border-zinc-800/80 flex items-center justify-between px-3 select-none z-[100] fixed top-0 left-0 right-0 text-xs text-zinc-300"
      style={
        {
          WebkitAppRegion: "drag",
        } as React.CSSProperties
      }
    >
      {/* Brand & Status */}
      <div
        className="flex items-center gap-3"
        style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}
      >
        <div className="flex items-center gap-1.5 font-bold tracking-wider text-white">
          <img
            src="/icons/icon-48x48.png"
            alt="CloudStreamX"
            className="w-5 h-5 rounded object-contain shadow-sm shadow-emerald-500/20"
          />
          <span className="font-extrabold text-sm tracking-tight bg-gradient-to-r from-white via-zinc-200 to-zinc-400 bg-clip-text text-transparent">
            CLOUDSTREAM<span className="text-emerald-400">X</span>
          </span>
          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 border border-zinc-700/50">
            WIN-X64
          </span>
        </div>

        {/* Live Cloud Storage Badge */}
        <div className="hidden sm:flex items-center gap-2 pl-3 border-l border-zinc-800 text-zinc-400">
          {connectedCount > 0 ? (
            <>
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
              <span className="text-[11px] font-medium text-zinc-300">
                Cloud Engine: <strong className="text-emerald-400 font-semibold">{connectedCount} {connectedCount === 1 ? "drive" : "drives"} connected</strong>
              </span>
            </>
          ) : (
            <>
              <span className="relative flex h-2 w-2">
                <span className="relative inline-flex rounded-full h-2 w-2 bg-zinc-600"></span>
              </span>
              <span className="text-[11px] font-medium text-zinc-400">
                Cloud Engine: <span className="text-zinc-500">Standby (0 drives connected)</span>
              </span>
            </>
          )}
        </div>
      </div>

      {/* Middle Drag Info */}
      <div className="text-[11px] text-zinc-500 font-medium tracking-wide hidden lg:block">
        Direct Cloud Streaming • Temporary Chunk Buffer Active
      </div>

      {/* Windows 11 Controls */}
      <div
        className="flex items-center"
        style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}
      >
        <button
          onClick={handleMinimize}
          title="Minimize"
          className="h-10 w-11 flex items-center justify-center hover:bg-zinc-800/80 text-zinc-400 hover:text-white transition-colors"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={handleMaximize}
          title={isMaximized ? "Restore" : "Maximize"}
          className="h-10 w-11 flex items-center justify-center hover:bg-zinc-800/80 text-zinc-400 hover:text-white transition-colors"
        >
          <Square className="w-3 h-3" />
        </button>
        <button
          onClick={handleClose}
          title="Close"
          className="h-10 w-11 flex items-center justify-center hover:bg-red-600 text-zinc-400 hover:text-white transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

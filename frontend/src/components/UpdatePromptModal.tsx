import { useEffect } from "react";
import { Download, RefreshCw, Sparkles, X, CheckCircle2 } from "lucide-react";
import { useUpdateStore, ElectronUpdateInfo } from "@/lib/stores/update.store";

function stripHtmlTags(raw?: string): string {
  if (!raw) return "";
  return raw
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function UpdatePromptModal() {
  const {
    currentVersion,
    availableUpdate,
    downloadedUpdate,
    popupDismissed,
    setCurrentVersion,
    setAvailableUpdate,
    setDownloadedUpdate,
    dismissPopup,
  } = useUpdateStore();

  useEffect(() => {
    const api = (window as any).electronAPI;
    if (!api) return;

    api.invoke?.("app:get-update-state")
      .then((state: any) => {
        if (state?.currentVersion) setCurrentVersion(state.currentVersion);
        if (state?.available) setAvailableUpdate(state.available);
        if (state?.downloaded) setDownloadedUpdate(state.downloaded);
      })
      .catch(() => {});

    const onAvailable = (_event: any, info: ElectronUpdateInfo) => {
      if (info?.version) setAvailableUpdate(info);
    };
    const onDownloaded = (_event: any, info: ElectronUpdateInfo) => {
      if (info?.version) setDownloadedUpdate(info);
    };

    api.on?.("update-available", onAvailable);
    api.on?.("update-downloaded", onDownloaded);

    return () => {
      api.removeAllListeners?.("update-available");
      api.removeAllListeners?.("update-downloaded");
    };
  }, [setCurrentVersion, setAvailableUpdate, setDownloadedUpdate]);

  const activeUpdate = downloadedUpdate || availableUpdate;
  if (!activeUpdate || popupDismissed) return null;

  const cleanNotes =
    stripHtmlTags(activeUpdate.releaseNotes) ||
    "Performance improvements, smart Hero Banner updates, and streaming fixes are ready to install.";

  const handleInstallNow = () => {
    const api = (window as any).electronAPI;
    api?.invoke?.("app:install-update").catch(() => {});
  };

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-in fade-in duration-200"
      onClick={dismissPopup}
    >
      <div
        className="relative w-full max-w-md rounded-3xl border border-emerald-500/30 bg-gradient-to-b from-zinc-900 via-zinc-950 to-black p-6 shadow-[0_0_50px_rgba(16,185,129,0.2)] text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={dismissPopup}
          aria-label="Close update popup"
          className="absolute top-4 right-4 p-2 rounded-full bg-zinc-900/90 hover:bg-zinc-800 border border-white/10 text-zinc-400 hover:text-white transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        {/* CloudStreamX Brand Header */}
        <div className="flex flex-col items-center text-center">
          <div className="relative mb-4">
            <div className="absolute -inset-2 rounded-full bg-emerald-500/25 blur-xl" />
            <img
              src="/icons/icon-256x256.png"
              alt="CloudStreamX"
              className="relative w-16 h-16 rounded-2xl border border-emerald-400/40 shadow-lg object-cover"
            />
          </div>

          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold mb-2">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{downloadedUpdate ? "Update Ready to Install" : "New Update Available"}</span>
          </div>

          <h2 className="text-xl font-extrabold tracking-tight text-white">
            CloudStreamX{" "}
            <span className="text-emerald-400">v{activeUpdate.version}</span>
          </h2>
          <p className="text-xs text-zinc-400 mt-1">
            Current version: v{currentVersion} → New version: v{activeUpdate.version}
          </p>
        </div>

        {/* Short Description of Update */}
        <div className="mt-5 rounded-2xl border border-zinc-800/90 bg-zinc-900/60 p-4 text-left">
          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-400 mb-1.5">
            What&apos;s New
          </p>
          <p className="text-xs sm:text-sm text-zinc-200 leading-relaxed line-clamp-4">
            {cleanNotes}
          </p>
        </div>

        {/* Actions */}
        <div className="mt-6 flex flex-col gap-2.5">
          {downloadedUpdate ? (
            <button
              type="button"
              onClick={handleInstallNow}
              className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 text-black font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/25 transition-all cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Restart &amp; Update Now</span>
            </button>
          ) : (
            <div className="w-full py-2.5 px-4 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-bold text-sm flex items-center justify-center gap-2">
              <Download className="w-4 h-4 animate-bounce" />
              <span>Downloading update in background...</span>
            </div>
          )}

          <button
            type="button"
            onClick={dismissPopup}
            className="w-full py-2 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-zinc-400" />
            <span>Close (You can update anytime in Settings)</span>
          </button>
        </div>
      </div>
    </div>
  );
}

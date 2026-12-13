import { Loading } from "@/components/Loading";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/hooks/use-toast";
import { useAppStore } from "@/lib/stores/app.store";
import { IGithubRelease } from "@/lib/types/github.type";
import { isNativePlatform } from "@/lib/utils/native";
import { QUERY_KEYS } from "@/lib/utils/queryKeys";
import { BundleInfo, CapacitorUpdater } from "@capgo/capacitor-updater";
import { useSuspenseQuery } from "@tanstack/react-query";
import DOMPurify from "dompurify";
import { Download, Info, Loader2 } from "lucide-react";
import { marked } from "marked";
import { Suspense, useEffect, useState } from "react";
import { compare } from "semver";

import { useUpdateStore } from "@/lib/stores/update.store";
import { RefreshCw, Sparkles } from "lucide-react";

export default function AppUpdatesFeature() {
  const { toast } = useToast();
  const isElectronDesktop =
    typeof window !== "undefined" && Boolean((window as any).electronAPI);
  const {
    currentVersion,
    availableUpdate,
    downloadedUpdate,
    downloadProgress,
    isDownloading,
    checking,
    setChecking,
    setAvailableUpdate,
    setDownloadedUpdate,
    setIsDownloading,
    setCurrentVersion,
  } = useUpdateStore();

  if (isElectronDesktop) {
    const activeUpdate = downloadedUpdate || availableUpdate;
    const pct = Math.min(100, Math.max(0, Math.round(downloadProgress?.percent || 0)));
    const handleCheckUpdates = async () => {
      const api = (window as any).electronAPI;
      if (!api?.invoke) return;
      setChecking(true);
      try {
        const state = await api.invoke("app:check-update");
        if (state?.currentVersion) setCurrentVersion(state.currentVersion);
        if (state?.available) {
          setAvailableUpdate(state.available);
          toast({
            title: `Update available: v${state.available.version}`,
            description: "Click Download & Install to update CloudStreamX.",
          });
        } else {
          setAvailableUpdate(null);
          if (state?.error) {
            toast({
              title: "Update check failed",
              description: state.error,
              variant: "destructive",
            });
          } else {
            toast({
              title: "You're up to date",
              description: `CloudStreamX v${state?.currentVersion || currentVersion} is the latest version.`,
            });
          }
        }
        if (state?.downloaded) setDownloadedUpdate(state.downloaded);
      } catch (err: any) {
        toast({
          title: "Update check failed",
          description: err?.message || "Could not check for updates.",
          variant: "destructive",
        });
      }
      setChecking(false);
    };

    const handleDownload = () => {
      const api = (window as any).electronAPI;
      setIsDownloading(true);
      api?.invoke?.("app:download-update").catch(() => {
        setIsDownloading(false);
      });
    };

    const handleInstall = () => {
      const api = (window as any).electronAPI;
      api?.invoke?.("app:install-update").catch(() => {});
    };

    return (
      <Card className="w-full max-w-md mx-auto my-8 md:my-12 border-zinc-800 bg-zinc-950">
        <CardHeader className="text-center">
          <div className="flex justify-center mb-3">
            <img
              src="/icons/icon-256x256.png"
              alt="CloudStreamX"
              className="w-14 h-14 rounded-2xl border border-emerald-500/30 shadow-lg"
            />
          </div>
          <CardTitle className="text-2xl font-bold">CloudStreamX Updates</CardTitle>
          <CardDescription>
            Automatic desktop updates via GitHub Releases.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-900/60 px-4 py-3 text-sm">
            <span className="text-zinc-400">Installed Version</span>
            <span className="font-bold text-emerald-400">v{currentVersion}</span>
          </div>

          {activeUpdate ? (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-bold text-emerald-300">
                <Sparkles className="w-4 h-4" />
                <span>CloudStreamX v{activeUpdate.version}</span>
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                {(activeUpdate.releaseNotes || "")
                  .replace(/<[^>]+>/g, " ")
                  .replace(/\s+/g, " ")
                  .trim() ||
                  "New features, UI improvements, and streaming fixes are ready."}
              </p>
              {isDownloading && !downloadedUpdate && (
                <div className="pt-2 space-y-1">
                  <div className="flex justify-between text-[11px] font-semibold text-emerald-300">
                    <span>Downloading...</span>
                    <span>{pct}%</span>
                  </div>
                  <Progress value={pct} />
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 text-center text-xs text-zinc-400">
              You are on the latest version of CloudStreamX.
            </div>
          )}
        </CardContent>
        <CardFooter className="flex flex-col gap-2">
          {downloadedUpdate ? (
            <Button
              className="w-full bg-emerald-500 hover:bg-emerald-400 text-black font-bold"
              onClick={handleInstall}
            >
              <RefreshCw className="w-4 h-4 mr-2" />
              Restart &amp; Update to v{downloadedUpdate.version}
            </Button>
          ) : isDownloading ? (
            <Button className="w-full" disabled>
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              Downloading Update... {pct}%
            </Button>
          ) : availableUpdate ? (
            <Button
              className="w-full bg-emerald-500 hover:bg-emerald-400 text-black font-bold"
              onClick={handleDownload}
            >
              <Download className="w-4 h-4 mr-2" />
              Download Update v{availableUpdate.version}
            </Button>
          ) : (
            <Button
              className="w-full"
              variant="outline"
              disabled={checking}
              onClick={handleCheckUpdates}
            >
              {checking ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <Download className="w-4 h-4 mr-2" />
              )}
              {checking ? "Checking for Updates..." : "Check for Updates"}
            </Button>
          )}
        </CardFooter>
      </Card>
    );
  }

  const [jsUpdateAvailable, setJsUpdateAvailable] = useState(false);
  const [appUpateAvailable, setAppUpdateAvailable] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [downloadPercent, setDownloaderPercent] = useState(0);
  const localVersion = useAppStore((state) => state.version);

  const lastUpdateQuery = useSuspenseQuery<IGithubRelease>({
    queryKey: QUERY_KEYS.LatestUpdate,
  });

  const checkForUpdatesQuery = useSuspenseQuery<IGithubRelease[]>({
    queryKey: QUERY_KEYS.AppUpdates,
  });

  useEffect(() => {
    const resultJs = compare(localVersion.jsVersion, lastUpdateQuery.data.name);
    const result = compare(localVersion.appVersion, lastUpdateQuery.data.name);

    if (resultJs === -1 && lastUpdateQuery.data.name.includes("-js")) {
      setJsUpdateAvailable(true);
    }
    if (result === -1 && lastUpdateQuery.data.name.includes("-app")) {
      setAppUpdateAvailable(true);
    }
  }, [lastUpdateQuery, localVersion]);

  useEffect(() => {
    CapacitorUpdater.addListener("download", (state) => {
      setIsUpdating(true);
      setDownloaderPercent(state.percent);
    });

    CapacitorUpdater.addListener("downloadComplete", (state) => {
      async function setUpdate(version: BundleInfo) {
        await CapacitorUpdater.set(version);
      }
      setIsUpdating(false);

      toast({
        title: "Update Downloaded",
        description:
          "Update downloaded, please confirm if you want to update it",
        action: {
          label: "Update Now",
          onClick: async () => {
            await setUpdate(state.bundle);
          },
        },
      });
    });

    return () => {
      CapacitorUpdater.removeAllListeners();
    };
  }, []);

  function renderBody(body: string) {
    return DOMPurify.sanitize(marked(body, { async: false }));
  }

  async function downloadUpdate() {
    if (!isNativePlatform()) {
      toast({
        title: "Native platform",
        description: "Are you even on a native platform?",
      });

      return;
    }

    const version = await CapacitorUpdater.download({
      version: lastUpdateQuery.data.name,
      url: `https://github.com/kinnema/frontend/releases/latest/download/${lastUpdateQuery.data.name}.zip`,
    });
  }

  return (
    <Suspense fallback={<Loading />}>
      <Card className="w-full max-w-md mx-auto my-8 md:my-12">
        <CardHeader className="text-center">
          <CardTitle className="text-2xl font-bold">App Updates</CardTitle>
          <CardDescription>
            Stay up-to-date with the latest features and improvements.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Info className="w-4 h-4" />
            <span>Current App Version: {localVersion.appVersion}</span>,
            <span>Current JS Version: {localVersion.jsVersion}</span>
          </div>
          <Separator />
          <ScrollArea className="h-[300px] pr-4">
            <div className="grid gap-6">
              {checkForUpdatesQuery.data?.map((update, index) => (
                <div key={index} className="grid gap-1.5">
                  <h3 className="text-lg font-semibold">
                    Version {update.name}
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    {update.created_at}
                  </p>
                  <div
                    className="list-disc pl-5 text-sm text-gray-700 dark:text-gray-300"
                    dangerouslySetInnerHTML={{
                      __html: renderBody(lastUpdateQuery.data?.body),
                    }}
                  ></div>
                </div>
              ))}
            </div>
          </ScrollArea>
        </CardContent>
        <CardFooter className="flex flex-col gap-2">
          <Button
            className="w-full"
            variant={jsUpdateAvailable ? "default" : "outline"}
            disabled={!jsUpdateAvailable || !isNativePlatform() || isUpdating}
            onClick={downloadUpdate}
          >
            {isUpdating ? (
              <Loader2 className="animate-spin" />
            ) : (
              <Download className="w-4 h-4 mr-2" />
            )}

            {jsUpdateAvailable
              ? isNativePlatform()
                ? isUpdating
                  ? "Downloading update..."
                  : "Download Update"
                : "Not an native platform"
              : "You are already on latest version"}
          </Button>
          {downloadPercent ? <Progress value={downloadPercent} /> : null}
        </CardFooter>
      </Card>
    </Suspense>
  );
}

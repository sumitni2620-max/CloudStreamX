import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useExperimentalStore } from "@/lib/stores/experimental.store";
import { useUpdateStore } from "@/lib/stores/update.store";
import { ExperimentalFeature } from "@/lib/types/experiementalFeatures";
import { isNativePlatform } from "@/lib/utils/native";
import { Link } from "@tanstack/react-router";
import { ChevronRight, Sparkles, RefreshCw } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

interface Setting {
  name: string;
  sub: Array<{
    name: string;
    href: string;
    nativeOnly?: boolean;
    translationKey?: string;
  }>;
  translationKey?: string;
}

const SETTINGS: Setting[] = [
  {
    name: "App",
    translationKey: "settings.app",
    sub: [
      {
        name: "Hardware & Video Acceleration",
        href: "/settings/hardware",
        translationKey: "settings.hardware",
      },
      {
        name: "Language",
        href: "/settings/language",
        translationKey: "settings.language",
      },
      {
        name: "Updates",
        href: "updates",
        translationKey: "settings.updates",
      },
      {
        name: "Subtitles",
        href: "/settings/subtitles",
        nativeOnly: true,
        translationKey: "settings.subtitles",
      },
      {
        name: "Experimental Features",
        href: "/settings/experimental",
        translationKey: "settings.experimental",
      },
    ],
  },
];

export default function AppSettingsFeature() {
  const { t } = useTranslation();
  const isSubtitlesFeatureEnabled = useExperimentalStore((state) =>
    state.isFeatureEnabled(ExperimentalFeature.Subtitles)
  );
  const isSyncFeatureEnabled = useExperimentalStore((state) =>
    state.isFeatureEnabled(ExperimentalFeature.Sync)
  );
  const menuEntriesBasedOnFeature = useMemo(() => {
    const entries = [];
    if (isSubtitlesFeatureEnabled) {
      entries.push({
        name: "Subtitles",
        href: "/settings/subtitles",
        translationKey: "settings.subtitles",
        nativeOnly: true,
      });
    }

    if (isSyncFeatureEnabled) {
      entries.push({
        name: "Sync",
        href: "/settings/sync",
        translationKey: "settings.sync",
        nativeOnly: false,
      });
    }

    return entries;
  }, [isSubtitlesFeatureEnabled]);

  const settingsWithFeatures = useMemo(() => {
    return SETTINGS.map((setting) => {
      if (setting.name === "App") {
        return {
          ...setting,
          sub: [...setting.sub, ...menuEntriesBasedOnFeature],
        };
      }
      return setting;
    });
  }, [menuEntriesBasedOnFeature]);
  const { availableUpdate, downloadedUpdate, reopenPopup } = useUpdateStore();
  const pendingUpdate = downloadedUpdate || availableUpdate;

  return (
    <Card className="w-full max-w-md mx-auto my-8 md:my-12">
      <CardHeader className="text-center">
        <CardTitle className="text-2xl font-bold">
          {t("settings.title")}
        </CardTitle>
        <CardDescription>{t("settings.description")}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6">
        {pendingUpdate && (
          <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <img
                  src="/icons/icon-256x256.png"
                  alt="CloudStreamX"
                  className="w-8 h-8 rounded-lg border border-emerald-400/40"
                />
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Update Available: v{pendingUpdate.version}</span>
                  </div>
                  <p className="text-[11px] text-zinc-400">
                    {downloadedUpdate
                      ? "Ready to install & restart"
                      : "Downloading in background..."}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={reopenPopup}
                className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3 h-3" />
                <span>{downloadedUpdate ? "Update" : "View"}</span>
              </button>
            </div>
          </div>
        )}
        {settingsWithFeatures.map((setting) => (
          <div className="grid gap-4" key={setting.name}>
            <h3 className="text-lg font-semibold">
              {setting.translationKey
                ? t(setting.translationKey)
                : setting.name}
            </h3>

            {setting.sub.map((subMenu) => {
              if (subMenu.nativeOnly && !isNativePlatform()) {
                return null;
              }

              return (
                <Link to={subMenu.href} key={subMenu.name}>
                  <Button
                    variant="ghost"
                    className="justify-between w-full px-0"
                  >
                    <div className="flex items-center gap-2">
                      <span>
                        {subMenu.translationKey
                          ? t(subMenu.translationKey)
                          : subMenu.name}
                      </span>
                      {subMenu.href === "updates" && pendingUpdate && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-bold">
                          v{pendingUpdate.version}
                        </span>
                      )}
                    </div>
                    <ChevronRight className="w-4 h-4" />
                  </Button>
                </Link>
              );
            })}
          </div>
        ))}
      </CardContent>
      <CardFooter className="flex flex-col gap-2"></CardFooter>
    </Card>
  );
}

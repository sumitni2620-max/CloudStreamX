import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Shield, FileText, Scale, X } from "lucide-react";

type LegalTab = "privacy" | "terms" | "copyright" | null;

export function Footer() {
  const { t } = useTranslation();
  const [activeLegal, setActiveLegal] = useState<LegalTab>(null);

  return (
    <>
      <footer className="w-full border-t border-zinc-800 bg-black/95">
        <div className="container px-4 md:px-6 py-4">
          <div className="flex flex-col md:flex-row items-center justify-between gap-4">
            <p className="text-sm text-gray-400">
              {t("footer.copyright", "© 2026 CloudStreamX. All rights reserved.")}
            </p>
            <div className="flex flex-wrap justify-center md:justify-end gap-4">
              <button
                type="button"
                onClick={() => setActiveLegal("privacy")}
                className="text-sm text-gray-400 hover:text-emerald-400 transition-colors cursor-pointer"
              >
                {t("footer.privacy")}
              </button>
              <button
                type="button"
                onClick={() => setActiveLegal("terms")}
                className="text-sm text-gray-400 hover:text-emerald-400 transition-colors cursor-pointer"
              >
                {t("footer.terms")}
              </button>
              <button
                type="button"
                onClick={() => setActiveLegal("copyright")}
                className="text-sm text-gray-400 hover:text-emerald-400 transition-colors cursor-pointer"
              >
                Copyright Act
              </button>
            </div>
          </div>
        </div>
      </footer>

      {activeLegal && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
          onClick={() => setActiveLegal(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-zinc-950 text-zinc-100 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800 bg-zinc-900/60">
              <div className="flex items-center gap-2.5">
                {activeLegal === "privacy" && <Shield className="w-5 h-5 text-emerald-400" />}
                {activeLegal === "terms" && <FileText className="w-5 h-5 text-cyan-400" />}
                {activeLegal === "copyright" && <Scale className="w-5 h-5 text-amber-400" />}
                <h2 className="text-base font-bold text-white">
                  {activeLegal === "privacy" && "Privacy Policy — CloudStreamX"}
                  {activeLegal === "terms" && "Terms of Service — CloudStreamX"}
                  {activeLegal === "copyright" && "Copyright Act & DMCA Notice"}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveLegal(null)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs sm:text-sm text-zinc-300 leading-relaxed max-h-[70vh] overflow-y-auto">
              {activeLegal === "privacy" && (
                <>
                  <p className="text-emerald-300 font-semibold">
                    CloudStreamX does NOT collect, track, or upload your personal user data.
                  </p>
                  <p>
                    All cloud drive tokens (Google Drive, Blomp, OneDrive, WebDAV), TMDB API keys,
                    watch history, and library metadata are stored strictly locally on your own device
                    (in your local app data folder and browser storage).
                  </p>
                  <p>
                    CloudStreamX has no central tracking servers and never sells or shares any user
                    information. You can clear all local data at any time using{" "}
                    <span className="text-white font-semibold">Purge Old Data</span> in Cloud Drives.
                  </p>
                </>
              )}

              {activeLegal === "terms" && (
                <>
                  <p className="text-cyan-300 font-semibold">
                    Bring-Your-Own-Storage (BYOS) Personal Media Player
                  </p>
                  <p>
                    CloudStreamX is a standalone client-side media player that connects only to cloud
                    storage accounts configured directly by the user. CloudStreamX does not host,
                    index, provide, or distribute any movies, web series, or anime.
                  </p>
                  <p>
                    <strong className="text-white">No Liability for User Content:</strong>{" "}
                    CloudStreamX and its developers are not responsible for any unwanted, unauthorized,
                    or pirated movies, web series, or anime stored or streamed by users through their
                    personal cloud accounts. You are solely responsible for all media you access.
                  </p>
                </>
              )}

              {activeLegal === "copyright" && (
                <>
                  <p className="text-amber-300 font-semibold">
                    Copyright Act &amp; DMCA Compliance
                  </p>
                  <p>
                    CloudStreamX respects the intellectual property rights of creators and complies
                    with applicable Copyright Acts (including the Digital Millennium Copyright Act /
                    DMCA and Indian Copyright Act).
                  </p>
                  <p>
                    Because CloudStreamX does not host or supply any video files, users must ensure
                    they own or hold valid rights/licenses for any movies, web series, or anime
                    streamed through the application. CloudStreamX is not liable for any copyright
                    infringement or pirated content stored on third-party cloud services by users.
                  </p>
                </>
              )}
            </div>

            <div className="flex items-center justify-between px-5 py-3 border-t border-zinc-800 bg-zinc-900/40 text-xs text-zinc-400">
              <span>© 2026 CloudStreamX. All rights reserved.</span>
              <button
                type="button"
                onClick={() => setActiveLegal(null)}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

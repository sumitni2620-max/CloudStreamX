import { useEffect, useState } from "react";

const SPLASH_SESSION_KEY = "cloudstreamx_splash_done";

export function StartupSplash() {
  const [visible, setVisible] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return sessionStorage.getItem(SPLASH_SESSION_KEY) !== "1";
    } catch {
      return true;
    }
  });
  const [fading, setFading] = useState(false);

  const dismiss = () => {
    if (fading) return;
    setFading(true);
    try {
      sessionStorage.setItem(SPLASH_SESSION_KEY, "1");
    } catch {}
    setTimeout(() => {
      setVisible(false);
    }, 450);
  };

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => {
      dismiss();
    }, 1750);
    return () => clearTimeout(timer);
  }, [visible]);

  if (!visible) return null;

  return (
    <div
      onClick={dismiss}
      role="presentation"
      className={`fixed inset-x-0 top-10 bottom-0 z-[90] flex flex-col items-center justify-center bg-[#050507] select-none cursor-pointer transition-opacity duration-500 ${
        fading ? "opacity-0 pointer-events-none" : "opacity-100"
      }`}
    >
      {/* Radial Emerald/Cyan Ambient Glow */}
      <div
        className="pointer-events-none absolute w-[420px] h-[420px] rounded-full opacity-40 blur-3xl"
        style={{
          background:
            "radial-gradient(circle, rgba(16,185,129,0.28) 0%, rgba(6,182,212,0.14) 45%, transparent 72%)",
        }}
      />

      {/* Animated Icon + Pulse Ring */}
      <div className="relative flex items-center justify-center mb-5">
        <div className="csx-ring-anim absolute w-24 h-24 rounded-3xl border border-emerald-400/50" />
        <img
          src="/icons/icon-256x256.png"
          alt="CloudStreamX"
          className="csx-logo-anim relative w-24 h-24 rounded-2xl object-contain"
        />
      </div>

      {/* Animated Wordmark */}
      <div className="csx-text-anim flex flex-col items-center gap-2">
        <div className="text-3xl md:text-4xl font-extrabold tracking-tight bg-gradient-to-r from-white via-zinc-200 to-zinc-400 bg-clip-text text-transparent">
          CloudStream<span className="text-emerald-400">X</span>
        </div>
        <div className="text-[10px] font-semibold uppercase tracking-[0.28em] text-zinc-400">
          Cinema-Grade Cloud Streaming
        </div>
      </div>

      {/* Sleek Shimmer Bar */}
      <div className="mt-7 w-40 h-[2px] rounded-full bg-zinc-800/90 overflow-hidden relative">
        <div className="csx-bar-anim absolute inset-0 bg-gradient-to-r from-transparent via-emerald-400 to-cyan-400" />
      </div>
    </div>
  );
}

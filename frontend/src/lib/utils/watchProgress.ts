export interface IWatchProgress {
  currentTime: number;
  duration: number;
  percent: number;
  updatedAt: number;
}

const STORAGE_KEY = "cloudstreamx_watch_progress";
export const WATCH_PROGRESS_EVENT = "cloudstreamx:watch-progress-updated";

function readAllProgress(): Record<string, IWatchProgress> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function normalizeProgressKey(key?: string | null): string {
  if (!key) return "";
  return key.trim();
}

export function saveWatchProgress(keys: Array<string | undefined | null>, currentTime: number, duration: number) {
  if (typeof window === "undefined") return;
  if (!Number.isFinite(currentTime) || !Number.isFinite(duration) || duration <= 0 || currentTime < 3) {
    return;
  }
  const percent = Math.min(100, Math.max(1, Math.round((currentTime / duration) * 100)));
  const entry: IWatchProgress = {
    currentTime,
    duration,
    percent,
    updatedAt: Date.now(),
  };

  const all = readAllProgress();
  for (const k of keys) {
    const norm = normalizeProgressKey(k);
    if (norm) {
      all[norm] = entry;
    }
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
    window.dispatchEvent(new CustomEvent(WATCH_PROGRESS_EVENT));
  } catch {}
}

export function getWatchProgress(keys: Array<string | undefined | null>): IWatchProgress | null {
  const all = readAllProgress();
  for (const k of keys) {
    const norm = normalizeProgressKey(k);
    if (norm && all[norm]) {
      return all[norm];
    }
  }
  return null;
}

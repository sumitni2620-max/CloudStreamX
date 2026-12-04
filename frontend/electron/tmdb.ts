import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import * as https from "https";
import { app, IpcMain } from "electron";

// Optional .env loader (dotenv is a devDependency and omitted from packaged app.asar)
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  require("dotenv").config();
} catch {}

const TMDB_API_KEY =
  process.env.TMDB_API_KEY ||
  process.env.VITE_TMDB_API_KEY ||
  "";

const TMDB_ACCESS_TOKEN =
  process.env.TMDB_ACCESS_TOKEN ||
  process.env.VITE_TMDB_ACCESS_TOKEN ||
  "";

const BASE_URL = "https://api.themoviedb.org/3";
const IMAGE_BASE_W500 = "https://image.tmdb.org/t/p/w500";
const IMAGE_BASE_ORIGINAL = "https://image.tmdb.org/t/p/original";
const IMAGE_BASE_W1280 = "https://image.tmdb.org/t/p/w1280";

export interface TMDBMediaItem {
  id: number;
  title: string;
  originalTitle?: string;
  mediaType: "movie" | "tv";
  releaseDate: string;
  year?: number;
  overview: string;
  posterPath: string | null;
  posterUrl: string | null;
  backdropPath: string | null;
  backdropUrl: string | null;
  voteAverage: number;
  voteCount: number;
  popularity: number;
  genreIds: number[];
}

export interface TMDBMovieDetails extends TMDBMediaItem {
  runtime?: number;
  genres: string[];
  tagline?: string;
  status?: string;
  contentRating?: string;
  director?: string;
  cast?: { name: string; character: string; avatar?: string }[];
}

// Persistent local cache (JSON file acting as local SQLite/KV store)
function getCacheFilePath(): string {
  try {
    const userDir = app.getPath("userData");
    return path.join(userDir, "kinnema_tmdb_cache.json");
  } catch {
    return path.join(os.tmpdir(), "kinnema_tmdb_cache.json");
  }
}

let memoryCache: Record<string, any> = {};

function loadCache() {
  try {
    const cp = getCacheFilePath();
    if (fs.existsSync(cp)) {
      memoryCache = JSON.parse(fs.readFileSync(cp, "utf8"));
    }
  } catch {
    memoryCache = {};
  }
}

function saveCache() {
  try {
    const cp = getCacheFilePath();
    fs.writeFileSync(cp, JSON.stringify(memoryCache, null, 2), "utf8");
  } catch {}
}

loadCache();

// Resilient HTTPS requester with retry to bypass CloudFront TLS renegotiations
function tmdbHttpsGet(apiPath: string, retries = 3): Promise<any> {
  return new Promise((resolve, reject) => {
    function attempt(remaining: number) {
      const options: https.RequestOptions = {
        hostname: "api.themoviedb.org",
        path: apiPath,
        method: "GET",
        headers: {
          Authorization: `Bearer ${TMDB_ACCESS_TOKEN}`,
          Accept: "application/json",
          "User-Agent": "CloudStreamX-Cinema/1.0 (Windows NT 10.0; Win64; x64)",
        },
        agent: false, // Prevent connection reuse issues with TLS renegotiation
        timeout: 10000,
      };

      const req = https.request(options, (res) => {
        let raw = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          raw += chunk;
        });
        res.on("end", () => {
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            try {
              const parsed = JSON.parse(raw);
              resolve(parsed);
            } catch (err: any) {
              reject(new Error("Failed to parse TMDB JSON: " + err.message));
            }
          } else if (res.statusCode === 429) {
            // Rate limit backoff
            const retryAfter = parseInt(res.headers["retry-after"] || "1", 10);
            setTimeout(() => attempt(remaining - 1), (retryAfter + 1) * 1000);
          } else {
            reject(new Error(`TMDB HTTP error ${res.statusCode}: ${raw.slice(0, 200)}`));
          }
        });
      });

      req.on("error", (err) => {
        if (remaining > 0) {
          setTimeout(() => attempt(remaining - 1), 600);
        } else {
          reject(err);
        }
      });

      req.on("timeout", () => {
        req.destroy();
        if (remaining > 0) {
          setTimeout(() => attempt(remaining - 1), 600);
        } else {
          reject(new Error("TMDB request timed out"));
        }
      });

      req.end();
    }

    attempt(retries);
  });
}

/**
 * Searches for movie / TV metadata using TMDB API
 */
export async function searchMedia(query: string, year?: number): Promise<TMDBMediaItem[]> {
  const cleanQ = query.trim();
  if (!cleanQ) return [];

  const cacheKey = `search:${cleanQ.toLowerCase()}_${year || ""}`;
  if (memoryCache[cacheKey]) {
    return memoryCache[cacheKey];
  }

  try {
    const params = new URLSearchParams({
      query: cleanQ,
      include_adult: "false",
      api_key: TMDB_API_KEY,
    });
    if (year) {
      params.set("year", year.toString());
      params.set("first_air_date_year", year.toString());
    }

    const data = await tmdbHttpsGet(`/3/search/multi?${params.toString()}`);
    const results: TMDBMediaItem[] = (data.results || [])
      .filter((item: any) => item.media_type === "movie" || item.media_type === "tv")
      .map((item: any) => {
        const isMovie = item.media_type === "movie";
        const title = isMovie ? item.title : item.name;
        const relDate = isMovie ? item.release_date : item.first_air_date;
        const itemYear = relDate ? parseInt(relDate.slice(0, 4), 10) : undefined;

        return {
          id: item.id,
          title: title || cleanQ,
          originalTitle: isMovie ? item.original_title : item.original_name,
          mediaType: isMovie ? "movie" : "tv",
          releaseDate: relDate || "",
          year: itemYear,
          overview: item.overview || "",
          posterPath: item.poster_path || null,
          posterUrl: item.poster_path ? `${IMAGE_BASE_W500}${item.poster_path}` : null,
          backdropPath: item.backdrop_path || null,
          backdropUrl: item.backdrop_path ? `${IMAGE_BASE_W1280}${item.backdrop_path}` : null,
          voteAverage: item.vote_average ? Math.round(item.vote_average * 10) / 10 : 0,
          voteCount: item.vote_count || 0,
          popularity: item.popularity || 0,
          genreIds: item.genre_ids || [],
        };
      });

    memoryCache[cacheKey] = results;
    saveCache();
    return results;
  } catch (err: any) {
    console.warn("[TMDB Search Error]:", err.message);
    return [];
  }
}

/**
 * Gets full movie / TV show details (runtime, genres, tagline)
 */
export async function getMediaDetails(
  id: number,
  mediaType: "movie" | "tv" = "movie"
): Promise<TMDBMovieDetails | null> {
  const cacheKey = `details:${mediaType}_${id}`;
  if (memoryCache[cacheKey]) {
    return memoryCache[cacheKey];
  }

  try {
    const isMovie = mediaType === "movie";
    const append = isMovie ? "release_dates,credits" : "content_ratings,credits";
    const data = await tmdbHttpsGet(`/3/${mediaType}/${id}?append_to_response=${append}&api_key=${TMDB_API_KEY}`);
    const title = isMovie ? data.title : data.name;
    const relDate = isMovie ? data.release_date : data.first_air_date;
    const year = relDate ? parseInt(relDate.slice(0, 4), 10) : undefined;

    let contentRating = "";
    if (isMovie && data.release_dates?.results) {
      const us = data.release_dates.results.find((r: any) => r.iso_3166_1 === "US");
      const ind = data.release_dates.results.find((r: any) => r.iso_3166_1 === "IN");
      const gb = data.release_dates.results.find((r: any) => r.iso_3166_1 === "GB");
      const pick = us || ind || gb || data.release_dates.results.find((r: any) => r.release_dates?.some((d: any) => d.certification));
      if (pick && pick.release_dates) {
        const certObj = pick.release_dates.find((d: any) => d.certification && d.certification.trim());
        if (certObj) contentRating = certObj.certification.trim();
      }
    } else if (!isMovie && data.content_ratings?.results) {
      const us = data.content_ratings.results.find((r: any) => r.iso_3166_1 === "US");
      const pick = us || data.content_ratings.results.find((r: any) => r.rating && r.rating.trim());
      if (pick && pick.rating) {
        contentRating = pick.rating.trim();
      }
    }

    const director = data.credits?.crew?.find((c: any) => c.job === "Director")?.name;
    const cast = (data.credits?.cast || []).slice(0, 6).map((c: any) => ({
      name: c.name,
      character: c.character || "",
      avatar: c.profile_path ? `https://image.tmdb.org/t/p/w185${c.profile_path}` : undefined,
    }));

    const details: TMDBMovieDetails = {
      id: data.id,
      title: title || "",
      originalTitle: isMovie ? data.original_title : data.original_name,
      mediaType,
      releaseDate: relDate || "",
      year,
      overview: data.overview || "",
      posterPath: data.poster_path || null,
      posterUrl: data.poster_path ? `${IMAGE_BASE_W500}${data.poster_path}` : null,
      backdropPath: data.backdrop_path || null,
      backdropUrl: data.backdrop_path ? `${IMAGE_BASE_ORIGINAL}${data.backdrop_path}` : null,
      voteAverage: data.vote_average ? Math.round(data.vote_average * 10) / 10 : 0,
      voteCount: data.vote_count || 0,
      popularity: data.popularity || 0,
      genreIds: (data.genres || []).map((g: any) => g.id),
      runtime: isMovie ? data.runtime : data.episode_run_time?.[0],
      genres: (data.genres || []).map((g: any) => g.name),
      tagline: data.tagline || undefined,
      status: data.status || undefined,
      contentRating: contentRating || undefined,
      director,
      cast,
    };

    memoryCache[cacheKey] = details;
    saveCache();
    return details;
  } catch (err: any) {
    console.warn("[TMDB Details Error]:", err.message);
    return null;
  }
}

export function registerTmdbIpcHandlers(ipcMain: IpcMain): void {
  ipcMain.handle("tmdb:search", async (_event, payload: { query: string; year?: number }) => {
    return await searchMedia(payload.query, payload.year);
  });

  ipcMain.handle(
    "tmdb:details",
    async (_event, payload: { id: number; mediaType?: "movie" | "tv" }) => {
      return await getMediaDetails(payload.id, payload.mediaType || "movie");
    }
  );

  ipcMain.handle("tmdb:clearCache", async () => {
    memoryCache = {};
    try {
      const cp = getCacheFilePath();
      if (fs.existsSync(cp)) fs.unlinkSync(cp);
    } catch {}
    return { success: true };
  });
}

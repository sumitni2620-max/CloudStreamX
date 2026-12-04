import { get as idbGet, set as idbSet } from "idb-keyval";
import { ICloudMovie } from "../stores/cloudStorage.store";
import { TMDB_ACCESS_TOKEN, TMDB_API_KEY } from "../constants";

export interface TMDBMediaResult {
  id: number;
  title: string;
  originalTitle?: string;
  mediaType: "movie" | "tv";
  releaseDate: string;
  year?: number;
  overview: string;
  posterUrl: string | null;
  backdropUrl: string | null;
  voteAverage: number;
  voteCount: number;
  genres?: string[];
  originalLanguage?: string;
  originCountry?: string[];
  runtime?: number;
  contentRating?: string;
  director?: string;
  cast?: { name: string; character: string; avatar?: string }[];
}

const memoryCache = new Map<string, TMDBMediaResult | null>();

export class MovieMetadataService {
  static getCustomTmdbHeaders(): Record<string, string> {
    const headers: Record<string, string> = {};
    if (typeof window !== "undefined") {
      try {
        const k = (localStorage.getItem("cloudstreamx_tmdb_api_key") || "").trim();
        const t = (localStorage.getItem("cloudstreamx_tmdb_access_token") || "").trim();
        if (k) headers["X-TMDB-Key"] = k;
        if (t) headers["X-TMDB-Token"] = t;
      } catch {}
    }
    return headers;
  }

  static clearCache() {
    memoryCache.clear();
  }
  /**
   * Cleans raw video filenames to extract the real Movie / Show Title and Year.
   * Handles scene tags, release groups, codecs, languages, resolution, etc.
   * Example: "Dhurandhar.2025.720p.10Bit.HEVC.Hindi.Uncensored.DS4K.WEB-DL.5.1.ESub.x265-.mkv"
   * Output: { title: "Dhurandhar", year: 2025 }
   */
  static parseMovieFilename(filename: string): { title: string; year?: number } {
    if (!filename) return { title: "Movie" };

    // 1. Remove file extensions
    let clean = filename.replace(/\.(mkv|mp4|avi|mov|wmv|webm|flv|m4v|ts)$/i, "");

    // 2. Remove bracketed / parenthesized groups like [Hindi-Tamil DD 2.0] or (2024)
    const yearInBrackets = clean.match(/[\(\[]\s*(19\d\d|20\d\d)\s*[\)\]]/);
    let extractedYear: number | undefined = yearInBrackets ? parseInt(yearInBrackets[1], 10) : undefined;
    clean = clean.replace(/\[.*?\]|\(.*?\)/g, " ");

    // Normalize dots, underscores, dashes BEFORE word-boundary (\b) regexes (since '_' is a word char in JS)
    clean = clean.replace(/[\._\-+]/g, " ").replace(/\s+/g, " ").trim();

    // 3. Look for standalone 4-digit year (1900-2099)
    if (!extractedYear) {
      const yearMatch = clean.match(/\b(19\d\d|20\d\d)\b/);
      if (yearMatch && yearMatch.index !== undefined && yearMatch.index > 1) {
        extractedYear = parseInt(yearMatch[1], 10);
        clean = clean.slice(0, yearMatch.index);
      }
    } else {
      const yearIdx = clean.indexOf(extractedYear.toString());
      if (yearIdx > 1) {
        clean = clean.slice(0, yearIdx);
      }
    }

    // 4. Cut off at "Season" or "Episode" or "S01"
    const seasonMatch = clean.match(/\b(season\s*\d+|s\d{1,2}|ep\d{1,3}|episode)\b/i);
    if (seasonMatch && seasonMatch.index !== undefined && seasonMatch.index > 2) {
      clean = clean.slice(0, seasonMatch.index);
    }

    // 5. Remove common video quality, audio and release tags
    const junkRegex =
      /\b(2160p|1080p|720p|480p|360p|4k|uhd|fhd|hd|hdr|10bit|8bit|hevc|x265|x264|h\.264|h264|avc|bluray|blu-ray|bdrip|web-dl|webrip|brrip|dvdrip|ds4k|hq|hindi|tamil|telugu|english|japanese|dual\s*audio|multi\s*audio|uncensored|line|ddp|dd|atmos|truehd|dts|5\.1|7\.1|2\.0|aac|ac3|esub|msubs|sub|delay.*|status.*|confirmed.*)\b/gi;
    clean = clean.replace(junkRegex, " ");

    // 6. Replace dots, underscores, dashes with spaces
    clean = clean.replace(/[\._\-+]/g, " ").replace(/\s+/g, " ").trim();

    return {
      title: clean || filename,
      year: extractedYear,
    };
  }

  /**
   * Searches TMDB for a movie or TV show by title and optional year
   */
  static async searchTMDB(
    title: string,
    year?: number,
    preferredType?: "movie" | "tv"
  ): Promise<TMDBMediaResult | null> {
    const cleanTitle = title.trim();
    if (!cleanTitle) return null;

    const cacheKey = `tmdb_meta_v3_${preferredType || "any"}_${cleanTitle.toLowerCase()}_${year || ""}`;

    // 1. Check in-memory cache
    if (memoryCache.has(cacheKey)) {
      return memoryCache.get(cacheKey) || null;
    }

    // 2. Check IndexedDB persistent cache
    try {
      const cached = await idbGet<TMDBMediaResult>(cacheKey);
      if (cached) {
        memoryCache.set(cacheKey, cached);
        return cached;
      }
    } catch {}

    // 3. Perform network search (Electron IPC -> Vite API Fallback)
    let rawResults: any[] = [];

    // Attempt A: Electron IPC Bridge
    if (typeof window !== "undefined" && (window as any).electronAPI?.invoke) {
      try {
        rawResults = await (window as any).electronAPI.invoke("tmdb:search", {
          query: cleanTitle,
          year,
        });
      } catch (e) {
        console.warn("Electron TMDB IPC failed, falling back to HTTP:", e);
      }
    }

    // Attempt B: HTTP API fallback
    if (!rawResults || rawResults.length === 0) {
      try {
        const params = new URLSearchParams({ query: cleanTitle });
        if (year) params.set("year", year.toString());
        if (preferredType) params.set("type", preferredType);
        const res = await fetch(`/api/tmdb/search?${params.toString()}`, {
          headers: this.getCustomTmdbHeaders(),
        });
        if (res.ok) {
          const data = await res.json();
          rawResults = (data.results || []).map((item: any) => {
            const isMovie = item.media_type === "movie" || !item.media_type;
            const itemTitle = isMovie ? item.title : item.name;
            const relDate = isMovie ? item.release_date : item.first_air_date;
            const itemYear = relDate ? parseInt(relDate.slice(0, 4), 10) : undefined;
            return {
              id: item.id,
              title: itemTitle || cleanTitle,
              originalTitle: isMovie ? item.original_title : item.original_name,
              mediaType: isMovie ? "movie" : "tv",
              releaseDate: relDate || "",
              year: itemYear,
              overview: item.overview || "",
              posterUrl: item.poster_path ? `https://image.tmdb.org/t/p/w500${item.poster_path}` : null,
              backdropUrl: item.backdrop_path ? `https://image.tmdb.org/t/p/w1280${item.backdrop_path}` : null,
              voteAverage: item.vote_average ? Math.round(item.vote_average * 10) / 10 : 0,
              voteCount: item.vote_count || 0,
              originalLanguage: item.original_language,
              originCountry: item.origin_country,
            };
          });
        }
      } catch (err) {
        console.warn("TMDB HTTP fetch notice:", err);
      }
    }

    // Attempt C: Smart fallback — retry without year first (handles regional/upcoming release year mismatch)
    if ((!rawResults || rawResults.length === 0) && year !== undefined) {
      const noYearRes = await this.searchTMDB(cleanTitle, undefined, preferredType);
      if (noYearRes) return noYearRes;
    }

    // Attempt D: If specific query didn't find results, try progressive core keywords (first 4 words)
    if ((!rawResults || rawResults.length === 0) && cleanTitle.includes(" ")) {
      const words = cleanTitle.split(" ").filter(Boolean);
      if (words.length > 4) {
        const fourWords = words.slice(0, 4).join(" ");
        const res4 = await this.searchTMDB(fourWords, undefined, preferredType);
        if (res4) return res4;
      }
      if (words.length > 3 && !/^(the|a|an)$/i.test(words[0])) {
        const threeWords = words.slice(0, 3).join(" ");
        const res3 = await this.searchTMDB(threeWords, undefined, preferredType);
        if (res3) return res3;
      }
    }

    if (rawResults && rawResults.length > 0) {
      const normQuery = cleanTitle.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
      const queryWords = normQuery.split(" ").filter((w) => w.length > 1);
      const scoreItem = (item: any) => {
        let score = 0;
        const t = (item.title || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
        const ot = (item.originalTitle || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
        const tWords = new Set(t.split(" ").filter(Boolean));
        const otWords = new Set(ot.split(" ").filter(Boolean));

        let matchedTitle = false;
        if (t === normQuery || ot === normQuery) {
          score += 140;
          matchedTitle = true;
        } else if (t.startsWith(normQuery) || ot.startsWith(normQuery)) {
          score += 75;
          matchedTitle = true;
        } else if (t.includes(normQuery) || ot.includes(normQuery)) {
          score += 55;
          matchedTitle = true;
        } else if (queryWords.length > 0) {
          const hits = queryWords.filter((w) => tWords.has(w) || otWords.has(w)).length;
          const ratio = hits / queryWords.length;
          if (ratio >= 0.8 && Math.abs(tWords.size - queryWords.length) <= 2) {
            score += 45;
            matchedTitle = true;
          }
        }

        if (!matchedTitle) return -999; // Reject unrelated fuzzy matches (e.g. "3 Lads, an American Fool and One Night")

        if (year && item.year) {
          const diff = Math.abs(item.year - year);
          if (diff === 0) score += 80;
          else if (diff === 1) score += 40;
          else if (diff > 5) score -= 60;
        }
        if (preferredType && item.mediaType === preferredType) score += 30;
        else if (!preferredType && item.mediaType === "movie") score += 20;
        if ((item.voteCount || 0) > 50) score += 10;
        return score;
      };

      const scored = [...rawResults].sort((a, b) => scoreItem(b) - scoreItem(a));
      const topMatch = scored[0];
      if (!topMatch || scoreItem(topMatch) < 35) {
        memoryCache.set(cacheKey, null);
        return null;
      }
      const isMovie = topMatch.mediaType === "movie" || !topMatch.mediaType;

      let contentRating = "";
      let runtime = topMatch.runtime;
      let genres = topMatch.genres || [];
      let director: string | undefined;
      let cast: { name: string; character: string; avatar?: string }[] | undefined;

      try {
        const detRes = await fetch(`/api/tmdb/details?id=${topMatch.id}&type=${isMovie ? "movie" : "tv"}`, {
          headers: this.getCustomTmdbHeaders(),
        });
        if (detRes.ok) {
          const details = await detRes.json();
          if (details.runtime) runtime = details.runtime;
          if (details.episode_run_time?.[0]) runtime = details.episode_run_time[0];
          if (typeof details.vote_average === "number" && details.vote_average > 0) {
            topMatch.voteAverage = Math.round(details.vote_average * 10) / 10;
          }
          if (typeof details.vote_count === "number" && details.vote_count > 0) {
            topMatch.voteCount = details.vote_count;
          }
          if (details.genres && Array.isArray(details.genres)) {
            genres = details.genres.map((g: any) => g.name);
          }

          if (isMovie && details.release_dates?.results) {
            const results = details.release_dates.results;
            const us = results.find((r: any) => r.iso_3166_1 === "US");
            const ind = results.find((r: any) => r.iso_3166_1 === "IN");
            const gb = results.find((r: any) => r.iso_3166_1 === "GB");
            const pick = us || ind || gb || results.find((r: any) => r.release_dates?.some((d: any) => d.certification));
            if (pick && pick.release_dates) {
              const cert = pick.release_dates.find((d: any) => d.certification && d.certification.trim());
              if (cert) contentRating = cert.certification.trim();
            }
          } else if (!isMovie && details.content_ratings?.results) {
            const results = details.content_ratings.results;
            const us = results.find((r: any) => r.iso_3166_1 === "US");
            const pick = us || results.find((r: any) => r.rating && r.rating.trim());
            if (pick && pick.rating) {
              contentRating = pick.rating.trim();
            }
          }

          director = details.credits?.crew?.find((c: any) => c.job === "Director")?.name;
          if (details.credits?.cast && Array.isArray(details.credits.cast)) {
            cast = details.credits.cast.slice(0, 6).map((c: any) => ({
              name: c.name,
              character: c.character || "",
              avatar: c.profile_path ? `https://image.tmdb.org/t/p/w185${c.profile_path}` : undefined,
            }));
          }
        }
      } catch (err) {
        console.warn("Failed fetching detailed TMDB certification/cast:", err);
      }

      // Infer user-friendly age recommendation if censor rating is not in TMDB
      const finalRating = this.inferAgeRating(genres, contentRating);

      const result: TMDBMediaResult = {
        id: topMatch.id,
        title: topMatch.title || cleanTitle,
        originalTitle: topMatch.originalTitle,
        mediaType: topMatch.mediaType || "movie",
        releaseDate: topMatch.releaseDate || "",
        year: topMatch.year || year,
        overview: topMatch.overview || "",
        posterUrl: topMatch.posterUrl || (topMatch.posterPath ? `https://image.tmdb.org/t/p/w500${topMatch.posterPath}` : null),
        backdropUrl: topMatch.backdropUrl || (topMatch.backdropPath ? `https://image.tmdb.org/t/p/w1280${topMatch.backdropPath}` : null),
        voteAverage: topMatch.voteAverage || 0,
        voteCount: topMatch.voteCount || 0,
        genres,
        originalLanguage: topMatch.originalLanguage,
        originCountry: topMatch.originCountry,
        runtime,
        contentRating: finalRating,
        director,
        cast,
      };

      memoryCache.set(cacheKey, result);
      try {
        await idbSet(cacheKey, result);
      } catch {}
      return result;
    }

    memoryCache.set(cacheKey, null);
    return null;
  }

  static seasonEpisodeCache = new Map<string, Record<number, { name: string; overview?: string; runtime?: number }>>();

  static async getSeasonEpisodes(
    tmdbId: number,
    season: number
  ): Promise<Record<number, { name: string; overview?: string; runtime?: number }>> {
    const key = `${tmdbId}_s${season}`;
    const cached = this.seasonEpisodeCache.get(key);
    if (cached) return cached;

    try {
      const res = await fetch(`/api/tmdb/season?id=${tmdbId}&season=${season}`, {
        headers: this.getCustomTmdbHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        const map: Record<number, { name: string; overview?: string; runtime?: number }> = {};
        if (Array.isArray(data?.episodes)) {
          for (const ep of data.episodes) {
            if (typeof ep.episode_number === "number" && ep.name) {
              map[ep.episode_number] = {
                name: ep.name,
                overview: ep.overview || undefined,
                runtime: ep.runtime || undefined,
              };
            }
          }
        }
        this.seasonEpisodeCache.set(key, map);
        return map;
      }
    } catch {}
    return {};
  }

  /**
   * Infers a user-friendly age recommendation (e.g., 16+, 13+, U/A, U, PG)
   * based on movie/show genres when official TMDB censor certification is missing.
   */
  static inferAgeRating(genres?: string[], officialRating?: string): string {
    if (officialRating && officialRating.trim() && officialRating !== "NR" && officialRating !== "Not Rated") {
      return officialRating.trim();
    }
    if (!genres || genres.length === 0) return "U/A";

    const gLower = genres.map((g) => g.toLowerCase());

    // Heavy / mature genres -> 16+
    if (gLower.some((g) => g.includes("horror") || g.includes("crime") || g.includes("thriller") || g.includes("war"))) {
      return "16+";
    }

    // Action, Sci-Fi, Mystery, Fantasy -> 13+
    if (gLower.some((g) => g.includes("action") || g.includes("mystery") || g.includes("sci-fi") || g.includes("fantasy"))) {
      return "13+";
    }

    // Animation, Family, Kids -> U
    if (gLower.some((g) => g.includes("animation") || g.includes("family") || g.includes("kids"))) {
      return "U";
    }

    // General Drama, Comedy, Romance -> U/A
    return "U/A";
  }

  /**
   * Enriches an ICloudMovie item with official TMDB poster, backdrop, clean title, and overview
   */
  static parseSeriesEpisode(filename: string): {
    isSeries: boolean;
    isAnime: boolean;
    season?: number;
    episode?: number;
    showTitle: string;
  } {
    const base = (filename || "").replace(/\.(mkv|mp4|avi|mov|wmv|webm|flv|m4v|ts)$/i, "");
    const hasAnimeTag = /^\[.*?\]/.test(base) || /\b(subsplease|erai-raws|horriblesubs|judas|ember|anime|ova|ona)\b/i.test(base);

    // 1. Standard S01E05 or 1x05
    const seMatch = base.match(/\bS(\d{1,2})\s*E(\d{1,3})\b/i) || base.match(/\b(\d{1,2})x(\d{1,3})\b/i);
    if (seMatch) {
      const idx = seMatch.index ?? 0;
      const showTitle = this.parseMovieFilename(base.slice(0, idx)).title || this.parseMovieFilename(base).title;
      return {
        isSeries: true,
        isAnime: hasAnimeTag,
        season: parseInt(seMatch[1], 10),
        episode: parseInt(seMatch[2], 10),
        showTitle,
      };
    }

    // 2. "Season 1 Episode 5" or "Ep 05" / "Episode 05"
    const epWordMatch = base.match(/\b(?:season\s*(\d{1,2})\s*)?(?:episode|ep)\s*\.?\s*(\d{1,3})\b/i);
    if (epWordMatch) {
      const idx = epWordMatch.index ?? 0;
      const showTitle = this.parseMovieFilename(base.slice(0, idx)).title || this.parseMovieFilename(base).title;
      return {
        isSeries: true,
        isAnime: hasAnimeTag,
        season: epWordMatch[1] ? parseInt(epWordMatch[1], 10) : 1,
        episode: parseInt(epWordMatch[2], 10),
        showTitle,
      };
    }

    // 3. Anime style: "[SubsPlease] Solo Leveling - 08 (1080p)" or "Solo Leveling - 08 [1080p]" or "Fool.Night.01.1080p"
    const animeDashMatch = base.match(/(?:\[.*?\]\s*)?(.+?)\s+-\s+(\d{1,3})(?:v\d)?(?:\s*[\(\[]|\s*$)/i);
    if (animeDashMatch && (hasAnimeTag || /\b(1080p|720p|480p|hevc|x265|10bit)\b/i.test(base))) {
      const showTitle = this.parseMovieFilename(animeDashMatch[1]).title;
      return {
        isSeries: true,
        isAnime: true,
        season: 1,
        episode: parseInt(animeDashMatch[2], 10),
        showTitle,
      };
    }

    const animeSpaceMatch = base.match(/(?:\[.*?\]\s*)?(.+?)[\s._]+(\d{2,3})(?:v\d)?(?=[\s._]*(?:\(|\[|\b(?:2160p|1080p|720p|480p|hevc|x265|x264|10bit|web|bluray)\b))/i);
    if (animeSpaceMatch) {
      const epNum = parseInt(animeSpaceMatch[2], 10);
      if (epNum > 0 && epNum < 400) {
        const showTitle = this.parseMovieFilename(animeSpaceMatch[1]).title;
        if (showTitle) {
          return {
            isSeries: true,
            isAnime: true,
            season: 1,
            episode: epNum,
            showTitle,
          };
        }
      }
    }

    return {
      isSeries: false,
      isAnime: false,
      showTitle: this.parseMovieFilename(filename).title,
    };
  }

  static async enrichMovie(movie: ICloudMovie): Promise<ICloudMovie> {
    const epInfo = this.parseSeriesEpisode(movie.title);
    const { title, year } = this.parseMovieFilename(movie.title);

    // If the movie already has a real TMDB poster AND real content rating (and episodeTitle if TV), return immediately
    if (
      movie.poster &&
      movie.poster.includes("image.tmdb.org") &&
      movie.contentRating &&
      movie.cast &&
      movie.cast.length > 0 &&
      (!epInfo.isSeries || Boolean(movie.episodeTitle))
    ) {
      if (epInfo.isSeries && !movie.mediaType) {
        return {
          ...movie,
          mediaType: "tv",
          seriesTitle: movie.seriesTitle || epInfo.showTitle,
          season: movie.season ?? epInfo.season,
          episode: movie.episode ?? epInfo.episode,
          isAnime: movie.isAnime ?? epInfo.isAnime,
        };
      }
      return movie;
    }

    const searchTitle = epInfo.isSeries ? epInfo.showTitle : title;
    const tmdbMeta = await this.searchTMDB(
      searchTitle,
      epInfo.isSeries ? undefined : year,
      epInfo.isSeries ? "tv" : undefined
    );

    const getSourceLabel = (s: ICloudMovie["source"]) =>
      s === "blomp" ? "Blomp Cloud" : s === "terabox" ? "TeraBox" : s === "onedrive" ? "OneDrive" : "Google Drive";

    if (tmdbMeta) {
      const derivedRating = this.inferAgeRating(tmdbMeta.genres, tmdbMeta.contentRating);
      const formattedVotes =
        tmdbMeta.voteCount >= 1000
          ? `${(tmdbMeta.voteCount / 1000).toFixed(1).replace(/\.0$/, "")}k`
          : tmdbMeta.voteCount > 0
          ? `${tmdbMeta.voteCount}`
          : "";
      const cleanSourceLabel = getSourceLabel(movie.source);
      const isTvFromTmdbOrName = epInfo.isSeries || tmdbMeta.mediaType === "tv";
      const hasAnimation = (tmdbMeta.genres || []).some((g) => g.toLowerCase().includes("animation"));
      const isJapaneseOrigin =
        tmdbMeta.originalLanguage === "ja" ||
        (tmdbMeta.originCountry || []).includes("JP");
      const isAnimeDetected =
        epInfo.isAnime ||
        (isTvFromTmdbOrName && hasAnimation && (isJapaneseOrigin || /\banime\b/i.test(movie.title)));
      const targetSeason = epInfo.season ?? movie.season ?? 1;
      const targetEpisode = epInfo.episode ?? movie.episode ?? 1;
      let episodeTitle = movie.episodeTitle;
      let epRuntime = tmdbMeta.runtime;
      if (isTvFromTmdbOrName && tmdbMeta.id) {
        const epMap = await this.getSeasonEpisodes(tmdbMeta.id, targetSeason);
        const epDetails = epMap[targetEpisode];
        if (epDetails?.name) {
          episodeTitle = epDetails.name;
        }
        if (epDetails?.runtime) {
          epRuntime = epDetails.runtime;
        }
      }
      return {
        ...movie,
        title: tmdbMeta.title || searchTitle || movie.title,
        mediaType: isTvFromTmdbOrName ? "tv" : "movie",
        seriesTitle: isTvFromTmdbOrName ? (tmdbMeta.title || epInfo.showTitle) : undefined,
        season: isTvFromTmdbOrName ? targetSeason : undefined,
        episode: isTvFromTmdbOrName ? targetEpisode : undefined,
        episodeTitle: isTvFromTmdbOrName ? episodeTitle : undefined,
        isAnime: isAnimeDetected,
        sourceLabel: cleanSourceLabel,
        poster: tmdbMeta.posterUrl || movie.poster,
        backdrop: tmdbMeta.backdropUrl || tmdbMeta.posterUrl || movie.backdrop,
        overview: tmdbMeta.overview || movie.overview,
        year: tmdbMeta.year || movie.year,
        duration: epRuntime ? `${Math.floor(epRuntime / 60)}h ${epRuntime % 60}m` : movie.duration,
        contentRating: derivedRating,
        rating: tmdbMeta.voteAverage || movie.rating,
        imdbRating: tmdbMeta.voteAverage ? tmdbMeta.voteAverage.toString() : movie.imdbRating,
        imdbVotes: formattedVotes,
        cast: tmdbMeta.cast && tmdbMeta.cast.length > 0 ? tmdbMeta.cast : movie.cast,
        director: tmdbMeta.director || movie.director,
        genre: tmdbMeta.genres && tmdbMeta.genres.length > 0 ? tmdbMeta.genres : movie.genre,
      };
    }

      const baseSourceLabel = getSourceLabel(movie.source);
      return {
        ...movie,
        title: searchTitle || title || movie.title,
        mediaType: epInfo.isSeries ? "tv" : "movie",
        seriesTitle: epInfo.isSeries ? epInfo.showTitle : undefined,
        season: epInfo.isSeries ? epInfo.season : undefined,
        episode: epInfo.isSeries ? epInfo.episode : undefined,
        isAnime: epInfo.isAnime,
        year: year || movie.year || new Date().getFullYear(),
        poster: movie.poster || "https://images.unsplash.com/photo-1536440136628-849c177e76a1?w=500&q=80",
        backdrop: movie.backdrop || "https://images.unsplash.com/photo-1574375927938-d5a98e8ffe85?w=1280&q=80",
        overview:
          movie.overview && !movie.overview.includes("Inspected with Method 1")
            ? movie.overview
            : `Temporary local metadata — "${searchTitle || title || movie.title}" was not found on TMDB. Ready to stream directly from ${baseSourceLabel} (${movie.fileSize || "Cloud"}, ${movie.codec || "HD"}).`,
        sourceLabel: `${baseSourceLabel} (Temporary Metadata)`,
        contentRating: movie.contentRating || "U/A",
      };
  }

  /**
   * Batch enriches a list of cloud movies with TMDB metadata
   */
  static async enrichMovies(movies: ICloudMovie[]): Promise<ICloudMovie[]> {
    const enriched: ICloudMovie[] = [];
    for (const movie of movies) {
      try {
        const m = await this.enrichMovie(movie);
        enriched.push(m);
      } catch {
        enriched.push(movie);
      }
    }
    return enriched;
  }
}

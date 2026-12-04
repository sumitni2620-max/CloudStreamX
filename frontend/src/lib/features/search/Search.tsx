import { MoviePreviewModal } from "@/components/MoviePreviewModal";
import { Input } from "@/components/ui/input";
import { ICloudMovie, useCloudStorageStore } from "@/lib/stores/cloudStorage.store";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Film, Play, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

export function SearchFeature() {
  const { t } = useTranslation();
  const [search, setSearch] = useState<string>("");
  const [selectedMovie, setSelectedMovie] = useState<ICloudMovie | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchParams = useSearch({ from: "/search" });
  const movies = useCloudStorageStore((state) => state.movies);
  const navigate = useNavigate();

  useEffect(() => {
    if (searchParams?.q) {
      setSearch(searchParams.q);
    }

    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 210);
  }, []);

  useEffect(() => {
    if (search.length === 0) {
      navigate({ to: "/search" });
      return;
    }

    navigate({ to: "/search", search: { q: search } });
  }, [search]);

  const filteredMovies = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return movies;
    return movies.filter(
      (movie) =>
        (movie.title || "").toLowerCase().includes(q) ||
        (movie.overview || "").toLowerCase().includes(q)
    );
  }, [movies, search]);

  return (
    <>
      <main className="pt-24 pb-16">
        <div className="p-5">
          <div className="relative mb-8">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-500" />
            <Input
              ref={searchInputRef}
              type="search"
              value={search}
              placeholder="Search movies in your connected Cloud Drives..."
              className="pl-10 bg-zinc-900 border-zinc-800 text-white w-full"
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {filteredMovies.length === 0 ? (
              <div className="col-span-full text-center text-gray-500 py-12">
                {movies.length === 0
                  ? "No movies found in your Cloud Drives yet. Scan a drive first."
                  : t("search.noResults", "No matching movies found in your Cloud Drives.")}
              </div>
            ) : (
              filteredMovies.map((movie) => (
                <div
                  key={movie.id}
                  onClick={() => setSelectedMovie(movie)}
                  className="group relative aspect-[2/3] rounded-xl overflow-hidden bg-zinc-900 border border-zinc-800 hover:border-emerald-500/60 transition-all cursor-pointer shadow-lg"
                >
                  {movie.poster ? (
                    <img
                      src={movie.poster}
                      alt={movie.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center bg-zinc-950">
                      <Film className="w-10 h-10 text-zinc-700 mb-2" />
                      <span className="text-xs text-zinc-400 line-clamp-3">{movie.title}</span>
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent flex flex-col justify-end p-3">
                    <div className="text-sm font-bold text-white line-clamp-2">{movie.title}</div>
                    <div className="flex items-center justify-between text-[11px] text-zinc-400 mt-1">
                      <span>{movie.year || movie.resolution || "HD"}</span>
                      <span className="flex items-center gap-1 text-emerald-400 font-semibold opacity-0 group-hover:opacity-100 transition-opacity">
                        <Play className="w-3 h-3 fill-current" /> Play
                      </span>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </main>

      <MoviePreviewModal
        movie={selectedMovie}
        isOpen={!!selectedMovie}
        onClose={() => setSelectedMovie(null)}
      />
    </>
  );
}

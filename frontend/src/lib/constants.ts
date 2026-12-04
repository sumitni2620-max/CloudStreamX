import uniqueId from "lodash/uniqueId";

export const BASE_URL = import.meta.env.VITE_PUBLIC_API;
export const TMDB_API_KEY =
  import.meta.env.VITE_PUBLIC_TMDB_API_KEY ||
  import.meta.env.VITE_TMDB_API_KEY ||
  "";

export const TMDB_ACCESS_TOKEN =
  import.meta.env.VITE_TMDB_ACCESS_TOKEN ||
  "";

interface INavLinks {
  name: string;
  href?: string;
  type?: "link" | "divider";
  translationKey?: string;
}

export const NAV_LINKS: INavLinks[] = [
  {
    name: "Ana Sayfa",
    href: "/",
    translationKey: "nav.home",
  },
  {
    name: "Cloud Drives",
    href: "/cloud",
    translationKey: "nav.cloud",
  },
  {
    name: "Ayarlar",
    href: "/settings",
    translationKey: "nav.settings",
  },
  {
    name: uniqueId(),
    type: "divider",
  },
];

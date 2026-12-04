import i18n from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import { initReactI18next } from "react-i18next";
import en from "./locales/en.json";
import tr from "./locales/tr.json";

const localeLoaders = import.meta.glob<{ default: Record<string, unknown> }>("./locales/*.json");

export const ensureLanguageLoaded = async (language: string) => {
  if (!language || language === "en" || language === "tr") return;
  if (i18n.hasResourceBundle(language, "translation")) return;
  const loader = localeLoaders[`./locales/${language}.json`];
  if (!loader) return;
  try {
    const mod = await loader();
    if (mod?.default) {
      i18n.addResourceBundle(language, "translation", mod.default, true, true);
    }
  } catch {}
};

const resources = {
  en: {
    translation: en,
  },
  tr: {
    translation: tr,
  },
};

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    fallbackLng: "en",
    debug: false,

    interpolation: {
      escapeValue: false,
    },

    detection: {
      order: ["localStorage", "navigator", "htmlTag"],
      caches: ["localStorage"],
    },
  });

if (typeof window !== "undefined") {
  try {
    const saved = localStorage.getItem("i18nextLng");
    if (saved && saved !== "en" && saved !== "tr") {
      ensureLanguageLoaded(saved).then(() => {
        i18n.changeLanguage(saved);
      });
    }
  } catch {}
}

export default i18n;

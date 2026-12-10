import i18n, { type Resource } from "i18next";
import { initReactI18next } from "react-i18next";

import enApp from "@/i18n/locales/en/app.json";
import { normalizeLanguage, type AppLanguage } from "./languages";

export { APP_LANGUAGES, isAppLanguage, normalizeLanguage } from "./languages";
export type { AppLanguage } from "./languages";

let _initialized = false;

export function initI18n(language?: unknown) {
  if (_initialized) return i18n;

  const resources: Resource = {
    en: { app: enApp },
  };

  i18n.use(initReactI18next).init({
    resources,
    lng: normalizeLanguage(language),
    fallbackLng: "en",
    // 只使用单一默认命名空间以简化查找。
    // 刻意保持 keySeparator 关闭，使 "Generating..." 这类键保持合法。
    // nsSeparator 同理："Query:" 或 "http://localhost:8080" 这样的键否则会被拆成 ns:key。
    defaultNS: "app",
    ns: ["app"],
    keySeparator: false,
    nsSeparator: false,
    interpolation: {
      escapeValue: false,
    },
    returnEmptyString: false,
    returnNull: false,
  });

  _initialized = true;
  return i18n;
}

export async function ensureLanguage(language: AppLanguage) {
  if (i18n.hasResourceBundle(language, "app")) return;

  if (language === "zh") {
    const zhApp = (await import("@/i18n/locales/zh/app.json")).default;
    i18n.addResourceBundle("zh", "app", zhApp, true, true);
  }

  if (language === "zh-tw") {
    const zhTwApp = (await import("@/i18n/locales/zh-tw/app.json")).default;
    i18n.addResourceBundle("zh-tw", "app", zhTwApp, true, true);
  }

  if (language === "fr") {
    const frApp = (await import("@/i18n/locales/fr/app.json")).default;
    i18n.addResourceBundle("fr", "app", frApp, true, true);
  }

  if (language === "de") {
    const deApp = (await import("@/i18n/locales/de/app.json")).default;
    i18n.addResourceBundle("de", "app", deApp, true, true);
  }

  if (language === "uk") {
    const ukApp = (await import("@/i18n/locales/uk/app.json")).default;
    i18n.addResourceBundle("uk", "app", ukApp, true, true);
  }

  if (language === "pl") {
    const plApp = (await import("@/i18n/locales/pl/app.json")).default;
    i18n.addResourceBundle("pl", "app", plApp, true, true);
  }

  if (language === "pt") {
    const ptApp = (await import("@/i18n/locales/pt/app.json")).default;
    i18n.addResourceBundle("pt", "app", ptApp, true, true);
  }

  if (language === "vi") {
    const viApp = (await import("@/i18n/locales/vi/app.json")).default;
    i18n.addResourceBundle("vi", "app", viApp, true, true);
  }

  if (language === "ja") {
    const jaApp = (await import("@/i18n/locales/ja/app.json")).default;
    i18n.addResourceBundle("ja", "app", jaApp, true, true);
  }
  if (language === "tr") {
    const trApp = (await import("@/i18n/locales/tr/app.json")).default;
    i18n.addResourceBundle("tr", "app", trApp, true, true);
  }
  if (language === "ko") {
    const koApp = (await import("@/i18n/locales/ko/app.json")).default;
    i18n.addResourceBundle("ko", "app", koApp, true, true);
  }
  if (language === "it") {
    const itApp = (await import("@/i18n/locales/it/app.json")).default;
    i18n.addResourceBundle("it", "app", itApp, true, true);
  }
  if (language === "hu") {
    const huApp = (await import("@/i18n/locales/hu/app.json")).default;
    i18n.addResourceBundle("hu", "app", huApp, true, true);
  }

}

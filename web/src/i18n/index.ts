/** i18n:zh/en 双语资源与初始化(语言持久化于 localStorage["lore-lang"])。 */
import i18next from "i18next";
import { initReactI18next } from "react-i18next";

import en from "./locales/en";
import zhCN from "./locales/zh-CN";

i18next.use(initReactI18next).init({
  lng: localStorage.getItem("lore-lang") ?? "zh-CN",
  fallbackLng: "zh-CN",
  keySeparator: false, // key 为平铺的 "a.b.c" 字符串
  resources: {
    "zh-CN": { translation: zhCN },
    en: { translation: en },
  },
});

export default i18next;

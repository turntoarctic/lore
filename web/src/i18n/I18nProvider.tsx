import { useEffect, useState } from "react";
import i18n from "i18next";

import {
  ensureLanguage,
  initI18n,
  normalizeLanguage,
  type AppLanguage,
} from "./init";

// 在模块加载时（任何 React 渲染之前）初始化 i18next，使 `init()` 调用——
// 它会触发 `initialized` / `languageChanged` 事件进而对已订阅组件调用
// setState——绝不会发生在另一个组件的渲染阶段中。若在渲染函数体内调用
// `initI18n`，会产生 React 警告：
//   "Cannot update a component (`X`) while rendering a different component
//   (`I18nProvider`)."
initI18n('zh');

export function I18nProvider({
  language,
  enabled = true,
  children,
}: {
  language: AppLanguage | string;
  enabled?: boolean;
  children: React.ReactNode;
}) {
  const nextLang = normalizeLanguage(language);
  const [readyLanguage, setReadyLanguage] = useState<AppLanguage | null>(() =>
    enabled &&
    i18n.language === nextLang &&
    i18n.hasResourceBundle(nextLang, "app")
      ? nextLang
      : null,
  );

  useEffect(() => {
    let cancelled = false;
    if (!enabled) return () => undefined;
    void ensureLanguage(nextLang).then(async () => {
      if (cancelled) return;
      if (i18n.language !== nextLang) {
        await i18n.changeLanguage(nextLang);
      }
      if (cancelled) return;
      // 同步 <html lang="...">，兼顾无障碍与 Intl 默认值。
      document.documentElement.lang = nextLang;
      setReadyLanguage(nextLang);
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, nextLang]);

  if (!enabled || readyLanguage !== nextLang) {
    return (
      <div
        aria-busy="true"
        aria-hidden="true"
        className="min-h-dvh bg-[var(--background)]"
      />
    );
  }
  return children;
}

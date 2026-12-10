import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { apiFetch, apiUrl } from "@/utils/api";
import {
  getStoredTheme,
  getSystemTheme,
  initializeTheme,
  setTheme as applyThemePreference,
  subscribeToThemeChanges,
  type Theme,
} from "@/utils/theme";
import {
  ACTIVE_SESSION_EVENT,
  ACTIVE_SESSION_STORAGE_KEY,
  CODE_BLOCK_SHOW_LINE_NUMBERS_STORAGE_KEY,
  CODE_BLOCK_SETTINGS_EVENT,
  CODE_BLOCK_THEME_STORAGE_KEY,
  CODE_BLOCK_WRAP_LONG_LINES_STORAGE_KEY,
  DEFAULT_CODE_BLOCK_SHOW_LINE_NUMBERS,
  DEFAULT_CODE_BLOCK_THEME,
  DEFAULT_CODE_BLOCK_WRAP_LONG_LINES,
  LANGUAGE_EVENT,
  LANGUAGE_STORAGE_KEY,
  hasStoredLanguage,
  hasStoredResponseLanguage,
  SIDEBAR_COLLAPSED_EVENT,
  SIDEBAR_COLLAPSED_STORAGE_KEY,
  normalizeCodeBlockShowLineNumbers,
  normalizeCodeBlockTheme,
  normalizeCodeBlockWrapLongLines,
  normalizeLanguage,
  resolveResponseLanguage,
  readStoredActiveSessionId,
  readStoredCodeBlockShowLineNumbers,
  readStoredCodeBlockTheme,
  readStoredCodeBlockWrapLongLines,
  readStoredLanguage,
  writeStoredResponseLanguage,
  readStoredSidebarCollapsed,
  writeStoredActiveSessionId,
  writeStoredCodeBlockShowLineNumbers,
  writeStoredCodeBlockTheme,
  writeStoredCodeBlockWrapLongLines,
  writeStoredLanguage,
  writeStoredSidebarCollapsed,
  type AppLanguage,
} from "@/providers/app-shell-storage";
import { fetchAuthStatus } from "@/utils/auth";
import {
  recoveryPrincipal,
  RECOVERY_PRINCIPAL_CHANGED,
} from "@/utils/recovery-principal";
import {
  DEFAULT_LEARNING_DISPLAY,
  CONTENT_LINE_SPACING,
  LEARNING_DISPLAY_APPLIED,
  normalizeLearningDisplay,
  type LearningDisplay,
} from "@/utils/learning-display";
import { isAppLanguage } from "@/i18n/languages";

interface AppShellContextValue {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  language: AppLanguage;
  languageReady: boolean;
  setLanguage: (language: AppLanguage) => void;
  activeSessionId: string | null;
  setActiveSessionId: (sessionId: string | null) => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  codeBlockTheme: string;
  setCodeBlockTheme: (theme: string) => void;
  codeBlockShowLineNumbers: boolean;
  setCodeBlockShowLineNumbers: (show: boolean) => void;
  codeBlockWrapLongLines: boolean;
  setCodeBlockWrapLongLines: (wrap: boolean) => void;
}

const AppShellContext = createContext<AppShellContextValue | null>(null);

export function AppShellProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(() => {
    return getStoredTheme() ?? getSystemTheme();
  });
  // 始终以 "en" 起始以匹配 SSR；挂载后再从 localStorage 恢复
  const [language, setLanguageState] = useState<AppLanguage>("en");
  const [languageReady, setLanguageReady] = useState(false);
  const [activeSessionId, setActiveSessionIdState] = useState<string | null>(
    () => readStoredActiveSessionId(),
  );
  // 始终以展开状态起始以匹配 SSR；挂载后再从 localStorage 恢复
  const [sidebarCollapsed, setSidebarCollapsedState] = useState<boolean>(false);
  // 代码块设置——以默认值起始，挂载后再从 localStorage 恢复
  const [codeBlockTheme, setCodeBlockThemeState] = useState<string>(
    DEFAULT_CODE_BLOCK_THEME,
  );
  const [codeBlockShowLineNumbers, setCodeBlockShowLineNumbersState] =
    useState<boolean>(DEFAULT_CODE_BLOCK_SHOW_LINE_NUMBERS);
  const [codeBlockWrapLongLines, setCodeBlockWrapLongLinesState] =
    useState<boolean>(DEFAULT_CODE_BLOCK_WRAP_LONG_LINES);

  const [learningDisplay, setLearningDisplay] = useState(
    DEFAULT_LEARNING_DISPLAY,
  );

  useEffect(() => {
    let generation = 0;
    let alive = true;
    const reload = async () => {
      const request = ++generation;
      setLearningDisplay(DEFAULT_LEARNING_DISPLAY);
      // 现有的鉴权边界是权威数据源，包括跨标签页登出的情形。
      const owner = recoveryPrincipal();
      if (!owner) return;
      try {
        const response = await apiFetch(apiUrl("/api/settings/display"), {
          skipAuthRedirect: true,
        });
        if (!response.ok) return;
        const payload = await response.json();
        if (alive && request === generation && recoveryPrincipal() === owner) {
          setLearningDisplay(normalizeLearningDisplay(payload));
        }
      } catch {
        /* 离线时保留默认值，绝不使用其他账号的偏好。 */
      }
    };
    const onBoundary = () => {
      void reload();
    };
    const onApplied = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          preferences: LearningDisplay;
          principal: string | null;
        }>
      ).detail;
      if (!recoveryPrincipal() || detail?.principal !== recoveryPrincipal())
        return;
      // 一次成功的 Apply 会取代任何仍在途的引导响应。
      generation += 1;
      setLearningDisplay(normalizeLearningDisplay(detail.preferences));
    };
    window.addEventListener(RECOVERY_PRINCIPAL_CHANGED, onBoundary);
    window.addEventListener(LEARNING_DISPLAY_APPLIED, onApplied);
    if (recoveryPrincipal()) void reload();
    else void fetchAuthStatus();
    return () => {
      alive = false;
      generation += 1;
      window.removeEventListener(RECOVERY_PRINCIPAL_CHANGED, onBoundary);
      window.removeEventListener(LEARNING_DISPLAY_APPLIED, onApplied);
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty(
      "--learning-font-scale",
      String(learningDisplay.content_font_scale / 100),
    );
    root.style.setProperty(
      "--learning-line-height",
      String(CONTENT_LINE_SPACING[learningDisplay.content_line_spacing]),
    );
    return () => {
      root.style.removeProperty("--learning-font-scale");
      root.style.removeProperty("--learning-line-height");
    };
  }, [learningDisplay]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.codeBlockTheme = codeBlockTheme;
    return () => {
      delete root.dataset.codeBlockTheme;
    };
  }, [codeBlockTheme]);

  useEffect(() => {
    // 在 SSR 安全的首帧渲染之后，恢复仅客户端的偏好设置。
    setSidebarCollapsedState(readStoredSidebarCollapsed());
    setCodeBlockThemeState(readStoredCodeBlockTheme());
    setCodeBlockShowLineNumbersState(readStoredCodeBlockShowLineNumbers());
    setCodeBlockWrapLongLinesState(readStoredCodeBlockWrapLongLines());
  }, []);

  useEffect(() => {
    // 已保存的语言存放在后端的 ui settings 中，但此前只有设置路由读取过它们，
    // 导致其他所有页面在用户再次于本浏览器修改前都以英文启动。这里采用一次，
    // 且仅当本浏览器从未自行选择过语言时才生效——本地选择是更具体的信号，
    // 必须优先。
    //
    // 一次 fetch 同时携带两个字段：界面语言与面向读者的输出语言存储在一起，
    // 并由同一个"该浏览器是否已做出选择？"的问题把关，因此拆成两次引导只会
    // 让它们有机会出现不一致。
    const controller = new AbortController();
    let cancelled = false;
    let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
    void (async () => {
      // 两个键都会检查，而不只是界面语言键。它们是在界面语言上线之后才拆分
      // 的，因此拆分前的浏览器只有 `lore-language` 而没有
      // `lore-response-language`——若只凭前一个键就返回，会让它永远无法
      // 采用账号的模型输出语言。
      const hadLanguageAtStart = hasStoredLanguage();
      if (hadLanguageAtStart && !cancelled) {
        setLanguageState(readStoredLanguage());
      }
      if (hadLanguageAtStart && hasStoredResponseLanguage()) {
        if (!cancelled) {
          setLanguageReady(true);
        }
        return;
      }
      fallbackTimer = setTimeout(() => {
        controller.abort();
        if (!cancelled) setLanguageReady(true);
      }, 1_500);
      try {
        const response = await apiFetch(apiUrl("/api/settings/ui"), {
          signal: controller.signal,
          skipAuthRedirect: true,
        });
        if (!response.ok) return;
        const payload = (await response.json()) as {
          language?: unknown;
          response_language?: unknown;
        };
        if (!isAppLanguage(payload.language)) return;
        // 只补本浏览器实际缺失的项：已存储的界面语言是用户自己的选择，
        // 服务器不得仅因 response 键缺失就覆盖它。
        const hadLanguage = hasStoredLanguage();
        if (!hadLanguage) writeStoredLanguage(payload.language);
        if (!hasStoredResponseLanguage()) {
          // 拆分之前的旧后端不会发送 response_language；
          // resolveResponseLanguage 会继承界面语言，与服务器对旧版
          // interface.json 的处理一致。
          writeStoredResponseLanguage(
            resolveResponseLanguage(
              typeof payload.response_language === "string"
                ? payload.response_language
                : null,
              payload.language,
            ),
          );
        }
        if (!cancelled && !hadLanguage) setLanguageState(payload.language);
      } catch {
        // 离线或未登录：保留本地默认值。
      } finally {
        if (fallbackTimer) clearTimeout(fallbackTimer);
        if (!cancelled) setLanguageReady(true);
      }
    })();
    return () => {
      cancelled = true;
      if (fallbackTimer) clearTimeout(fallbackTimer);
      controller.abort();
    };
  }, []);

  useEffect(() => {
    // ThemeScript 在水合前完成绘制。当选择为 system 或未设置时，
    // 这里启动实时的 prefers-color-scheme 监听。
    setThemeState(initializeTheme());
  }, []);

  useEffect(() => {
    return subscribeToThemeChanges((nextTheme) => {
      setThemeState(nextTheme);
    });
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const onStorage = (event: StorageEvent) => {
      if (event.key === LANGUAGE_STORAGE_KEY) {
        setLanguageState(normalizeLanguage(event.newValue));
      }
      if (event.key === ACTIVE_SESSION_STORAGE_KEY) {
        setActiveSessionIdState(event.newValue);
      }
      if (event.key === SIDEBAR_COLLAPSED_STORAGE_KEY) {
        setSidebarCollapsedState(event.newValue === "1");
      }
      if (event.key === CODE_BLOCK_THEME_STORAGE_KEY) {
        setCodeBlockThemeState(normalizeCodeBlockTheme(event.newValue));
      }
      if (event.key === CODE_BLOCK_SHOW_LINE_NUMBERS_STORAGE_KEY) {
        setCodeBlockShowLineNumbersState(
          normalizeCodeBlockShowLineNumbers(event.newValue),
        );
      }
      if (event.key === CODE_BLOCK_WRAP_LONG_LINES_STORAGE_KEY) {
        setCodeBlockWrapLongLinesState(
          normalizeCodeBlockWrapLongLines(event.newValue),
        );
      }
    };

    const onLanguage = (event: Event) => {
      const detail = (event as CustomEvent<{ language?: AppLanguage }>).detail;
      setLanguageState(normalizeLanguage(detail?.language));
    };

    const onActiveSession = (event: Event) => {
      const detail = (event as CustomEvent<{ sessionId?: string | null }>)
        .detail;
      setActiveSessionIdState(detail?.sessionId ?? null);
    };

    const onSidebarCollapsed = (event: Event) => {
      const detail = (event as CustomEvent<{ collapsed?: boolean }>).detail;
      setSidebarCollapsedState(Boolean(detail?.collapsed));
    };

    const onCodeBlockSettings = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          codeBlockTheme?: string;
          codeBlockShowLineNumbers?: boolean;
          codeBlockWrapLongLines?: boolean;
        }>
      ).detail;

      if (detail?.codeBlockTheme !== undefined) {
        setCodeBlockThemeState(normalizeCodeBlockTheme(detail.codeBlockTheme));
      }
      if (detail?.codeBlockShowLineNumbers !== undefined) {
        setCodeBlockShowLineNumbersState(
          Boolean(detail.codeBlockShowLineNumbers),
        );
      }
      if (detail?.codeBlockWrapLongLines !== undefined) {
        setCodeBlockWrapLongLinesState(Boolean(detail.codeBlockWrapLongLines));
      }
    };

    window.addEventListener("storage", onStorage);
    window.addEventListener(LANGUAGE_EVENT, onLanguage);
    window.addEventListener(ACTIVE_SESSION_EVENT, onActiveSession);
    window.addEventListener(SIDEBAR_COLLAPSED_EVENT, onSidebarCollapsed);
    window.addEventListener(CODE_BLOCK_SETTINGS_EVENT, onCodeBlockSettings);

    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(LANGUAGE_EVENT, onLanguage);
      window.removeEventListener(ACTIVE_SESSION_EVENT, onActiveSession);
      window.removeEventListener(SIDEBAR_COLLAPSED_EVENT, onSidebarCollapsed);
      window.removeEventListener(
        CODE_BLOCK_SETTINGS_EVENT,
        onCodeBlockSettings,
      );
    };
  }, []);

  const setTheme = useCallback((nextTheme: Theme) => {
    applyThemePreference(nextTheme);
    setThemeState(nextTheme);
  }, []);

  const setLanguage = useCallback((nextLanguage: AppLanguage) => {
    writeStoredLanguage(nextLanguage);
    setLanguageState(nextLanguage);
    setLanguageReady(true);
  }, []);

  const setActiveSessionId = useCallback((sessionId: string | null) => {
    writeStoredActiveSessionId(sessionId);
    setActiveSessionIdState(sessionId);
  }, []);

  const setSidebarCollapsed = useCallback((collapsed: boolean) => {
    writeStoredSidebarCollapsed(collapsed);
    setSidebarCollapsedState(collapsed);
  }, []);

  const setCodeBlockTheme = useCallback((nextTheme: string) => {
    const normalizedTheme = normalizeCodeBlockTheme(nextTheme);
    writeStoredCodeBlockTheme(normalizedTheme);
    setCodeBlockThemeState(normalizedTheme);
  }, []);

  const setCodeBlockShowLineNumbers = useCallback((show: boolean) => {
    writeStoredCodeBlockShowLineNumbers(show);
    setCodeBlockShowLineNumbersState(show);
  }, []);

  const setCodeBlockWrapLongLines = useCallback((wrap: boolean) => {
    writeStoredCodeBlockWrapLongLines(wrap);
    setCodeBlockWrapLongLinesState(wrap);
  }, []);

  const value = useMemo<AppShellContextValue>(
    () => ({
      theme,
      setTheme,
      language,
      languageReady,
      setLanguage,
      activeSessionId,
      setActiveSessionId,
      sidebarCollapsed,
      setSidebarCollapsed,
      codeBlockTheme,
      setCodeBlockTheme,
      codeBlockShowLineNumbers,
      setCodeBlockShowLineNumbers,
      codeBlockWrapLongLines,
      setCodeBlockWrapLongLines,
    }),
    [
      activeSessionId,
      codeBlockShowLineNumbers,
      codeBlockTheme,
      codeBlockWrapLongLines,
      language,
      languageReady,
      setActiveSessionId,
      setCodeBlockShowLineNumbers,
      setCodeBlockTheme,
      setCodeBlockWrapLongLines,
      setLanguage,
      setSidebarCollapsed,
      setTheme,
      sidebarCollapsed,
      theme,
    ],
  );

  return (
    <AppShellContext.Provider value={value}>
      {children}
    </AppShellContext.Provider>
  );
}

export function useAppShell() {
  const context = useContext(AppShellContext);
  if (!context) {
    throw new Error("useAppShell must be used inside AppShellProvider");
  }
  return context;
}

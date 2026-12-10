import { useEffect, useRef } from "react";

import { apiFetch, apiUrl } from "@/utils/api";
import { isAppLanguage } from "@/i18n/languages";
import {
  resolveResponseLanguage,
  writeStoredLanguage,
  writeStoredResponseLanguage,
  type AppLanguage,
} from "@/providers/app-shell-storage";
import { setTheme, type ThemePreference } from "@/utils/theme";
import { collectAppliedSettingIds } from "@/utils/setup-signals";
import type { StreamEvent } from "@/modules/chat/model/protocol";

const THEMES: readonly ThemePreference[] = [
  "system",
  "light",
  "dark",
  "glass",
  "snow",
];

function asTheme(value: unknown): ThemePreference | null {
  return typeof value === "string" &&
    (THEMES as readonly string[]).includes(value)
    ? (value as ThemePreference)
    : null;
}

/**
 * 当助手从聊天内部修改 UI 偏好后重新读取它们。
 *
 * 浏览器是语言与主题的事实来源：应用外壳从 localStorage 读取它们，
 * 只在 localStorage 完全为空时才咨询服务端（见 `AppShellContext`）。
 * 这对在单个标签页中切换语言的人是正确的，但意味着助手在服务端所做的修改
 * 在这里不可见——用户被告知"完成"，而界面却保持原样，这读起来像是一个
 * 被打破的承诺。
 *
 * 因此后端的 `apply_setting` 会用 `setup_applied` 标记其结果，
 * 本 hook 把该标记视为"你的缓存副本已过期"：它重新读取一次服务端的 UI
 * 设置，并通过与手动修改相同的存储辅助函数写入。这些辅助函数会发出
 * 应用外壳已在监听的 storage 事件，因此整个 UI 无需重新加载即可切换。
 *
 * 每次工具调用只生效一次——重放的历史和重新渲染不得持续覆盖
 * 用户此后手动修改过的偏好。
 */
export function useSetupSync(
  messages: ReadonlyArray<{ events?: StreamEvent[] }> | undefined,
): void {
  const handledRef = useRef<Set<string>>(new Set());
  const requestRevisionRef = useRef(0);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const fresh = collectAppliedSettingIds(messages).filter(
      (id) => !handledRef.current.has(id),
    );
    if (fresh.length === 0) return;
    for (const id of fresh) handledRef.current.add(id);

    // 消息增量不得取消已挂在该工具调用上的刷新。
    // 只有更新的设置写入或卸载才会使其过期。
    const requestRevision = ++requestRevisionRef.current;
    void (async () => {
      try {
        const res = await apiFetch(apiUrl("/api/settings/ui"));
        if (!res.ok || !mountedRef.current || requestRevision !== requestRevisionRef.current) return;
        const payload = (await res.json()) as {
          language?: unknown;
          response_language?: unknown;
          theme?: unknown;
        };
        if (!mountedRef.current || requestRevision !== requestRevisionRef.current) return;
        if (isAppLanguage(payload.language)) {
          writeStoredLanguage(payload.language);
          writeStoredResponseLanguage(
            resolveResponseLanguage(
              typeof payload.response_language === "string"
                ? payload.response_language
                : null,
              payload.language,
            ),
          );
        }
        const theme = asTheme(payload.theme);
        if (theme) setTheme(theme);
      } catch {
        // 刷新失败的偏好只是外观上的遗漏：该值已存储在服务端，
        // 下次加载时会生效。
      }
    })();
  }, [messages]);
}

export type { AppLanguage };

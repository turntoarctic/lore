import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { SettingRow, SettingSection, inputClass } from "./shared";
import { useSettings } from "@/modules/settings/store/SettingsStore";
import { apiFetch, apiUrl } from "@/utils/api";
import {
  DEFAULT_CHAT_RESPONSE_TIMEOUT_SECONDS,
  MAX_CHAT_RESPONSE_TIMEOUT_SECONDS,
  MIN_CHAT_RESPONSE_TIMEOUT_SECONDS,
  clampChatResponseTimeout,
  writeStoredChatResponseTimeout,
} from "@/providers/app-shell-storage";

/**
 * 面向单个用户的聊天空闲超时设置。自包含（通过专用的
 * ``/settings/chat-response-timeout`` 端点自行获取并保存），独立于下方的
 * 管理员网络设置渲染，因此任何用户都可以调整。
 * 该值会镜像写入 localStorage，使聊天 watchdog 立即生效。
 */
export default function ChatResponseTimeoutSection() {
  const { t } = useTranslation();
  const { registerExtension, pendingExtensionPayload, draftRevision } =
    useSettings();
  const [seconds, setSeconds] = useState<number>(
    DEFAULT_CHAT_RESPONSE_TIMEOUT_SECONDS,
  );
  const [initial, setInitial] = useState<number>(
    DEFAULT_CHAT_RESPONSE_TIMEOUT_SECONDS,
  );
  const [message, setMessage] = useState("");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await apiFetch(apiUrl("/api/settings"));
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = (await response.json().catch(() => ({}))) as {
          ui?: { chat_response_timeout?: number };
        };
        const value = clampChatResponseTimeout(
          Number(data?.ui?.chat_response_timeout) ||
            DEFAULT_CHAT_RESPONSE_TIMEOUT_SECONDS,
        );
        if (cancelled) return;
        const pending = pendingExtensionPayload("chat-timeout") as
          { chat_response_timeout?: number } | undefined;
        setSeconds(pending?.chat_response_timeout ?? value);
        setInitial(value);
        setLoaded(true);
        writeStoredChatResponseTimeout(value);
      } catch (err) {
        if (!cancelled)
          setMessage(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [draftRevision, pendingExtensionPayload]);

  const dirty = loaded && seconds !== initial;

  // 通过全局"应用"按钮（顶部工具栏）提交，而不是本地按钮。
  const secondsRef = useRef(seconds);
  secondsRef.current = seconds;
  const save = useCallback(async () => {
    setMessage("");
    try {
      const value = clampChatResponseTimeout(secondsRef.current);
      const response = await apiFetch(
        apiUrl("/api/settings/chat-response-timeout"),
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_response_timeout: value }),
        },
      );
      if (!response.ok) throw new Error(t("Failed to save."));
      setSeconds(value);
      setInitial(value);
      writeStoredChatResponseTimeout(value);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
      throw err;
    }
  }, [t]);

  useEffect(() => {
    registerExtension("chat-timeout", {
      dirty,
      save,
      payload: loaded ? { chat_response_timeout: seconds } : null,
    });
    return () => registerExtension("chat-timeout", null);
  }, [dirty, loaded, save, seconds, registerExtension]);

  return (
    <SettingSection
      title={t("Chat response timeout")}
      description={t(
        "How long chat waits for a reply before showing a timeout error. Increase it for slow tools like image or video generation.",
      )}
    >
      <SettingRow
        title={t("Timeout (seconds)")}
        description={t(
          "Between {{min}} and {{max}} seconds. Takes effect immediately — no restart.",
          {
            min: MIN_CHAT_RESPONSE_TIMEOUT_SECONDS,
            max: MAX_CHAT_RESPONSE_TIMEOUT_SECONDS,
          },
        )}
        control={
          <input
            className={`${inputClass} w-28`}
            disabled={!loaded}
            aria-label={t("Timeout (seconds)")}
            type="number"
            min={MIN_CHAT_RESPONSE_TIMEOUT_SECONDS}
            max={MAX_CHAT_RESPONSE_TIMEOUT_SECONDS}
            value={seconds}
            onChange={(event) => setSeconds(Number(event.target.value))}
          />
        }
      />
      {message && (
        <p className="px-1 pb-3 text-[11.5px] text-[var(--muted-foreground)]">
          {message}
        </p>
      )}
    </SettingSection>
  );
}

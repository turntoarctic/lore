import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { consumePendingPrompt, setPendingPrompt } from "@/utils/pending-prompt";
import {
  masteryOpeningScope,
  masteryOpeningMessage,
  type MasteryMode,
} from "@/utils/mastery-mode";

/** 保持开场提示词挂起，直到路由的会话可以接受一轮对话。 */
export function useMasteryOpening({
  pathId,
  topicReady,
  hasMessages,
  sessionLoading,
  sessionError,
  sessionMode,
  isStreaming,
  submit,
}: {
  pathId: string;
  topicReady: boolean;
  hasMessages: boolean;
  sessionLoading: boolean;
  sessionError: string | null;
  sessionMode: MasteryMode;
  isStreaming: boolean;
  submit: (content: string) => boolean;
}) {
  const { t } = useTranslation();
  const openingSentRef = useRef("");
  useEffect(() => {
    if (!topicReady || hasMessages || sessionLoading || sessionError)
      return;
    const scope = masteryOpeningScope(pathId, sessionMode);
    if (isStreaming || openingSentRef.current === scope) return;
    const pending = consumePendingPrompt(scope);
    const opening =
      pending.trim() ||
      masteryOpeningMessage(sessionMode, t);
    // 学习模式没有自动开场。只有在提交后才锁定。
    if (opening && submit(opening)) {
      openingSentRef.current = scope;
    } else if (pending) {
      setPendingPrompt(pending, scope);
    }
  }, [
    hasMessages,
    pathId,
    sessionError,
    sessionLoading,
    sessionMode,
    isStreaming,
    submit,
    t,
    topicReady,
  ]);
}

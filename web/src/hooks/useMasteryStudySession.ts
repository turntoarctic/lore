import { masterySessionRoute as existingMasterySessionRoute } from "@/utils/learning-routes";

import { useRouter } from "@/router/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  useChatStateAdapter,
  type SessionConfiguration,
} from "@/modules/chat/ChatStateAdapter";
import { MASTERY_CAPABILITY_VALUE } from "@/modules/capabilities/presentation";
import { useMasteryPathActivity } from "@/hooks/useMasteryPathActivity";
import {
  fetchMasteryTopic,
  fetchMasteryTopicSessions,
  type MasteryTopic,
} from "@/utils/learning-api";
import {
  isMasteryDraftSessionReady,
  isMasteryDraftSendReady,
  type MasteryDraftRouteGuard,
} from "@/utils/mastery-study-route";
import type { MasteryMode } from "@/utils/mastery-mode";
import { consumePendingLLMSelection } from "@/utils/pending-llm-selection";
import { MASTERY_WORKSPACE_MODE } from "@/utils/workspace-mode";

/**
 * 解析学习路由当前展示的是哪个主题、哪个聊天会话。
 *
 * 路由 → 会话是一个小型状态机：不带会话标识的 `/sessions` 路由会打开草稿，
 * 并在会话创建后重写 URL；而指名会话的路由必须先证明该会话属于本主题。
 * 两条路径的簿记都以路由为键，因此快速切换主题时绝不会把过期的结果
 * 应用到错误的界面。
 */
export function useMasteryStudySession(
  pathId: string,
  routeSessionId?: string,
  /**
   * 在此路由上打开的会话的用途。仅对新建会话有意义：已有会话的 kind
   * 在其创建时即已确定，并从服务端读回，因为允许 URL 重新声明它，
   * 就等于允许一个链接给会话提供其 kind 本应扣留的工具。
   */
  requestedMode: MasteryMode = "study",
) {
  const router = useRouter();
  const { t } = useTranslation();
  const {
    state,
    newSession,
    configureSession,
    loadSession,
    showCachedSession,
  } = useChatStateAdapter();

  const [topic, setTopic] = useState<MasteryTopic | null>(null);
  const [topicError, setTopicError] = useState<string | null>(null);
  const currentRouteKey = `${pathId}:${routeSessionId || "new"}`;
  const [sessionResolution, setSessionResolution] = useState<{
    routeKey: string;
    error: string | null;
  } | null>(null);
  const [draftBinding, setDraftBinding] = useState<{
    routeKey: string;
    draftKey: string;
    previousSessionId: string | null;
  } | null>(null);
  const initializedRouteRef = useRef("");
  // 在 StrictMode 的 setup 重放中保留该一次性交接，但路由变化时不保留。
  const openingSelectionRef = useRef<{
    routeKey: string;
    selection: ReturnType<typeof consumePendingLLMSelection>;
  } | null>(null);
  useEffect(() => {
    if (
      openingSelectionRef.current !== null &&
      openingSelectionRef.current.routeKey !== currentRouteKey
    ) {
      openingSelectionRef.current = null;
    }
  }, [currentRouteKey]);
  const sessionLoadRef = useRef<AbortController | null>(null);
  const draftRouteGuardRef = useRef<MasteryDraftRouteGuard | null>(null);
  const activity = useMasteryPathActivity(pathId || null);

  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the route-owned request state before fetching.
    setTopicError(null);
    void fetchMasteryTopic(pathId, { cache: "no-store" })
      .then((result) => {
        if (active) setTopic(result);
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setTopicError(
          reason instanceof Error
            ? reason.message
            : t("The learning map could not be loaded"),
        );
      });
    return () => {
      active = false;
    };
  }, [activity.revision, pathId, t]);

  // 一轮刚结束的时刻正是学习地图最可能发生变化的时候：
  // 评分答案和记录评估都发生在一轮之内。socket 通常会最先报告——
  // 但也只有它会报告，而它恰恰是最容易缺失的部分，因为不支持 WebSocket
  // 升级的反向代理会静默失败。没有这个刷新，侧栏就会一直冻结，直到学习者
  // 恰好切换窗口再回来——而这正是正在答题的人绝不会做的事。
  const wasStreamingRef = useRef(false);
  const refreshActivity = activity.refresh;
  useEffect(() => {
    const streaming = state.isStreaming;
    if (wasStreamingRef.current && !streaming) refreshActivity();
    wasStreamingRef.current = streaming;
  }, [refreshActivity, state.isStreaming]);

  const knowledgeBases = useMemo(
    () =>
      topic?.sources
        .filter(
          (source) =>
            source.kind === "knowledge_base" &&
            source.available &&
            source.source_id,
        )
        .map((source) => source.source_id) ?? [],
    [topic],
  );
  const sessionConfiguration = useMemo<SessionConfiguration>(
    () => ({
      workspaceMode: MASTERY_WORKSPACE_MODE,
      // 仅在打开新会话时发送；指名已有会话的路由不改动已存储的 kind
      // （见该参数的说明）。
      ...(routeSessionId ? {} : { masterySessionMode: requestedMode }),
      // 学习界面只运行一个动作：导师循环。在会话的事实来源处声明它，
      // 而不是只由输入框断言——否则每次配置传递都会把它重置为 chat，
      // 输入框再改回来，每次渲染各一次。
      capability: MASTERY_CAPABILITY_VALUE,
      masteryPathId: pathId,
      knowledgeBases,
    }),
    [knowledgeBases, pathId, requestedMode, routeSessionId],
  );

  // 只有离开路由才取消其加载。学习地图刷新时，不得在轮次流式输出期间
  // 重新加载会话（#1392）。
  useEffect(
    () => () => {
      sessionLoadRef.current?.abort();
      initializedRouteRef.current = "";
    },
    [currentRouteKey],
  );

  useEffect(() => {
    if (topic?.path_id !== pathId) return;
    const routeKey = currentRouteKey;
    if (initializedRouteRef.current === routeKey) return;
    initializedRouteRef.current = routeKey;

    if (!routeSessionId) {
      draftRouteGuardRef.current = {
        routeKey,
        previousSessionId: state.sessionId,
      };
      let configuration = sessionConfiguration;
      if (requestedMode === "outline") {
        if (
          openingSelectionRef.current === null ||
          openingSelectionRef.current.routeKey !== routeKey
        ) {
          openingSelectionRef.current = {
            routeKey,
            selection: consumePendingLLMSelection(`mastery.outline.${pathId}`),
          };
        }
        configuration = {
          ...sessionConfiguration,
          llmSelection: openingSelectionRef.current.selection,
        };
      }
      const draftKey = newSession(configuration);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- record the draft created for this route.
      setDraftBinding({
        routeKey,
        draftKey,
        previousSessionId: state.sessionId,
      });
      return;
    }

    draftRouteGuardRef.current = null;
    const controller = new AbortController();
    sessionLoadRef.current = controller;

    void fetchMasteryTopicSessions(pathId, { cache: "no-store" })
      .then((topicSessions) => {
        if (controller.signal.aborted) return;
        if (
          !topicSessions.some(
            (candidate) => candidate.session_id === routeSessionId,
          )
        ) {
          throw new Error(
            t(
              "This session belongs to a different topic. Open a session from this topic instead.",
            ),
          );
        }
        const cached = showCachedSession(routeSessionId);
        if (cached) {
          configureSession(
            sessionConfiguration,
            routeSessionId,
          );
        }
        return loadSession(routeSessionId, {
          signal: controller.signal,
          revalidate: Boolean(cached),
        });
      })
      .then(() => {
        if (controller.signal.aborted) return;
        configureSession(
          sessionConfiguration,
          routeSessionId,
        );
        setSessionResolution({ routeKey, error: null });
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        setSessionResolution({
          routeKey,
          error:
            reason instanceof Error
              ? reason.message
              : t("This learning session could not be opened"),
        });
      });
  }, [
    configureSession,
    currentRouteKey,
    loadSession,
    newSession,
    pathId,
    requestedMode,
    routeSessionId,
    sessionConfiguration,
    showCachedSession,
    state.sessionId,
    t,
    topic,
  ]);

  useEffect(() => {
    const newSessionId = state.sessionId;
    if (
      routeSessionId ||
      !newSessionId ||
      !isMasteryDraftSessionReady({
        guard: draftRouteGuardRef.current,
        routeKey: currentRouteKey,
        sessionId: newSessionId,
        masteryPathId: state.masteryPathId,
        pathId,
      })
    )
      return;
    const destination = new URL(existingMasterySessionRoute(pathId, newSessionId), window.location.origin);
    router.replace(
      `${destination.pathname}${destination.search}`,
      { scroll: false },
    );
  }, [
    currentRouteKey,
    pathId,
    routeSessionId,
    router,
    state.masteryPathId,
    state.sessionId,
  ]);

  const sessionError =
    sessionResolution?.routeKey === currentRouteKey
      ? sessionResolution.error
      : null;
  const bindingMatches =
    topic?.path_id === pathId &&
    state.workspaceMode === MASTERY_WORKSPACE_MODE &&
    state.masteryPathId === pathId;
  const sessionLoading = routeSessionId
    ? sessionResolution?.routeKey !== currentRouteKey ||
      (!sessionError && (!bindingMatches || state.sessionId !== routeSessionId))
    : !bindingMatches ||
      !(
        isMasteryDraftSendReady({
          binding: draftBinding,
          routeKey: currentRouteKey,
          sessionKey: state.sessionKey,
          workspaceMode: state.workspaceMode,
          masteryPathId: state.masteryPathId,
          pathId,
          masterySessionMode: state.masterySessionMode,
          requestedMode,
        }) ||
        isMasteryDraftSessionReady({
          guard: draftBinding,
          routeKey: currentRouteKey,
          sessionId: state.sessionId,
          masteryPathId: state.masteryPathId,
          pathId,
        })
      );

  // 实际生效的 kind：对已有会话取服务端记住的值，
  // 新会话仍在创建期间则取本路由请求的值。
  const sessionMode: MasteryMode =
    (state.masterySessionMode as MasteryMode | null) || requestedMode;

  return {
    topic,
    topicError,
    knowledgeBases,
    sessionError,
    sessionLoading,
    sessionMode,
  };
}

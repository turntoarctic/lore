/**
 * QuizFollowupContext — 持有每道题的追问聊天状态（消息、sessionId、流式
 * 标志）以及驱动它的 WS runner。
 *
 * 从 QuizViewer 中抽出，使同一线程可以由两处读取：
 *   • 测验卡片本身（用于"追问有 N 条消息"徽标），以及
 *   • SessionViewerPanel 的 quiz-followup 标签页主体——现在实际的聊天
 *     就发生在这里。
 *
 * Provider 还暴露 ``openFollowupTab``，转发给通过 ``setOpenTabHandler``
 * 注册自己的那个 SessionViewerPanel——即聊天页面把查看器面板的命令式
 * ``openQuizFollowupTab`` 方法经此上下文接通，使 QuizViewer
 * （ChatMessages 的后代）无需把 ref 一层层往下钻传。
 */

import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { updateNotebookEntry } from "@/utils/notebook-api";
import { notifySessionsChanged } from "@/utils/session-events";
import { shouldAppendEventContent } from "@/utils/stream";
import { hasPendingAskUser } from "@/utils/ask-user-state";
import {
  SUBMIT_CONNECT_RETRY_INTERVAL_MS,
  SUBMIT_CONNECT_RETRY_LIMIT,
} from "@/utils/send-retry";
import {
  type ChatMessage,
  type LLMSelection,
  type StreamEvent,
} from "@/modules/chat/model/protocol";
import { UnifiedTurnClient } from "@/modules/chat/transport/UnifiedTurnClient";
import type { QuizQuestion } from "@/utils/quiz-types";
import { isQuoteAttachment, quoteText } from "@/utils/quote-attachments";
import type { SideChatContext } from "@/utils/side-chat";

export interface FollowupMessage {
  role: "user" | "assistant" | "system";
  content: string;
  /**
   * 生成此消息的流式事件（仅 assistant 轮次）。把完整事件日志保留在
   * assistant 消息上，使追问标签页能渲染与主聊天一致的行内追踪行
   * （``TraceFlow``）——推理块、工具调用、阶段切换等。
   */
  events?: StreamEvent[];
  /** 学习者随此消息引用的段落（仅 user 轮次）。 */
  quotes?: string[];
}

export interface FollowupThreadState {
  isOpen: boolean;
  input: string;
  isStreaming: boolean;
  currentStage: string;
  sessionId: string | null;
  activeTurnId: string | null;
  messages: FollowupMessage[];
  error: string | null;
  /** 此线程收窄使用的技能与连接器。 */
  resourceSelection: { skills: string[]; mcp: string[] };
}

export function createEmptyThreadState(): FollowupThreadState {
  return {
    isOpen: false,
    input: "",
    isStreaming: false,
    currentStage: "",
    sessionId: null,
    activeTurnId: null,
    messages: [],
    error: null,
    resourceSelection: { skills: [], mcp: [] },
  };
}

/** 追问标签页固定的"题目 + 回答 + 判定"快照。 */
export interface QuizFollowupTabContext {
  /** 题目的稳定键——与 ``threads`` 使用相同的键。 */
  questionKey: string;
  question: QuizQuestion;
  /** 学习者提交的纯文本回答。 */
  userAnswer: string;
  /** 对 / 错 / null（开放题）。 */
  isCorrect: boolean | null;
  /** 与该回答关联的图片附件（支持多图）。 */
  answerImages: Array<{
    id: string;
    base64: string | null;
    url: string | null;
    filename: string;
    mime: string;
    previewUrl?: string | null;
  }>;
  /** 最新的 AI 判定文本（从未运行时为空）。 */
  aiJudgment: string;
  /** 父测验会话 id——原样传入 followup_question_context。 */
  parentQuizSessionId: string | null;
  /** 用于 ``followup_session_id`` 持久化的笔记本条目 id。 */
  notebookEntryId: number | null;
  /**
   * 笔记本条目中已持久化的追问会话 id（如有）。非空时，标签页主体在
   * 挂载时会从后端恢复先前的聊天历史，而不是开启全新线程。
   */
  followupSessionId: string | null;
  /** 对话使用的 UI 语言（"zh" / "en"）。 */
  language: string;
  /** 标签条上的短标签，例如 "Q1 follow-up"。 */
  tabLabel: string;
  /** 当此线程是关于一段对话（而非测验）的旁聊时存在。 */
  sideChat?: SideChatContext;
  /** 一段要放进输入框的内容，每个 ``id`` 一次——选区上的"就此提问"
   *  会以引用附件的形式落到这里，绝不自动发送。 */
  seedQuote?: { id: number; text: string };
}

export interface SendMessageInput {
  questionKey: string;
  content: string;
  /** 用户本轮附加的文件 / 图片 / 文档。 */
  attachments: Array<{
    type: string;
    base64?: string;
    url?: string;
    filename?: string;
    mime_type?: string;
  }>;
  config?: Record<string, unknown>;
  language?: string;
  /** 本轮选定的知识库（名称）。 */
  knowledgeBases?: string[];
  /** 笔记本 / 书籍 / 历史 / 题目引用——与主 ChatPage 为 ``sendMessage``
   *  构建的形状相同。 */
  notebookReferences?: { notebook_id: string; record_ids: string[] }[];
  historyReferences?: string[];
  bookReferences?: { book_id: string; page_ids: string[] }[];
  questionNotebookReferences?: number[];
  /** 本轮应用的行为人设名称（单个，可选）。 */
  persona?: string;
  /** 固定的 LLM 选择——为 null/undefined 时使用服务器默认值。 */
  llmSelection?: LLMSelection | null;
  /** 本轮可用的技能与 MCP 连接器；为空表示不收窄。 */
  skills?: string[];
  mcp?: string[];
}

export interface HydratedFollowupMessage {
  role: "user" | "assistant" | "system";
  content: string;
  events?: StreamEvent[];
  quotes?: string[];
}

export interface QuizFollowupController {
  /** 返回某道题当前的线程快照（不存在时返回空线程）。 */
  getThread(questionKey: string): FollowupThreadState;
  /** 修补线程状态；合并进现有条目。 */
  updateThread(
    questionKey: string,
    updater: (prev: FollowupThreadState) => FollowupThreadState,
  ): void;
  /**
   * 从先前持久化的消息（如 ``getSession()``）恢复线程。线程已有消息时
   * 无操作——我们绝不会用过期快照覆盖实时状态。
   */
  hydrateThread(
    questionKey: string,
    sessionId: string,
    messages: HydratedFollowupMessage[],
  ): void;
  /** 经该题的聊天能力发送一个用户轮次。 */
  sendMessage(input: SendMessageInput): void;
  /**
   * 为暂停在 ``ask_user`` 上的轮次交付回答。与主聊天的
   * ``submitUserReply`` 一致——经现有 runner 发送同轮的
   * ``submit_user_reply``，使智能体循环恢复而不会产生新的用户气泡。
   * 既接受扁平的 ``text`` 字符串（旧版单题），也接受结构化的
   * ``{text?, answers[]}``（v2 路径）。
   */
  submitAskUserReply(
    questionKey: string,
    reply:
      | string
      | {
          text?: string;
          answers?: Array<{ questionId: string; text: string }>;
        },
  ): Promise<boolean>;
  /** 停止线程正在运行的轮次——输入框上的 Stop 按钮。与主聊天相同的
   *  流程：先请求服务器取消，再断开 socket，避免再有内容流入线程。 */
  cancelTurn(questionKey: string): void;
  /** 标签页打开辅助——转发给注册了打开处理器的一方。 */
  openFollowupTab(context: QuizFollowupTabContext): void;
  /**
   * 接通 SessionViewerPanel 的命令式 ``openQuizFollowupTab``。由聊天页面
   * 在取得查看器面板 ref 后调用一次。返回注销函数，供聊天页面在卸载
   * 时清理。
   */
  setOpenTabHandler(
    handler: ((ctx: QuizFollowupTabContext) => void) | null,
  ): void;
  /**
   * 订阅追问状态变化——供不属于本 Provider 包裹的 React 子树的
   * 后代使用（即经 portal 渲染进 SessionViewerPanel 的组件仍会通过
   * 普通 React 树重渲染，但订阅 API 还允许非 React 的消费者观察状态）。
   */
  /* getSnapshot 返回完整的 threads 记录。组件更倾向通过
   * ``useFollowupThread`` 选择，而不是直接读取它。 */
  getAllThreads(): Record<string, FollowupThreadState>;
}

const QuizFollowupCtx = createContext<QuizFollowupController | null>(null);
// 供想要响应线程更新而不自存快照的组件公开访问线程状态。更新内部
// 状态会经 React 的常规机制触发订阅者重渲染。
const QuizFollowupStateCtx = createContext<Record<string, FollowupThreadState>>(
  {},
);

interface ProviderProps {
  children: ReactNode;
}

export function QuizFollowupProvider({ children }: ProviderProps) {
  const { t } = useTranslation();
  const [threads, setThreads] = useState<Record<string, FollowupThreadState>>(
    {},
  );
  const threadsRef = useRef<Record<string, FollowupThreadState>>({});
  const runnersRef = useRef<
    Map<string, { questionKey: string; client: UnifiedTurnClient }>
  >(new Map());
  // 每道题的笔记本条目 id——在 sendMessage 时记录，以便后端分配
  // ``session`` 事件后，其处理函数能把 ``followup_session_id`` 持久化
  // 到对应条目上。
  const entryIdsRef = useRef<Map<string, number | null>>(new Map());
  // 以旁聊形式提出的题目。只有这些会话会以 Little Tutor 线程出现，
  // 因此只有它们需要在轮次发生时唤醒会话列表。
  const sideChatKeysRef = useRef<Set<string>>(new Set());
  const openTabHandlerRef = useRef<
    ((ctx: QuizFollowupTabContext) => void) | null
  >(null);

  useEffect(() => {
    threadsRef.current = threads;
  }, [threads]);

  useEffect(
    () => () => {
      runnersRef.current.forEach(({ client }) => client.disconnect());
      runnersRef.current.clear();
    },
    [],
  );

  const updateThread = useCallback(
    (
      key: string,
      updater: (prev: FollowupThreadState) => FollowupThreadState,
    ) => {
      setThreads((prev) => ({
        ...prev,
        [key]: updater(prev[key] ?? createEmptyThreadState()),
      }));
    },
    [],
  );

  const persistFollowupSessionId = useCallback(
    (key: string, entryId: number, sessionId: string) => {
      const write = () =>
        updateNotebookEntry(entryId, { followup_session_id: sessionId });
      void (async () => {
        try {
          await write();
        } catch {
          try {
            await write();
          } catch {
            updateThread(key, (prev) => ({
              ...prev,
              error:
                prev.error ||
                t("Failed to link this follow-up chat to its notebook entry."),
            }));
          }
        }
      })();
    },
    [t, updateThread],
  );

  const handleThreadEvent = useCallback(
    (key: string, event: StreamEvent) => {
      if (event.type === "session") {
        const metadata = (event.metadata ?? {}) as {
          session_id?: string;
          turn_id?: string;
        };
        const nextSessionId = metadata.session_id || event.session_id || "";
        const nextTurnId = metadata.turn_id || event.turn_id || null;
        if (!nextSessionId) return;
        updateThread(key, (prev) => ({
          ...prev,
          sessionId: nextSessionId,
          activeTurnId: nextTurnId,
        }));
        const runner = runnersRef.current.get(key);
        if (runner) runner.questionKey = nextSessionId;
        const entryId = entryIdsRef.current.get(key);
        if (entryId) {
          persistFollowupSessionId(key, entryId, nextSessionId);
        }
        // 旁聊是独立会话；对话的消息级 Little Tutor 条目与侧栏都会列出
        // 会话，因此它们必须现在（而不是等重载后）得知新线程。
        if (sideChatKeysRef.current.has(key)) notifySessionsChanged();
        return;
      }

      if (event.type === "done") {
        updateThread(key, (prev) => ({
          ...prev,
          isStreaming: false,
          currentStage: "",
          activeTurnId: null,
        }));
        // 首个轮次通常为线程命名；刷新列表使标记的气泡弹窗显示题目
        // 而不是 "Side chat"。
        if (sideChatKeysRef.current.has(key)) notifySessionsChanged();
        const runner = runnersRef.current.get(key);
        runner?.client.disconnect();
        runnersRef.current.delete(key);
        return;
      }

      updateThread(key, (prev) => {
        const next = {
          ...prev,
          activeTurnId: event.turn_id || prev.activeTurnId,
        };
        if (event.type === "stage_start") {
          next.currentStage = event.stage;
        } else if (event.type === "stage_end") {
          next.currentStage = "";
        } else if (event.type === "error") {
          next.error = event.content || prev.error;
          const terminal = Boolean(
            ((event.metadata ?? {}) as { turn_terminal?: boolean })
              .turn_terminal,
          );
          if (terminal) {
            next.isStreaming = false;
            next.currentStage = "";
            next.activeTurnId = null;
          }
        }
        // 把流式事件追加到最新 assistant 消息的事件日志中，使追踪面板
        // 能渲染完整的推理 / 工具调用过程——与主聊天的行为一致。
        const messages = [...prev.messages];
        let last = messages[messages.length - 1];
        if (!last || last.role !== "assistant") {
          messages.push({ role: "assistant", content: "", events: [event] });
        } else {
          messages[messages.length - 1] = {
            ...last,
            events: [...(last.events ?? []), event],
          };
        }
        last = messages[messages.length - 1];
        if (
          last &&
          last.role === "assistant" &&
          shouldAppendEventContent(event)
        ) {
          messages[messages.length - 1] = {
            ...last,
            content: `${last.content}${event.content}`,
          };
        }
        next.messages = messages;
        return next;
      });
    },
    [persistFollowupSessionId, updateThread],
  );

  const ensureRunner = useCallback(
    (key: string) => {
      const existing = runnersRef.current.get(key);
      if (existing) {
        if (!existing.client.connected) existing.client.connect();
        return existing;
      }
      const record = {
        questionKey: key,
        client: new UnifiedTurnClient(
          (event) => handleThreadEvent(key, event),
          () => {
            const current = threadsRef.current[key];
            if (current?.isStreaming) {
              updateThread(key, (prev) => ({
                ...prev,
                isStreaming: false,
                currentStage: "",
                activeTurnId: null,
                error:
                  prev.error ||
                  "Follow-up chat failed because the connection closed.",
              }));
            }
          },
        ),
      };
      runnersRef.current.set(key, record);
      record.client.connect();
      return record;
    },
    [handleThreadEvent, updateThread],
  );

  const sendThroughRunner = useCallback(
    function send(
      key: string,
      message: ChatMessage,
      options: { awaitAck?: boolean; attempt?: number } = {},
    ): Promise<boolean> {
      const attempt = options.attempt ?? 0;
      const runner = ensureRunner(key);
      if (!runner.client.connected) {
        if (attempt >= SUBMIT_CONNECT_RETRY_LIMIT) {
          updateThread(key, (prev) => ({
            ...prev,
            isStreaming: false,
            currentStage: "",
            error: "Follow-up chat failed to connect.",
          }));
          return Promise.resolve(false);
        }
        return new Promise<boolean>((resolve) => {
          window.setTimeout(
            () => resolve(send(key, message, { ...options, attempt: attempt + 1 })),
            SUBMIT_CONNECT_RETRY_INTERVAL_MS,
          );
        });
      }
      if (options.awaitAck) {
        return runner.client.sendAwaitingAck(message);
      }
      runner.client.send(message);
      return Promise.resolve(true);
    },
    [ensureRunner, updateThread],
  );

  const sendMessage = useCallback(
    (input: SendMessageInput) => {
      const current =
        threadsRef.current[input.questionKey] ?? createEmptyThreadState();
      const content = input.content.trim();
      if (!content && input.attachments.length === 0) return;
      if (current.isStreaming) return;

      updateThread(input.questionKey, (prev) => ({
        ...prev,
        isOpen: true,
        input: "",
        isStreaming: true,
        error: null,
        messages: [
          ...prev.messages,
          {
            role: "user",
            content,
            quotes: input.attachments.filter(isQuoteAttachment).map(quoteText),
          },
        ],
      }));

      const {
        followup_question_context: followupQuestionContext,
        selection_tutor_context: selectionTutorContext,
        subagent_consult_budget: subagentConsultBudget,
        consult_partner_id: consultPartnerId,
        partner_discussion_group_id: partnerDiscussionGroupId,
        answer_by: answerBy,
        auto_route: autoRoute,
        ...capabilityConfig
      } = input.config ?? {};
      // 旁聊是唯一会升级为消息级 Little Tutor 线程的追问类型；在服务器
      // 为其会话命名前先记住它。
      if (selectionTutorContext) sideChatKeysRef.current.add(input.questionKey);
      sendThroughRunner(input.questionKey, {
        type: "start_turn",
        content,
        tools: [],
        capability: "chat",
        knowledge_bases: input.knowledgeBases ?? [],
        skills: input.skills ?? [],
        mcp: input.mcp ?? [],
        session_id: current.sessionId,
        attachments: input.attachments,
        language: input.language,
        ...(Object.keys(capabilityConfig).length
          ? { config: capabilityConfig }
          : {}),
        ...(followupQuestionContext &&
        typeof followupQuestionContext === "object"
          ? {
              followup_question_context: followupQuestionContext as Record<
                string,
                unknown
              >,
            }
          : {}),
        ...(selectionTutorContext && typeof selectionTutorContext === "object"
          ? {
              selection_tutor_context: selectionTutorContext as Record<
                string,
                unknown
              >,
            }
          : {}),
        ...(typeof consultPartnerId === "string" && consultPartnerId ? { consult_partner_id: consultPartnerId } : {}),
        ...(typeof partnerDiscussionGroupId === "string" && partnerDiscussionGroupId ? { partner_discussion_group_id: partnerDiscussionGroupId } : {}),
        // 与主聊天一样总是重申："" 把线程交还给 Dito。
        ...(typeof answerBy === "string" ? { answer_by: answerBy } : {}),
        ...(typeof subagentConsultBudget === "number"
          ? { subagent_consult_budget: subagentConsultBudget }
          : {}),
        ...(typeof autoRoute === "boolean" ? { auto_route: autoRoute } : {}),
        notebook_references: input.notebookReferences,
        history_references: input.historyReferences,
        book_references: input.bookReferences,
        question_notebook_references: input.questionNotebookReferences,
        // 总是发送该键（可能是 ""）：缺键会让后端回退到会话存储的人设
        // 偏好，把该界面刻意做到的每轮人设变成粘性的。显式 "" 保证每个
        // 追问轮次默认无人设，除非该轮明确选择。
        persona: input.persona ?? "",
        llm_selection: input.llmSelection ?? null,
      });
    },
    [sendThroughRunner, updateThread],
  );

  const submitAskUserReply = useCallback(
    async (
      key: string,
      reply:
        | string
        | {
            text?: string;
            answers?: Array<{ questionId: string; text: string }>;
          },
    ): Promise<boolean> => {
      const current = threadsRef.current[key];
      const turnId = current?.activeTurnId;
      if (!current || !turnId) return false;
      // 允许在轮次仍在流式时提交，或在轮次暂停于未回答的 ask_user
      // 卡片时提交（与主聊天的 ``submitUserReply`` 守卫一致）。
      const pendingAskUser = current.messages.some((m) =>
        hasPendingAskUser(m.events, turnId),
      );
      if (!current.isStreaming && !pendingAskUser) return false;

      const message: import("@/modules/chat/model/protocol").SubmitUserReplyMessage =
        {
          type: "submit_user_reply",
          turn_id: turnId,
        };
      if (typeof reply === "string") {
        message.text = reply;
      } else {
        if (typeof reply.text === "string") message.text = reply.text;
        if (Array.isArray(reply.answers)) message.answers = reply.answers;
      }
      // 把线程翻回流式状态，使追踪面板在恢复的迭代运行时显示加载动画。
      // runner 本就存活（ask_user 暂停不会断开连接），因此只需把回复
      // 经它转发。
      updateThread(key, (prev) => ({
        ...prev,
        isStreaming: true,
        error: null,
      }));
      const accepted = await sendThroughRunner(key, message, {
        awaitAck: true,
      });
      if (!accepted) {
        // 轮次已不存在；不要为没人做的工作继续显示加载动画。
        updateThread(key, (prev) => ({ ...prev, isStreaming: false }));
      }
      return accepted;
    },
    [sendThroughRunner, updateThread],
  );

  const cancelTurn = useCallback(
    (key: string) => {
      const current = threadsRef.current[key];
      const turnId = current?.activeTurnId;
      const runner = runnersRef.current.get(key);
      if (runner) {
        if (runner.client.connected && turnId) {
          runner.client.send({ type: "cancel_turn", turn_id: turnId });
        }
        runner.client.disconnect();
        runnersRef.current.delete(key);
      }
      if (!current?.isStreaming) return;
      updateThread(key, (prev) => ({
        ...prev,
        isStreaming: false,
        currentStage: "",
        activeTurnId: null,
      }));
    },
    [updateThread],
  );

  const openFollowupTab = useCallback((context: QuizFollowupTabContext) => {
    entryIdsRef.current.set(context.questionKey, context.notebookEntryId);
    const handler = openTabHandlerRef.current;
    if (handler) handler(context);
  }, []);

  const hydrateThread = useCallback(
    (key: string, sessionId: string, messages: HydratedFollowupMessage[]) => {
      // 线程已持有本地状态时跳过——我们绝不会用过期快照覆盖进行中的
      // 对话。``sessionId`` 检查覆盖了内存线程为空但先前调用已经接好
      // 会话 id 的情况。
      const current = threadsRef.current[key];
      if (current && (current.messages.length > 0 || current.isStreaming)) {
        return;
      }
      updateThread(key, (prev) => ({
        ...prev,
        sessionId,
        messages: messages.map((m) => ({
          role: m.role,
          content: m.content,
          events: m.events ?? [],
          ...(m.quotes?.length ? { quotes: m.quotes } : {}),
        })),
      }));
    },
    [updateThread],
  );

  const setOpenTabHandler = useCallback(
    (handler: ((ctx: QuizFollowupTabContext) => void) | null) => {
      openTabHandlerRef.current = handler;
    },
    [],
  );

  const getThread = useCallback((key: string): FollowupThreadState => {
    return threadsRef.current[key] ?? createEmptyThreadState();
  }, []);

  const getAllThreads = useCallback(() => threadsRef.current, []);

  const controller = useMemo<QuizFollowupController>(
    () => ({
      getThread,
      updateThread,
      hydrateThread,
      sendMessage,
      submitAskUserReply,
      cancelTurn,
      openFollowupTab,
      setOpenTabHandler,
      getAllThreads,
    }),
    [
      getThread,
      updateThread,
      hydrateThread,
      sendMessage,
      submitAskUserReply,
      cancelTurn,
      openFollowupTab,
      setOpenTabHandler,
      getAllThreads,
    ],
  );

  return (
    <QuizFollowupCtx.Provider value={controller}>
      <QuizFollowupStateCtx.Provider value={threads}>
        {children}
      </QuizFollowupStateCtx.Provider>
    </QuizFollowupCtx.Provider>
  );
}

export function useQuizFollowupController(): QuizFollowupController {
  const ctx = useContext(QuizFollowupCtx);
  if (!ctx) {
    throw new Error(
      "useQuizFollowupController must be used inside a QuizFollowupProvider",
    );
  }
  return ctx;
}

/** 存在 Provider 时返回该控制器——查看器面板也会在没有追问线程的
 *  场景（测试、阅读页）渲染。 */
export function useOptionalQuizFollowupController(): QuizFollowupController | null {
  return useContext(QuizFollowupCtx);
}

/** 返回某道题的实时线程快照，每次更新都重渲染。尚无条目时返回空线程。 */
export function useFollowupThread(questionKey: string): FollowupThreadState {
  const threads = useContext(QuizFollowupStateCtx);
  return threads[questionKey] ?? createEmptyThreadState();
}

/** 返回完整的 threads 记录——QuizViewer 用它跨一次测验内的所有题目
 *  查询"是否有线程带消息"。 */
export function useAllFollowupThreads(): Record<string, FollowupThreadState> {
  return useContext(QuizFollowupStateCtx);
}

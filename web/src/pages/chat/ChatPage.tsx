/** Chat workspace, laid out after DeepTutor's ChatWorkspace:
 *  ly-chat-head (title w/ inline rename + actions menu) over a masked
 *  960px scroll column (activity header w/ live timer + collapsible
 *  process rows) and a pinned 26px-radius composer with a single
 *  send/stop button. Enter sends, Shift+Enter breaks, IME-guarded.
 *  DT parity: markdown bodies (no raw HTML), per-message ops (edit &
 *  re-answer / regenerate / delete-tail / save-to-notebook), turn
 *  navigator (‹ › by user+assistant pair) and starter suggestions. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileDown,
  Loader2,
  MessageSquareQuote,
  MoreHorizontal,
  NotebookPen,
  Pencil,
  PenLine,
  RefreshCw,
  RotateCcw,
  Square,
  Trash2,
  X,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  chatStream,
  deleteConversation,
  deleteMessage,
  editMessage,
  getChatMeta,
  getConversationMessages,
  getSuggestions,
  renameConversation,
} from "./api";
import MessageMarkdown from "./MessageMarkdown";
import SaveToNotebookModal from "./SaveToNotebookModal";
import ComposerTray, { type AgentKind } from "./ComposerTray";
import { useChatRuntime } from "@/context/chat-runtime";
import type { ChatMeta, ChatRequest, Citation } from "../../contracts";

interface ToolStep {
  name: string;
  args?: Record<string, unknown>;
  result?: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  tools: ToolStep[];
  citations: Citation[];
  /** 数据库消息 id(恢复或对账后才有;编辑/重生成等操作靠它) */
  dbId?: string;
}

let nextId = 0;
const newId = () => `msg-${++nextId}`;

const COMPOSER_MAX = 200;
/** 消息操作钮(复制/菜单):hover 消息即显,键盘可达 */
const msgActionBtn =
  "flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-all hover:bg-muted/55 hover:text-foreground focus-visible:opacity-100 group-hover/msg:opacity-100 [div:hover>&]:opacity-100";
/** 轮锚点的「当前行」:锚点顶沿越过滚动口顶部该线即视为当前轮 */
const TURN_ACTIVE_LINE_PX = 140;

/* ---- 助手活动头:orb + 状态标签 + 秒计时 + 过程折叠 ---- */
function ActivityHeader({
  tools,
  streaming,
  startedAt,
}: {
  tools: ToolStep[];
  streaming: boolean;
  startedAt: number;
}) {
  const { t } = useTranslation();
  const [, setTick] = useState(0);
  const [userPinned, setUserPinned] = useState<boolean | null>(null); // null = 跟随自动逻辑
  const elapsed = streaming ? Math.max(0, Math.round((Date.now() - startedAt) / 1000)) : 0;

  useEffect(() => {
    if (!streaming) return;
    const timer = setInterval(() => setTick((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, [streaming]);

  const hasProcess = tools.length > 0;
  const autoOpen = streaming && hasProcess;
  const open = userPinned === null ? autoOpen : userPinned;

  return (
    <div className="mb-3">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        {streaming ? (
          <Loader2 size={14} className="shrink-0 animate-spin" />
        ) : (
          <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-primary/50" />
        )}
        <span
          role="status"
          aria-live="polite"
          className={streaming ? "animate-pulse" : "opacity-70"}
        >
          {streaming ? t("chat.thinking") : t("chat.responded")}
        </span>
        {streaming && elapsed > 0 && (
          <span className="text-xs tabular-nums opacity-70">· {elapsed}s</span>
        )}
        {hasProcess && (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setUserPinned(!open)}
            className="ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/55 hover:text-foreground"
          >
            {tools.length} {t("chat.tool_calls")}
            <ChevronRight
              size={13}
              className={"transition-transform duration-200 " + (open ? "rotate-90" : "-rotate-90")}
            />
          </button>
        )}
      </div>
      {hasProcess && open && (
        <div className="mt-2 flex flex-col gap-2 pl-[27px]">
          {tools.map((step, index) => (
            <ToolRow key={index} step={step} />
          ))}
        </div>
      )}
    </div>
  );
}

/* ---- 工具行:一行一步,点开看二级详情(左缩进+细线) ---- */
function ToolRow({ step }: { step: ToolStep }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const argsText = step.args?.query ? String(step.args.query) : JSON.stringify(step.args ?? {});
  return (
    <div className="group/row">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-start gap-2.5 rounded-md py-1 text-left text-[14px] transition-colors hover:bg-muted/40"
      >
        <span aria-hidden className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground/60" />
        <span className="min-w-0 flex-1 truncate">
          <span className="font-medium">{t("chat.tool_call", { name: step.name })}</span>
          <span className="ml-2 truncate opacity-50">{argsText}</span>
        </span>
        <ChevronRight
          size={14}
          className={
            "mt-1 shrink-0 opacity-0 transition-all group-hover/row:opacity-100 " +
            (open ? "rotate-90" : "-rotate-90")
          }
        />
      </button>
      {open && step.result !== undefined && (
        <div className="ml-[7px] max-h-[320px] overflow-y-auto border-l py-1 pl-[17px] pr-2 text-[13px] text-muted-foreground">
          <div className="whitespace-pre-wrap break-words">{step.result}</div>
        </div>
      )}
    </div>
  );
}

export default function ChatPage({ workspaceId }: { workspaceId: string }) {
  const { t } = useTranslation();
  const runtime = useChatRuntime();
  const activeId = runtime.activeId;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [useRag, setUseRag] = useState(false);
  const [agentMode, setAgentMode] = useState<AgentKind>("chat");
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [chatMeta, setChatMeta] = useState<ChatMeta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [streamStartedAt, setStreamStartedAt] = useState(() => Date.now());
  const [editing, setEditing] = useState<{ dbId: string; draft: string } | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [suggestionsStale, setSuggestionsStale] = useState(false);
  const [savingMessage, setSavingMessage] = useState<ChatMessage | null>(null);
  const [queued, setQueued] = useState<string[]>([]); // 流式期间排队的待发消息
  const [stopped, setStopped] = useState(false); // 本轮被人为停止(可继续生成)
  const [turn, setTurn] = useState(0); // 当前轮索引(按滚动口位置推算)
  const [selectionBar, setSelectionBar] = useState<{
    x: number;
    y: number;
    text: string;
  } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const activeIdRef = useRef<string | null>(activeId);
  const queuedRef = useRef<string[]>([]);
  const useRagRef = useRef(useRag);
  const agentModeRef = useRef<AgentKind>(agentMode);
  const scrollRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const followRef = useRef(true); // 自动跟随钉底;滚轮向上等行为解除
  // 打字机:流式期间 delta 进缓冲,每帧只向消息追加一小段
  const pendingRef = useRef("");
  const drainRef = useRef<number | null>(null);
  const turnRefs = useRef(new Map<string, HTMLDivElement>());

  const conversation = runtime.conversations?.find((row) => row.id === activeId) ?? null;
  const streaming = runtime.streaming;
  const setStreaming = runtime.setStreaming;
  useRagRef.current = useRag;
  agentModeRef.current = agentMode;

  const stopDrain = useCallback(() => {
    if (drainRef.current !== null) {
      cancelAnimationFrame(drainRef.current);
      drainRef.current = null;
    }
  }, []);

  // 卸载(切页/切区)时中止进行中的流并复位 runtime 状态,避免悬挂的 streaming 标记
  useEffect(
    () => () => {
      abortRef.current?.abort();
      stopDrain();
      pendingRef.current = "";
      runtime.setStreaming(false);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // 活跃会话切换:加载消息;null = 新对话草稿(清空视图)
  useEffect(() => {
    activeIdRef.current = activeId;
    let cancelled = false;
    setError(null);
    setEditing(null);
    setTurn(0);
    setStopped(false);
    queuedRef.current = [];
    setQueued([]);
    setSelectionBar(null);
    turnRefs.current.clear();
    followRef.current = true;
    if (!activeId) {
      setMessages([]);
      return;
    }
    getConversationMessages(workspaceId, activeId)
      .then((items) => {
        if (cancelled) return;
        setMessages(
          items.map((m) => ({
            id: m.id,
            dbId: m.id,
            role: m.role === "assistant" ? "assistant" : "user",
            content: m.content,
            tools: [],
            citations: [],
          })),
        );
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [activeId, workspaceId]);

  // 开局建议词(chat_starters 未配置为空 → 不渲染建议行)
  useEffect(() => {
    let cancelled = false;
    getSuggestions(workspaceId)
      .then((items) => {
        if (!cancelled) {
          setSuggestions(items);
          setSuggestionsStale(false);
        }
      })
      .catch(() => {
        if (!cancelled) setSuggestions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  const refreshSuggestions = () => {
    setSuggestionsStale(true);
    getSuggestions(workspaceId)
      .then((items) => {
        setSuggestions(items);
        setSuggestionsStale(false);
      })
      .catch(() => setSuggestionsStale(false));
  };

  // Composer 工具菜单数据源(当前模型 + 可用模式)
  useEffect(() => {
    let alive = true;
    getChatMeta(workspaceId)
      .then((meta) => {
        if (alive) setChatMeta(meta);
      })
      .catch(() => {
        if (alive) setChatMeta(null);
      });
    return () => {
      alive = false;
    };
  }, [workspaceId]);

  // 选中资源时自动开启知识检索(资源选择器限定范围)
  const pickDocIds = (ids: string[]) => {
    setSelectedDocIds(ids);
    if (ids.length > 0) setUseRag(true);
  };

  // 自动跟随:钉底时内容变化(流式 delta/图片沉降/composer 增高)贴底;
  // 滚回距底 <80px 恢复跟随
  useEffect(() => {
    if (!followRef.current) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, streaming]);

  const releaseFollow = useCallback(() => {
    const el = scrollRef.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 80) {
      followRef.current = true; // 手动滚回底部 → 恢复跟随
    }
  }, []);

  // 轮锚点 = 每条 user 消息(轮 = 成对 user+assistant)
  const turnAnchors = useMemo(() => messages.filter((m) => m.role === "user"), [messages]);

  // 当前轮:滚动口顶部下方 140px 线以上最近的锚点(参照 DT TurnNavigator)
  const updateTurn = useCallback(() => {
    const c = scrollRef.current;
    if (!c || turnAnchors.length === 0) return;
    const top = c.getBoundingClientRect().top;
    let current = 0;
    for (let i = 0; i < turnAnchors.length; i++) {
      const el = turnRefs.current.get(turnAnchors[i].id);
      if (!el) continue;
      if (el.getBoundingClientRect().top - top <= TURN_ACTIVE_LINE_PX) current = i;
      else break;
    }
    setTurn((prev) => (prev === current ? prev : current));
  }, [turnAnchors]);

  // 轮导航键盘:Alt+←/→ 上一轮/下一轮(DT TurnNavigator 同款)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || turnAnchors.length === 0) return;
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT")) return;
      e.preventDefault();
      const delta = e.key === "ArrowLeft" ? -1 : 1;
      jumpToTurn(Math.min(Math.max(turn + delta, 0), turnAnchors.length - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [turn, turnAnchors]);

  // 选中文本浮动条:在助手消息正文内选中文字 → 引用/复制(DT SelectionActions 简版)
  useEffect(() => {
    const onSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !scrollRef.current) {
        return;
      }
      const anchor = sel.anchorNode;
      if (!anchor || !scrollRef.current.contains(anchor)) {
        setSelectionBar(null);
        return;
      }
      const host = (anchor instanceof Element ? anchor : anchor.parentElement)?.closest("[data-md-body]");
      if (!host) {
        setSelectionBar(null);
        return;
      }
      const text = sel.toString().trim();
      if (!text) return;
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      setSelectionBar({ x: rect.left + rect.width / 2, y: rect.top - 8, text: text.slice(0, 2000) });
    };
    document.addEventListener("selectionchange", onSelectionChange);
    return () => document.removeEventListener("selectionchange", onSelectionChange);
  }, []);

  const quoteSelection = () => {
    if (!selectionBar) return;
    const quoted = selectionBar.text
      .split("\n")
      .map((line) => `> ${line}`)
      .join("\n");
    setInput((prev) => (prev ? `${prev}\n\n${quoted}\n\n` : `${quoted}\n\n`));
    setSelectionBar(null);
    window.getSelection()?.removeAllRanges();
    requestAnimationFrame(() => {
      autoGrow();
      textareaRef.current?.focus();
    });
  };

  /** 会话导出 Markdown:全部消息按角色拼为 Markdown 并下载(DT exportMarkdown 同款,仅前端) */
  function exportConversation() {
    const lines: string[] = [`# ${conversation?.title ?? t("chat.new_conversation")}`, ""];
    for (const m of messages) {
      lines.push(m.role === "user" ? `## 🧑 ${t("chat.role_user")}` : `## 🤖 ${t("chat.role_assistant")}`, "", m.content, "");
    }
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(conversation?.title || "chat").replace(/[\\/:*?"<>|]/g, "_").slice(0, 60)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const jumpToTurn = (index: number) => {
    const anchor = turnAnchors[index];
    const el = anchor && turnRefs.current.get(anchor.id);
    const c = scrollRef.current;
    if (!el || !c) return;
    c.scrollTo({
      top: c.scrollTop + el.getBoundingClientRect().top - c.getBoundingClientRect().top - 8,
      behavior: "smooth",
    });
  };

  const updateLast = (fn: (m: ChatMessage) => ChatMessage) =>
    setMessages((prev) => {
      if (prev.length === 0) return prev;
      const next = [...prev];
      next[next.length - 1] = fn(next[next.length - 1]);
      return next;
    });

  // 打字机:每帧从缓冲取一小段追加到最后一条消息;缓冲为空即停
  const drainFrame = useCallback(() => {
    drainRef.current = null;
    const buffer = pendingRef.current;
    if (!buffer) return;
    const step = Math.max(4, Math.ceil(buffer.length / 8));
    pendingRef.current = buffer.slice(step);
    updateLast((m) => ({ ...m, content: m.content + buffer.slice(0, step) }));
    if (pendingRef.current) drainRef.current = requestAnimationFrame(drainFrame);
  }, []);

  const queueDrain = useCallback(() => {
    if (drainRef.current === null) drainRef.current = requestAnimationFrame(drainFrame);
  }, [drainFrame]);

  // 上轮缓冲若未排空,先同步落到旧消息,避免串进新消息
  const flushPending = useCallback(() => {
    if (!pendingRef.current) return;
    const rest = pendingRef.current;
    pendingRef.current = "";
    stopDrain();
    updateLast((m) => ({ ...m, content: m.content + rest }));
  }, [stopDrain]);

  // textarea 自增高:min 28px(会话中)/64px(空屏),上限 200px,超出内部滚动
  const autoGrow = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const min = messages.length === 0 ? 64 : 28;
    el.style.height = Math.min(Math.max(el.scrollHeight, min), COMPOSER_MAX) + "px";
  };

  /* ---- 共用:追加空助手消息并跑一条流(普通发送与 regenerate 共用) ---- */
  async function runAssistantStream(body: ChatRequest) {
    flushPending();
    setError(null);
    setMessages((prev) => [
      ...prev,
      { id: newId(), role: "assistant", content: "", tools: [], citations: [] },
    ]);
    setStreamStartedAt(Date.now());
    setStreaming(true);
    followRef.current = true;
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await chatStream(
        workspaceId,
        body,
        {
          onToken: (content) => {
            pendingRef.current += content;
            queueDrain();
          },
          onToolCall: (name, args) =>
            updateLast((m) => ({ ...m, tools: [...m.tools, { name, args }] })),
          onToolResult: (name, content) =>
            updateLast((m) => ({
              ...m,
              tools: m.tools.map((tool) =>
                tool.name === name && tool.result === undefined ? { ...tool, result: content } : tool,
              ),
            })),
          onCitations: (sources) => updateLast((m) => ({ ...m, citations: sources })),
          onDone: (cid) => {
            if (cid) {
              runtime.setActiveId(cid);
              reconcileIds(cid);
            }
            runtime.bumpRefresh();
          },
          onError: (detail) => setError(detail),
        },
        controller.signal,
      );
      setStopped(false);
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") {
        // 人为停止:标记本轮,可一键继续生成
        setStopped(true);
      } else {
        setError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
      runtime.bumpRefresh();
      // 流式期间排队的消息按顺序补发(参照 DT queueWhileStreaming)
      if (queuedRef.current.length > 0) {
        const [next, ...rest] = queuedRef.current;
        queuedRef.current = rest;
        setQueued(rest);
        const cid = activeIdRef.current;
        setMessages((prev) => [
          ...prev,
          { id: newId(), role: "user", content: next, tools: [], citations: [] },
        ]);
        void runAssistantStream({
          message: next,
          conversation_id: cid,
          use_rag: useRagRef.current,
          regenerate: false,
          agent: agentModeRef.current,
        });
      }
    }
  }

  // 流结束后按服务器对账出真实消息 id(编辑/重生成等操作靠它);
  // 长度对不上(不可能的对不上轮次)就放弃,不影响正文展示
  function reconcileIds(cid: string) {
    getConversationMessages(workspaceId, cid)
      .then((items) => {
        setMessages((prev) =>
          prev.length === items.length
            ? prev.map((m, i) => (m.dbId ? m : { ...m, dbId: items[i].id }))
            : prev,
        );
      })
      .catch(() => {});
  }

  async function send() {
    const text = input.trim();
    if (!text) return;
    // 流式期间发送 = 排队,流结束自动补发(DT queueWhileStreaming 同款)
    if (streaming) {
      queuedRef.current = [...queuedRef.current, text];
      setQueued(queuedRef.current);
      setInput("");
      if (textareaRef.current) textareaRef.current.style.height = "auto";
      return;
    }
    setStopped(false);
    flushPending(); // 上轮打字缓冲先落回旧助手消息,再追加新 user 消息
    setInput("");
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    setMessages((prev) => [
      ...prev,
      { id: newId(), role: "user", content: text, tools: [], citations: [] },
    ]);
    // regenerate=true:服务端忽略 message、不落新 user 消息,但 HTTP 层仍要求带
    void runAssistantStream({
      message: text,
      conversation_id: activeId,
      use_rag: useRag,
      regenerate: false,
      doc_ids: selectedDocIds.length > 0 ? selectedDocIds : null,
      agent: agentMode,
    });
  }

  // regenerate 流:服务端跳过 RAG 且忽略 message,故 RAG/资源/模式仅传模式本身
  async function regenerateTail() {
    if (!activeId || streaming) return;
    await runAssistantStream({
      message: "",
      conversation_id: activeId,
      use_rag: false,
      regenerate: true,
      agent: agentMode,
    });
  }

  /* ---- 消息操作:编辑重答 / 重新生成 / 删除其后 ---- */
  async function commitEdit() {
    if (!editing || !activeId || streaming) return;
    const target = editing;
    const next = target.draft.trim();
    if (!next) return;
    flushPending();
    try {
      await editMessage(workspaceId, activeId, target.dbId, next);
      setEditing(null);
      // 后端已删该消息之后的全部消息;本地同步截断,再以 regenerate 流重答
      setMessages((prev) => {
        const i = prev.findIndex((m) => m.dbId === target.dbId);
        if (i === -1) return prev;
        const kept = prev.slice(0, i + 1);
        kept[i] = { ...kept[i], content: next, tools: [], citations: [] };
        return kept;
      });
      await regenerateTail();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setEditing(null);
    }
  }

  async function regenerateFrom(message: ChatMessage) {
    if (!message.dbId || !activeId || streaming) return;
    flushPending();
    try {
      await deleteMessage(workspaceId, activeId, message.dbId);
      const target = message.dbId;
      setMessages((prev) => {
        const i = prev.findIndex((m) => m.dbId === target);
        return i === -1 ? prev : prev.slice(0, i);
      });
      await regenerateTail();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function deleteFrom(message: ChatMessage) {
    if (!message.dbId || !activeId || streaming) return;
    if (!window.confirm(t("chat.message_delete_confirm"))) return;
    flushPending();
    try {
      await deleteMessage(workspaceId, activeId, message.dbId);
      const target = message.dbId;
      setMessages((prev) => {
        const i = prev.findIndex((m) => m.dbId === target);
        return i === -1 ? prev : prev.slice(0, i);
      });
      runtime.bumpRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  // 建议词点击:填入 composer 并聚焦(等 DOM 更新后再量高度)
  const pickSuggestion = (text: string) => {
    setInput(text);
    requestAnimationFrame(() => {
      autoGrow();
      textareaRef.current?.focus();
    });
  };

  /* ---- 页头:标题就地改名 ---- */
  const startRename = () => {
    if (!conversation) return;
    setTitleDraft(conversation.title ?? "");
    setRenaming(true);
  };

  async function commitRename() {
    if (!conversation) {
      setRenaming(false);
      return;
    }
    const next = titleDraft.trim();
    setRenaming(false);
    if (next === (conversation.title ?? "")) return;
    try {
      await renameConversation(workspaceId, conversation.id, next);
      runtime.refresh();
    } catch {
      // 失败静默,标题保持原样
    }
  }

  async function handleDelete() {
    if (!conversation) return;
    if (!window.confirm(t("sidebar.delete_confirm"))) return;
    try {
      await deleteConversation(workspaceId, conversation.id);
      runtime.setActiveId(null);
      runtime.refresh();
    } catch {
      // 失败静默
    }
  }

  const hasIntent = input.trim().length > 0;
  const sendState = streaming ? "streaming" : hasIntent ? "ready" : "idle";

  return (
    <div className="relative h-full overflow-hidden">
      <div className="flex h-full flex-col overflow-hidden">
        {/* 页头:与消息列/输入框同轴的 960 列;标题点按就地改名 */}
        <div className="mx-auto flex w-full max-w-[960px] flex-wrap items-center justify-between gap-x-3 px-6 pb-0 pt-3">
          <div className="group/title min-w-0">
            {renaming && conversation ? (
              <input
                autoFocus
                value={titleDraft}
                maxLength={100}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={() => void commitRename()}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !(e.nativeEvent.isComposing || e.keyCode === 229)) {
                    e.preventDefault();
                    void commitRename();
                  } else if (e.key === "Escape") setRenaming(false);
                }}
                className="w-[280px] rounded-xl border bg-background px-3 py-1.5 text-[17px] font-semibold outline-none focus:ring-2 focus:ring-ring/40"
              />
            ) : (
              <button
                type="button"
                disabled={!conversation}
                title={conversation ? t("chat.rename_hint") : t("chat.rename_needs_conversation")}
                onClick={startRename}
                className="max-w-[420px] truncate rounded-xl px-2 py-1 text-[17px] font-semibold transition-colors hover:bg-muted/55 disabled:cursor-default disabled:hover:bg-transparent"
              >
                <span className="inline-flex items-center gap-1.5">
                  {conversation?.title ?? t("chat.new_conversation")}
                  {conversation && (
                    <PenLine
                      size={13}
                      className="opacity-0 transition-opacity group-hover/title:opacity-60"
                    />
                  )}
                </span>
              </button>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  disabled={!conversation}
                  aria-haspopup="menu"
                  aria-label={t("sidebar.row_actions")}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/55 hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
                >
                  <MoreHorizontal size={16} />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuItem
                  onClick={() => {
                    setTitleDraft(conversation?.title ?? "");
                    setRenaming(true);
                  }}
                >
                  <Pencil size={14} /> {t("sidebar.rename")}
                </DropdownMenuItem>
                <DropdownMenuItem disabled={messages.length === 0} onClick={exportConversation}>
                  <FileDown size={14} /> {t("chat.export_markdown")}
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="text-destructive focus:text-destructive"
                  onClick={() => void handleDelete()}
                >
                  <Trash2 size={14} /> {t("sidebar.delete")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mx-auto mt-2 w-full max-w-[960px] rounded-xl border border-destructive px-3 py-2 text-sm text-destructive"
          >
            {error}
          </div>
        )}

        {/* 滚动根:上 32px/下 40px 渐隐蒙版;底部哨兵 */}
        <div
          ref={scrollRef}
          data-chat-scroll-root
          onWheel={(e) => {
            if (e.deltaY < 0) followRef.current = false;
            releaseFollow();
          }}
          onTouchMove={() => {
            followRef.current = false;
            releaseFollow();
          }}
          onScroll={() => {
            releaseFollow();
            updateTurn();
          }}
          className="min-h-0 w-full flex-1 overflow-y-auto pt-6 [scrollbar-gutter:stable_both-edges] [overflow-anchor:none]"
          style={{
            paddingBottom: 48,
            maskImage:
              "linear-gradient(to bottom, transparent 0, #000 32px, #000 calc(100% - 40px), transparent 100%)",
            WebkitMaskImage:
              "linear-gradient(to bottom, transparent 0, #000 32px, #000 calc(100% - 40px), transparent 100%)",
          }}
        >
          <div data-chat-column className="mx-auto w-full max-w-[960px] space-y-9 px-6">
            {messages.length === 0 && (
              <div className="flex min-h-[46vh] flex-col items-center justify-center gap-5 text-muted-foreground">
                <div>{t("chat.empty")}</div>
                {suggestions.length > 0 && (
                  <div className="flex max-w-[640px] flex-col items-center gap-2">
                    <div className="flex flex-wrap justify-center gap-2">
                      {suggestions.map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => pickSuggestion(s)}
                          className="max-w-full truncate rounded-full border bg-background px-3.5 py-1.5 text-[13px] text-muted-foreground transition-colors hover:bg-muted/55 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={refreshSuggestions}
                      disabled={suggestionsStale}
                      aria-label={t("chat.suggestions_refresh")}
                      title={t("chat.suggestions_refresh")}
                      className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] text-muted-foreground/70 transition-colors hover:bg-muted/55 hover:text-foreground disabled:opacity-50"
                    >
                      <RefreshCw size={11} className={suggestionsStale ? "animate-spin" : ""} />
                      {t("chat.suggestions_refresh")}
                    </button>
                  </div>
                )}
              </div>
            )}
            {messages.map((m) =>
              m.role === "user" ? (
                <div
                  key={m.id}
                  ref={(el) => {
                    if (el) turnRefs.current.set(m.id, el);
                    else turnRefs.current.delete(m.id);
                  }}
                  className="flex w-full justify-end"
                >
                  <div className="group/um relative flex max-w-[75%] flex-col items-end gap-1.5">
                    {editing && m.dbId === editing.dbId ? (
                      <div className="w-full min-w-[280px] rounded-2xl border bg-background px-3.5 py-2.5 shadow-sm">
                        <textarea
                          autoFocus
                          rows={3}
                          dir="auto"
                          value={editing.draft}
                          onChange={(e) => setEditing({ dbId: editing.dbId, draft: e.target.value })}
                          onKeyDown={(e) => {
                            const ime = e.nativeEvent.isComposing || e.keyCode === 229;
                            if (e.key === "Enter" && !(e.shiftKey || ime)) {
                              e.preventDefault();
                              void commitEdit();
                            } else if (e.key === "Escape") setEditing(null);
                          }}
                          className="max-h-40 w-full resize-none bg-transparent text-[14px] leading-relaxed outline-none"
                        />
                        <div className="mt-2 flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditing(null)}
                            className="rounded-lg px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted/55 hover:text-foreground"
                          >
                            <span className="inline-flex items-center gap-1">
                              <X size={12} /> {t("chat.edit_cancel")}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={!editing.draft.trim() || streaming}
                            onClick={() => void commitEdit()}
                            className="rounded-lg bg-primary px-2.5 py-1 text-xs text-primary-foreground transition-transform hover:scale-[1.03] disabled:pointer-events-none disabled:opacity-45"
                          >
                            <span className="inline-flex items-center gap-1">
                              <Check size={12} /> {t("chat.edit_save")}
                            </span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        {m.dbId && !editing && (
                          <button
                            type="button"
                            aria-label={t("chat.edit")}
                            title={t("chat.edit")}
                            onClick={() => m.dbId && setEditing({ dbId: m.dbId, draft: m.content })}
                            className="absolute -left-8 top-1.5 flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-all hover:bg-muted/55 hover:text-foreground focus-visible:opacity-100 group-hover/um:opacity-100 [@media(hover:none)]:opacity-100"
                          >
                            <Pencil size={14} />
                          </button>
                        )}
                        <div
                          dir="auto"
                          className="rounded-2xl bg-muted px-4 py-2.5 text-[14px] leading-relaxed text-foreground shadow-sm"
                        >
                          <div className="whitespace-pre-wrap break-words">{m.content}</div>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              ) : (
                <div key={m.id} className="group/msg w-full">
                  <ActivityHeader
                    tools={m.tools}
                    streaming={streaming && m === messages[messages.length - 1]}
                    startedAt={streamStartedAt}
                  />
                  <div
                    role="article"
                    aria-live="polite"
                    aria-atomic="false"
                    dir="auto"
                    data-md-body
                    className="break-words"
                  >
                    <MessageMarkdown
                      content={m.content}
                      streaming={streaming && m === messages[messages.length - 1]}
                    />
                  </div>
                  {/* 人为停止横幅:本轮已停止,可继续生成 */}
                  {stopped &&
                    !streaming &&
                    m === messages[messages.length - 1] &&
                    m.role === "assistant" && (
                      <div className="mt-2 flex items-center gap-2 rounded-lg border border-dashed px-2.5 py-1.5 text-xs text-muted-foreground">
                        <span>{t("chat.stopped")}</span>
                        {activeId && (
                          <button
                            type="button"
                            onClick={() => void regenerateTail()}
                            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-foreground transition-colors hover:bg-muted/55"
                          >
                            <RotateCcw size={12} /> {t("chat.continue")}
                          </button>
                        )}
                      </div>
                    )}
                  {m.citations.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {m.citations.map((c, i) => (
                        <Popover key={i}>
                          <PopoverTrigger asChild>
                            <button
                              type="button"
                              className="max-w-[280px] truncate rounded-full border bg-muted/50 px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                            >
                              {i + 1}. {c.filename} · {c.score.toFixed(2)}
                            </button>
                          </PopoverTrigger>
                          <PopoverContent align="start" className="w-96">
                            <div className="text-[13px] font-medium">{c.filename}</div>
                            <div className="mt-0.5 text-[11px] text-muted-foreground">
                              {t("chat.citation_score", { score: c.score.toFixed(2) })}
                            </div>
                            <p className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap border-l-2 pl-2.5 text-[13px] leading-relaxed text-muted-foreground">
                              {c.snippet}
                            </p>
                          </PopoverContent>
                        </Popover>
                      ))}
                    </div>
                  )}
                  {!(streaming && m === messages[messages.length - 1]) && m.content && (
                    <div className="mt-3 flex items-center gap-1">
                      <CopyButton text={m.content} />
                      {m.dbId && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              aria-haspopup="menu"
                              aria-label={t("chat.message_actions")}
                              title={t("chat.message_actions")}
                              className={msgActionBtn}
                            >
                              <MoreHorizontal size={15} />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="start" className="w-52">
                            <DropdownMenuItem onClick={() => void regenerateFrom(m)}>
                              <RefreshCw size={14} /> {t("chat.regenerate")}
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => setSavingMessage(m)}>
                              <NotebookPen size={14} /> {t("chat.save_to_notebook")}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              className="text-destructive focus:text-destructive"
                              onClick={() => void deleteFrom(m)}
                            >
                              <Trash2 size={14} /> {t("chat.message_delete")}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>
                  )}
                </div>
              ),
            )}
            <div ref={endRef} className="h-px w-full" />
          </div>
        </div>

        {/* 轮导航器:右缘 ‹ ›,按轮(成对 user+assistant)跳滚;≥2 轮才出现 */}
        {turnAnchors.length >= 2 && (
          <nav
            aria-label={t("chat.turn_navigator")}
            className="absolute right-6 top-1/2 z-20 hidden -translate-y-1/2 items-center gap-0.5 rounded-full border bg-background/85 py-1 shadow-sm backdrop-blur sm:flex"
          >
            <button
              type="button"
              aria-label={t("chat.turn_prev")}
              disabled={turn <= 0}
              onClick={() => jumpToTurn(turn - 1)}
              className="flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted/55 hover:text-foreground disabled:pointer-events-none disabled:opacity-35"
            >
              <ChevronLeft size={14} />
            </button>
            <span
              aria-live="polite"
              className="min-w-9 text-center text-[11px] tabular-nums text-muted-foreground"
            >
              {t("chat.turn_pos", { current: turn + 1, total: turnAnchors.length })}
            </span>
            <button
              type="button"
              aria-label={t("chat.turn_next")}
              disabled={turn >= turnAnchors.length - 1}
              onClick={() => jumpToTurn(turn + 1)}
              className="flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted/55 hover:text-foreground disabled:pointer-events-none disabled:opacity-35"
            >
              <ChevronRight size={14} />
            </button>
          </nav>
        )}

        {/* Composer:钉底,rounded-[26px] 表面;单按钮状态机 */}
        <div className="relative shrink-0">
          <div className="mx-auto w-full max-w-[960px] px-6 pb-7 pt-1">
            {/* 流式期间排队的待发消息(流结束自动补发) */}
            {queued.length > 0 && (
              <div className="mb-2 flex flex-col gap-1">
                {queued.map((text, i) => (
                  <div
                    key={`${i}-${text.slice(0, 16)}`}
                    className="flex items-center gap-2 rounded-xl border bg-muted/40 px-3 py-1.5 text-[13px] text-muted-foreground"
                  >
                    <span className="min-w-0 flex-1 truncate" dir="auto">
                      {text}
                    </span>
                    <span className="shrink-0 text-[11px] opacity-70">{t("chat.queued")}</span>
                    <button
                      type="button"
                      aria-label={t("chat.queued_remove")}
                      onClick={() => {
                        queuedRef.current = queuedRef.current.filter((_, j) => j !== i);
                        setQueued(queuedRef.current);
                      }}
                      className="shrink-0 rounded-md p-0.5 transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
              className="rounded-[26px] border bg-background shadow-sm"
            >
              <div className="px-4 pb-2 pt-3.5">
                <textarea
                  ref={textareaRef}
                  value={input}
                  rows={1}
                  dir="auto"
                  maxLength={32000}
                  onChange={(e) => {
                    setInput(e.target.value);
                    autoGrow();
                  }}
                  onKeyDown={(e) => {
                    const ime = e.nativeEvent.isComposing || e.keyCode === 229;
                    if (e.key === "Enter" && !e.shiftKey && !ime) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                  placeholder={t("chat.input_placeholder")}
                  className="max-h-[200px] min-h-[28px] w-full resize-none overflow-hidden bg-transparent px-1 text-[16px] leading-relaxed outline-none"
                />
              </div>
              <div className="flex flex-wrap items-center justify-end gap-1 px-3 pb-2 pt-0.5">
                {/* 工具托盘:模式/模型/技能/链接器/资源(DT ComposerTray 同位) */}
                <div className="mr-auto min-w-0">
                  <ComposerTray
                    workspaceId={workspaceId}
                    agentMode={agentMode}
                    onAgentMode={setAgentMode}
                    useRag={useRag}
                    onUseRag={setUseRag}
                    selectedDocIds={selectedDocIds}
                    onSelectedDocIds={pickDocIds}
                    meta={chatMeta}
                  />
                </div>
                {sendState === "streaming" ? (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    aria-label={t("chat.stop")}
                    title={t("chat.stop")}
                    className="relative flex h-8 w-8 items-center justify-center rounded-full bg-primary text-primary-foreground transition-transform hover:scale-105"
                  >
                    <Square size={13} />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={sendState === "idle"}
                    aria-label={t("chat.send")}
                    title={t("chat.send")}
                    className={
                      sendState === "ready"
                        ? "flex h-8 w-8 items-center justify-center rounded-full bg-primary text-primary-foreground ring-3 ring-primary/20 transition-all hover:scale-105 hover:ring-5"
                        : "flex h-8 w-8 items-center justify-center rounded-full border border-border text-muted-foreground transition-all"
                    }
                  >
                    <ArrowUp size={16} />
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      </div>

      {savingMessage && (
        <SaveToNotebookModal
          workspaceId={workspaceId}
          content={savingMessage.content}
          conversationId={activeId}
          messageId={savingMessage.dbId ?? null}
          onClose={() => setSavingMessage(null)}
        />
      )}

      {/* 选中文本浮动条:引用到输入框 / 复制(DT SelectionActions 简版) */}
      {selectionBar && (
        <div
          role="toolbar"
          aria-label={t("chat.selection_actions")}
          style={{ left: selectionBar.x, top: selectionBar.y }}
          className="fixed z-40 flex -translate-x-1/2 -translate-y-full items-center gap-0.5 rounded-xl border bg-background p-1 shadow-md"
        >
          <button
            type="button"
            onClick={quoteSelection}
            className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted/55 hover:text-foreground"
          >
            <MessageSquareQuote size={13} /> {t("chat.selection_quote")}
          </button>
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(selectionBar.text);
              } catch {
                // 剪贴板不可用时静默
              }
              setSelectionBar(null);
            }}
            className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted/55 hover:text-foreground"
          >
            <Copy size={13} /> {t("chat.copy")}
          </button>
          <button
            type="button"
            aria-label={t("chat.edit_cancel")}
            onClick={() => setSelectionBar(null)}
            className="rounded-lg p-1 text-muted-foreground transition-colors hover:bg-muted/55 hover:text-foreground"
          >
            <X size={12} />
          </button>
        </div>
      )}
    </div>
  );
}

/* ---- 复制按钮:成功后图标变勾 1.6s ---- */
function CopyButton({ text }: { text: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      aria-label={t("chat.copy")}
      title={t("chat.copy")}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        } catch {
          // 剪贴板不可用时静默
        }
      }}
      className={msgActionBtn}
      data-copy-done={copied || undefined}
    >
      {copied ? <Check size={15} /> : <Copy size={15} />}
    </button>
  );
}

/** Chat workspace, laid out after DeepTutor's ChatWorkspace:
 *  ly-chat-head (title w/ inline rename + actions menu) over a masked
 *  960px scroll column (activity header w/ live timer + collapsible
 *  process rows) and a pinned 26px-radius composer with a single
 *  send/stop button. Enter sends, Shift+Enter breaks, IME-guarded. */
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowUp, Check, ChevronRight, Copy, Loader2, MoreHorizontal, Pencil, PenLine, Square, Trash2 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { chatStream, deleteConversation, getConversationMessages, renameConversation } from "./api";
import { useChatRuntime } from "@/context/chat-runtime";
import type { Citation } from "../../contracts";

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
}

let nextId = 0;
const newId = () => `msg-${++nextId}`;

const COMPOSER_MAX = 200;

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
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [streamStartedAt, setStreamStartedAt] = useState(() => Date.now());
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const followRef = useRef(true); // 自动跟随钉底;滚轮向上等行为解除

  const conversation = runtime.conversations?.find((row) => row.id === activeId) ?? null;
  const streaming = runtime.streaming;
  const setStreaming = runtime.setStreaming;

  // 卸载(切页/切区)时中止进行中的流并复位 runtime 状态,避免悬挂的 streaming 标记
  useEffect(
    () => () => {
      abortRef.current?.abort();
      runtime.setStreaming(false);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // 活跃会话切换:加载消息;null = 新对话草稿(清空视图)
  useEffect(() => {
    let cancelled = false;
    setError(null);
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

  const updateLast = (fn: (m: ChatMessage) => ChatMessage) =>
    setMessages((prev) => {
      if (prev.length === 0) return prev;
      const next = [...prev];
      next[next.length - 1] = fn(next[next.length - 1]);
      return next;
    });

  // textarea 自增高:min 28px(会话中)/64px(空屏),上限 200px,超出内部滚动
  const autoGrow = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const min = messages.length === 0 ? 64 : 28;
    el.style.height = Math.min(Math.max(el.scrollHeight, min), COMPOSER_MAX) + "px";
  };

  async function send() {
    const text = input.trim();
    if (!text || streaming) return;
    setError(null);
    setInput("");
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    setMessages((prev) => [
      ...prev,
      { id: newId(), role: "user", content: text, tools: [], citations: [] },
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
        { message: text, conversation_id: activeId, use_rag: useRag, regenerate: false },
        {
          onToken: (content) => updateLast((m) => ({ ...m, content: m.content + content })),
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
            if (cid) runtime.setActiveId(cid);
            runtime.bumpRefresh();
          },
          onError: (detail) => setError(detail),
        },
        controller.signal,
      );
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        setError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
      runtime.bumpRefresh();
    }
  }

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
          onScroll={releaseFollow}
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
              <div className="flex h-[46vh] items-center justify-center text-muted-foreground">
                {t("chat.empty")}
              </div>
            )}
            {messages.map((m) =>
              m.role === "user" ? (
                <div key={m.id} className="flex w-full justify-end">
                  <div className="flex max-w-[75%] flex-col items-end gap-1.5">
                    <div
                      dir="auto"
                      className="rounded-2xl bg-muted px-4 py-2.5 text-[14px] leading-relaxed text-foreground shadow-sm"
                    >
                      <div className="whitespace-pre-wrap break-words">{m.content}</div>
                    </div>
                  </div>
                </div>
              ) : (
                <div key={m.id} className="w-full">
                  <ActivityHeader
                    tools={m.tools}
                    streaming={streaming && m === messages[messages.length - 1]}
                    startedAt={streamStartedAt}
                  />
                  <div role="article" aria-live="polite" aria-atomic="false" dir="auto">
                    <div className="whitespace-pre-wrap break-words text-[16px] leading-[1.75]">{m.content}</div>
                  </div>
                  {m.citations.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {m.citations.map((c, i) => (
                        <span
                          key={i}
                          title={c.snippet}
                          className="cursor-help rounded-full border bg-muted/50 px-2 py-0.5 text-xs text-muted-foreground"
                        >
                          {c.filename} · {c.score.toFixed(2)}
                        </span>
                      ))}
                    </div>
                  )}
                  {!(streaming && m === messages[messages.length - 1]) && m.content && (
                    <div className="mt-3 flex items-center gap-1">
                      <CopyButton text={m.content} />
                    </div>
                  )}
                </div>
              ),
            )}
            <div ref={endRef} className="h-px w-full" />
          </div>
        </div>

        {/* Composer:钉底,rounded-[26px] 表面;单按钮状态机 */}
        <div className="relative shrink-0">
          <div className="mx-auto w-full max-w-[960px] px-6 pb-7 pt-1">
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
                <label className="mr-auto flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-1.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted/55">
                  <input
                    type="checkbox"
                    checked={useRag}
                    onChange={(e) => setUseRag(e.target.checked)}
                    className="accent-primary"
                  />
                  {t("chat.use_rag")}
                </label>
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
      className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-all hover:bg-muted/55 hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 [div:hover>&]:opacity-100"
      data-copy-done={copied || undefined}
    >
      {copied ? <Check size={15} /> : <Copy size={15} />}
    </button>
  );
}
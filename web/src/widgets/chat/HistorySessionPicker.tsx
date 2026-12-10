import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  History as HistoryIcon,
  Loader2,
  MessageSquare,
  Search,
  Sparkles,
  UserRound,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import PickerShell from "@/widgets/common/PickerShell";
import PickerHeader from "@/widgets/common/PickerHeader";
import {
  getSession,
  listSessions,
  searchSessions,
  type SessionDetail,
  type SessionSearchResult,
  type SessionSummary,
} from "@/utils/session-api";
import { normalizeMessageContent, truncateText } from "@/utils/message-content";
import { displaySessionTitle } from "@/utils/session-title";

export interface SelectedHistorySession {
  sessionId: string;
  title: string;
}

interface HistorySessionPickerProps {
  open: boolean;
  onClose: () => void;
  onApply: (sessions: SelectedHistorySession[]) => void;
}

/**
 * 将后端会话时间戳（以 time.time() 存储的浮点秒数）格式化为本地化字符串。
 * 当时间戳缺失或非正数时返回空字符串，避免渲染出荒谬的 1970 年日期。
 */
function formatSessionTimestamp(value?: number): string {
  if (!value || value <= 0) return "";
  // 后端存储的是实际的秒数。JS Date 需要毫秒。
  return new Date(value * 1000).toLocaleString();
}

function sessionKey(session: SessionSummary): string {
  return session.session_id || session.id;
}

export default function HistorySessionPicker({
  open,
  onClose,
  onApply,
}: HistorySessionPickerProps) {
  const { t } = useTranslation();
  // 在 LLM 标题生成之前，后端会写入英文占位标记 "New conversation"；
  // 与 SessionList 一致，使用本地化的 "New chat" 标签。
  const placeholderLabel = t("New chat");
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [selectedSessions, setSelectedSessions] = useState<
    Record<string, SessionSummary>
  >({});
  const [query, setQuery] = useState("");
  const queryRef = useRef(query);
  const [loading, setLoading] = useState(false);
  const [searchResults, setSearchResults] = useState<SessionSearchResult[]>([]);
  const [searchTotal, setSearchTotal] = useState(0);
  const [searchLoading, setSearchLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const searchGenerationRef = useRef(0);
  const loadMoreAbortRef = useRef<AbortController | null>(null);
  const selectedIds = Object.keys(selectedSessions);

  // 右侧预览面板中显示的会话。由悬停/聚焦和点击驱动，
  // 让预览跟随用户注意力所在——列表的浏览体验类似邮件客户端：
  // 划过某一行即可看到其会话内容。
  const [activeId, setActiveId] = useState<string | null>(null);
  // 已获取的会话记录缓存，让重新悬停某一行时能立即显示。
  const [details, setDetails] = useState<Record<string, SessionDetail>>({});
  const detailsRef = useRef(details);
  useEffect(() => {
    detailsRef.current = details;
  }, [details]);
  const [previewLoadingId, setPreviewLoadingId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;

    let mounted = true;
    const load = async () => {
      setLoading(true);
      try {
        const data = await listSessions(200, 0, { force: true });
        if (!mounted) return;
        setSessions(data);
        if (queryRef.current.trim()) return;
        // 默认预览最近的会话，避免右侧面板打开时一片空白。
        setActiveId((prev) => {
          if (prev && data.some((s) => sessionKey(s) === prev)) return prev;
          return data.length ? sessionKey(data[0]) : null;
        });
      } catch {
        if (!mounted) return;
        setSessions([]);
      } finally {
        if (mounted) setLoading(false);
      }
    };

    void load();
    return () => {
      mounted = false;
    };
  }, [open]);

  useEffect(() => {
    const generation = ++searchGenerationRef.current;
    loadMoreAbortRef.current?.abort();
    loadMoreAbortRef.current = null;
    setLoadingMore(false);
    const term = query.trim();
    if (!open || !term) {
      setSearchResults([]);
      setSearchTotal(0);
      setSearchLoading(false);
      return;
    }

    setSearchResults([]);
    setSearchTotal(0);
    setSearchLoading(true);
    let controller: AbortController | null = null;
    const timer = window.setTimeout(() => {
      controller = new AbortController();
      searchSessions(term, 50, 0, controller.signal)
        .then((page) => {
          if (generation !== searchGenerationRef.current) return;
          setSearchResults(page.sessions);
          setSearchTotal(page.total);
          setActiveId(page.sessions[0] ? sessionKey(page.sessions[0]) : null);
        })
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === "AbortError")
            return;
          if (generation !== searchGenerationRef.current) return;
          setSearchResults([]);
          setSearchTotal(0);
        })
        .finally(() => {
          if (generation === searchGenerationRef.current)
            setSearchLoading(false);
        });
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller?.abort();
    };
  }, [open, query]);

  // 惰性获取当前会话的记录，用于预览面板。
  useEffect(() => {
    if (!open || !activeId) return;
    if (detailsRef.current[activeId]) return;
    let cancelled = false;
    setPreviewLoadingId(activeId);
    getSession(activeId)
      .then((detail) => {
        if (cancelled) return;
        setDetails((prev) => ({ ...prev, [activeId]: detail }));
      })
      .catch(() => {
        /* 预览尽力而为；没有它列表仍可正常工作 */
      })
      .finally(() => {
        if (cancelled) return;
        setPreviewLoadingId((cur) => (cur === activeId ? null : cur));
      });
    return () => {
      cancelled = true;
    };
  }, [activeId, open]);

  const searching = query.trim().length > 0;
  const visibleSessions: SessionSummary[] = searching
    ? searchResults
    : sessions;

  const toggleSession = (session: SessionSummary) => {
    const id = sessionKey(session);
    setSelectedSessions((prev) => {
      if (!prev[id]) return { ...prev, [id]: session };
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const handleApply = () => {
    const selected = selectedIds
      .map((id) => selectedSessions[id])
      .filter((session): session is SessionSummary => Boolean(session))
      .map((session) => ({
        sessionId: sessionKey(session),
        title: displaySessionTitle(session.title, placeholderLabel),
      }));
    onApply(selected);
    onClose();
  };

  const activeSession = activeId
    ? visibleSessions.find((s) => sessionKey(s) === activeId)
    : undefined;
  const activeSearchResult =
    searching && activeId
      ? searchResults.find((s) => sessionKey(s) === activeId)
      : undefined;
  const activeDetail = activeId ? details[activeId] : undefined;
  const activeLoading =
    previewLoadingId !== null && previewLoadingId === activeId;

  return (
    <PickerShell
      open={open}
      onClose={onClose}
      labelledBy="history-picker-title"
      className="p-4 backdrop-blur-md"
      backdropClass="bg-[var(--background)]/65"
    >
      <div className="surface-card flex h-[78vh] max-h-[660px] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)] text-[var(--card-foreground)] shadow-[0_22px_70px_rgba(0,0,0,0.18)]">
        <PickerHeader
          resourceKind="chat_history"
          icon={HistoryIcon}
          titleId="history-picker-title"
          title={t("Select History Sessions")}
          subtitle={t(
            "Choose one or more past conversations to analyze before this turn.",
          )}
          onClose={onClose}
        />

        <div className="flex min-h-0 flex-1">
          {/* ── 左侧：可搜索、可选择的会话列表 ── */}
          <div className="flex w-full min-w-0 flex-col border-r border-[var(--border)] md:w-[42%] md:max-w-[380px]">
            <div className="flex items-center gap-2 px-4 pb-3 pt-4">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted-foreground)]" />
                <input
                  value={query}
                  onChange={(event) => {
                    queryRef.current = event.target.value;
                    setQuery(event.target.value);
                  }}
                  maxLength={200}
                  placeholder={t("Search full conversation history")}
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--card)] py-2.5 pl-9 pr-3 text-[13px] text-[var(--foreground)] outline-none transition focus:border-[var(--primary)]/50 focus:ring-2 focus:ring-[var(--primary)]/15"
                />
              </div>
              {selectedIds.length > 0 && (
                <button
                  onClick={() => setSelectedSessions({})}
                  className="shrink-0 rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 py-2.5 text-[12px] font-medium text-[var(--muted-foreground)] transition-colors hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
                >
                  {t("Clear")}
                </button>
              )}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
              {(searching ? searchLoading : loading) ? (
                <div className="flex min-h-[280px] items-center justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-[var(--muted-foreground)]" />
                </div>
              ) : visibleSessions.length ? (
                <div className="flex flex-col gap-0.5">
                  {visibleSessions.map((session) => {
                    const id = sessionKey(session);
                    const selected = selectedIds.includes(id);
                    const active = id === activeId;
                    const searchResult = searching
                      ? (session as SessionSearchResult)
                      : null;
                    return (
                      <button
                        key={id}
                        onClick={() => {
                          toggleSession(session);
                          setActiveId(id);
                        }}
                        onMouseEnter={() => setActiveId(id)}
                        onFocus={() => setActiveId(id)}
                        className={`group relative flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2.5 text-left transition-colors ${
                          active
                            ? "bg-[var(--muted)]/60"
                            : selected
                              ? "bg-[var(--primary)]/[0.05] hover:bg-[var(--muted)]/40"
                              : "hover:bg-[var(--muted)]/35"
                        }`}
                      >
                        {/* 高亮条标记当前预览的行 */}
                        <span
                          className={`absolute inset-y-1.5 left-0 w-[2.5px] rounded-full bg-[var(--primary)] transition-opacity ${
                            active ? "opacity-100" : "opacity-0"
                          }`}
                        />
                        <span
                          className={`mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[6px] border transition-colors ${
                            selected
                              ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]"
                              : "border-[var(--border)] text-transparent group-hover:border-[var(--muted-foreground)]/60"
                          }`}
                        >
                          <Check size={11} strokeWidth={3} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-medium text-[var(--foreground)]">
                            {displaySessionTitle(
                              session.title,
                              placeholderLabel,
                            )}
                          </span>
                          <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--muted-foreground)]/85">
                            <MessageSquare size={11} strokeWidth={1.8} />
                            {session.message_count ?? 0} {t("messages")}
                          </span>
                          {searchResult && (
                            <span className="mt-1 line-clamp-2 block text-[11px] leading-relaxed text-[var(--muted-foreground)]">
                              {searchResult.match_excerpt}
                            </span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                  {searching && searchResults.length < searchTotal && (
                    <button
                      type="button"
                      disabled={loadingMore}
                      onClick={() => {
                        const term = query.trim();
                        if (!term || loadingMore) return;
                        const generation = searchGenerationRef.current;
                        const controller = new AbortController();
                        loadMoreAbortRef.current?.abort();
                        loadMoreAbortRef.current = controller;
                        setLoadingMore(true);
                        searchSessions(
                          term,
                          50,
                          searchResults.length,
                          controller.signal,
                        )
                          .then((page) => {
                            if (generation !== searchGenerationRef.current)
                              return;
                            setSearchResults((prev) => [
                              ...prev,
                              ...page.sessions,
                            ]);
                            setSearchTotal(page.total);
                          })
                          .catch(() => {
                            /* 保留已加载的页面 */
                          })
                          .finally(() => {
                            if (generation === searchGenerationRef.current) {
                              setLoadingMore(false);
                            }
                          });
                      }}
                      className="mx-2 my-2 rounded-lg px-3 py-2 text-[12px] font-medium text-[var(--primary)] transition hover:bg-[var(--muted)] disabled:opacity-50"
                    >
                      {loadingMore ? t("Loading…") : t("Load more")}
                    </button>
                  )}
                </div>
              ) : (
                <div className="px-6 py-14 text-center text-[13px] text-[var(--muted-foreground)]">
                  {t("No matching sessions found.")}
                </div>
              )}
            </div>
          </div>

          {/* ── 右侧：当前聚焦会话的实时预览 ── */}
          <div className="hidden min-w-0 flex-1 flex-col bg-[var(--background)]/30 md:flex">
            {activeSession ? (
              <>
                <div className="flex items-start justify-between gap-3 border-b border-[var(--border)]/70 px-5 py-3.5">
                  <div className="min-w-0">
                    <div className="truncate text-[14px] font-semibold text-[var(--foreground)]">
                      {displaySessionTitle(
                        activeSession.title,
                        placeholderLabel,
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2.5 text-[11px] text-[var(--muted-foreground)]">
                      <span>
                        {activeSession.message_count ?? 0} {t("messages")}
                      </span>
                      {formatSessionTimestamp(
                        activeSession.updated_at || activeSession.created_at,
                      ) && (
                        <span>
                          {formatSessionTimestamp(
                            activeSession.updated_at ||
                              activeSession.created_at,
                          )}
                        </span>
                      )}
                    </div>
                  </div>
                  {selectedIds.includes(activeId!) && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--primary)]/10 px-2 py-0.5 text-[10px] font-semibold text-[var(--primary)]">
                      <Check size={10} strokeWidth={3} />
                      {t("Selected")}
                    </span>
                  )}
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
                  {activeLoading && !activeDetail ? (
                    <div className="flex min-h-[200px] items-center justify-center gap-2 text-[12px] text-[var(--muted-foreground)]">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {t("Loading preview…")}
                    </div>
                  ) : activeDetail ? (
                    <ConversationPreview
                      detail={activeDetail}
                      focusMessageId={activeSearchResult?.match_message_id}
                    />
                  ) : (
                    <div className="flex min-h-[200px] items-center justify-center text-[12px] text-[var(--muted-foreground)]">
                      {t("No messages in this session.")}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 px-8 text-center text-[var(--muted-foreground)]">
                <HistoryIcon className="h-6 w-6 opacity-40" strokeWidth={1.6} />
                <p className="text-[12px]">
                  {t("Select a session to preview it here.")}
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[var(--border)] px-5 py-3.5">
          <div className="text-[12px] text-[var(--muted-foreground)]">
            {selectedIds.length === 1
              ? t("1 session selected")
              : t("{{n}} sessions selected", { n: selectedIds.length })}
          </div>
          <button
            onClick={handleApply}
            disabled={!selectedIds.length}
            className="btn-primary rounded-xl bg-[var(--primary)] px-4 py-2.5 text-[13px] font-medium text-[var(--primary-foreground)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {t("Use Selected Sessions ({{n}})", { n: selectedIds.length })}
          </button>
        </div>
      </div>
    </PickerShell>
  );
}

/**
 * 预览面板的只读会话记录渲染。我们将每条消息存储的最终 `content`
 * （而非流式过程）渲染为带角色标签的纯文本——足以一眼认出一段对话，
 * 而无需引入完整的 markdown/KaTeX 渲染器。
 */
function ConversationPreview({
  detail,
  focusMessageId,
}: {
  detail: SessionDetail;
  focusMessageId?: number | string | null;
}) {
  const { t } = useTranslation();
  const messageRefs = useRef(new Map<string, HTMLDivElement>());
  const turns = useMemo(
    () =>
      (detail.messages || [])
        .filter((m) => m.role === "user" || m.role === "assistant")
        .map((m) => ({
          id: m.id,
          role: m.role,
          text: truncateText(normalizeMessageContent(m.content), 1400),
        }))
        .filter((m) => m.text.trim().length > 0),
    [detail.messages],
  );

  useEffect(() => {
    if (focusMessageId === null || focusMessageId === undefined) return;
    messageRefs.current
      .get(String(focusMessageId))
      ?.scrollIntoView?.({ block: "center" });
  }, [focusMessageId, turns]);

  if (turns.length === 0) {
    return (
      <div className="flex min-h-[200px] items-center justify-center text-[12px] text-[var(--muted-foreground)]">
        {t("No messages in this session.")}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {turns.map((turn) => {
        const isUser = turn.role === "user";
        return (
          <div
            key={turn.id}
            ref={(node) => {
              const key = String(turn.id);
              if (node) messageRefs.current.set(key, node);
              else messageRefs.current.delete(key);
            }}
            className={
              focusMessageId !== null &&
              focusMessageId !== undefined &&
              String(turn.id) === String(focusMessageId)
                ? "rounded-xl bg-[var(--primary)]/[0.06] p-3 ring-1 ring-[var(--primary)]/20"
                : undefined
            }
          >
            <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-[var(--muted-foreground)]">
              {isUser ? (
                <UserRound size={12} strokeWidth={1.9} />
              ) : (
                <Sparkles size={12} strokeWidth={1.9} />
              )}
              {isUser ? t("You") : t("Assistant")}
            </div>
            <div className="whitespace-pre-wrap break-words text-[12.5px] leading-relaxed text-[var(--foreground)]/85">
              {turn.text}
            </div>
          </div>
        );
      })}
    </div>
  );
}

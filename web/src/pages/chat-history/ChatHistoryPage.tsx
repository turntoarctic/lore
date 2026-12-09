/** 资料域聊天历史管理页(参照 DeepTutor 的 ChatHistorySection 宽松版式,
 *  搜索/排序/按天分组复用侧栏 HistoryList 抽出的共享逻辑):
 *  页头(标题+计数 meta+刷新 action)下一张圆角卡,卡头为常驻搜索框 +
 *  排序菜单,卡体按天分组的会话行;行内改名/删除(确认),点行经 runtime
 *  进入该会话。数据直接取自 ChatRuntime,与侧栏列表保持同一份状态。 */
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  ArrowDownUp,
  Check,
  Ellipsis,
  History,
  Loader2,
  MessageSquare,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { FeaturePage, PageHeader, pageActionClass } from "@/components/layout/feature-page";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SessionIdleDot } from "@/components/sidebar/shelf-icons";
import { exactTime, relativeTime } from "@/lib/relative-time";
import {
  BUCKET_ORDER,
  SORT_KEY,
  bucketOf,
  filterSortConversations,
  loadSortMode,
  type DayBucket,
  type SortMode,
} from "@/lib/history-model";
import { PATH_OF } from "@/lib/views";
import { useChatRuntime } from "@/context/chat-runtime";
import { deleteConversation, renameConversation } from "../chat/api";
import type { ConversationInfo } from "../../contracts";

interface Props {
  workspaceId: string;
}

export default function ChatHistoryPage({ workspaceId }: Props) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const runtime = useChatRuntime();
  const conversations = runtime.conversations;
  const [query, setQuery] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [sort, setSort] = useState<SortMode>(() => loadSortMode());
  // 刷新按钮的转圈:refresh() 必触发一次取数,列表身份一换即收
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    setRefreshing(false);
  }, [conversations]);

  const pickSort = (mode: SortMode) => {
    setSort(mode);
    localStorage.setItem(SORT_KEY, mode);
  };

  const filtered = useMemo(
    () => filterSortConversations(conversations ?? [], query, sort),
    [conversations, query, sort],
  );

  const groups = useMemo(() => {
    const out = new Map<DayBucket, ConversationInfo[]>();
    for (const row of filtered) {
      const bucket = bucketOf(row.created_at);
      const list = out.get(bucket) ?? [];
      list.push(row);
      out.set(bucket, list);
    }
    return BUCKET_ORDER.filter((bucket) => out.has(bucket)).map(
      (bucket) => [bucket, out.get(bucket)!] as const,
    );
  }, [filtered]);

  const openConversation = (id: string) => {
    runtime.setActiveId(id);
    navigate(PATH_OF.chat);
  };

  async function saveRename(id: string) {
    const next = draft.trim();
    setRenamingId(null);
    if (next === (conversations?.find((row) => row.id === id)?.title ?? "")) return;
    try {
      await renameConversation(workspaceId, id, next);
      runtime.refresh();
    } catch {
      // 失败静默:行保持原标题
    }
  }

  async function handleDelete(id: string) {
    if (!window.confirm(t("sidebar.delete_confirm"))) return;
    try {
      await deleteConversation(workspaceId, id);
      if (id === runtime.activeId) runtime.setActiveId(null);
      runtime.refresh();
    } catch {
      // 失败静默:行保留
    }
  }

  return (
    <FeaturePage>
      <PageHeader
        icon={History}
        title={t("resources.chat_history")}
        description={t("resources.chat_history_blurb")}
        meta={
          <span className="rounded-full border border-border bg-card px-2 py-0.5 text-[10.5px] font-medium text-muted-foreground tabular-nums">
            {conversations === null ? "…" : conversations.length}{" "}
            {t("resources.unit_conversations")}
          </span>
        }
        action={
          <button
            type="button"
            className={pageActionClass("secondary")}
            disabled={refreshing}
            onClick={() => {
              setRefreshing(true);
              runtime.refresh();
            }}
          >
            <RefreshCw size={13} strokeWidth={1.8} className={refreshing ? "animate-spin" : ""} />
            {t("resources.refresh")}
          </button>
        }
      />

      <section className="rounded-2xl border border-border bg-card shadow-sm">
        <div className="border-b border-border/60 px-4 py-3">
          <div className="flex items-center gap-2">
            <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-border bg-background px-3 py-2 text-[13px] text-muted-foreground focus-within:border-ring">
              <Search size={14} strokeWidth={1.7} className="shrink-0" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                maxLength={200}
                placeholder={t("sidebar.search_conversations")}
                aria-label={t("sidebar.search_conversations")}
                className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground/55"
              />
              {query && (
                <button
                  type="button"
                  aria-label={t("sidebar.cancel_search")}
                  onClick={() => setQuery("")}
                  className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground"
                >
                  <X size={13} />
                </button>
              )}
            </label>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  aria-label={t("sidebar.sort")}
                  aria-haspopup="menu"
                >
                  <ArrowDownUp size={14} strokeWidth={1.7} />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-40">
                <DropdownMenuRadioGroup
                  value={sort}
                  onValueChange={(value) => pickSort(value as SortMode)}
                >
                  <DropdownMenuRadioItem value="latest">{t("sidebar.sort_latest")}</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="earliest">{t("sidebar.sort_earliest")}</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <div className="px-3 py-3">
          {conversations === null ? (
            <div aria-busy="true" className="space-y-2 p-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-8 animate-pulse rounded bg-muted/45" />
              ))}
            </div>
          ) : groups.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-3 py-10 text-center">
              <MessageSquare size={20} strokeWidth={1.6} className="text-muted-foreground/50" />
              <p className="text-[12.5px] text-muted-foreground">
                {query.trim() ? t("sidebar.no_matches") : t("chat.history_empty")}
              </p>
            </div>
          ) : (
            <div>
              {groups.map(([bucket, rows]) => (
                <section key={bucket} className="py-1.5 first:pt-0.5">
                  <h2 className="px-1.5 pb-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground/80">
                    {t("sidebar." + bucket)}
                  </h2>
                  {rows.map((row) => {
                    const isLive = row.id === runtime.activeId && runtime.streaming;
                    const untitled = !row.title?.trim();
                    if (renamingId === row.id) {
                      return (
                        <div key={row.id} className="mx-1 my-0.5 flex items-center gap-2 rounded-lg border border-border bg-background px-2 py-1">
                          <input
                            autoFocus
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                void saveRename(row.id);
                              } else if (e.key === "Escape") setRenamingId(null);
                            }}
                            onBlur={() => void saveRename(row.id)}
                            aria-label={t("sidebar.rename")}
                            className="h-7 min-w-0 flex-1 bg-transparent text-[13px] outline-none"
                          />
                          <button
                            type="button"
                            aria-label={t("chat.edit_save")}
                            onClick={() => void saveRename(row.id)}
                            className="shrink-0 rounded p-1 text-muted-foreground hover:text-foreground"
                          >
                            <Check size={14} />
                          </button>
                          <button
                            type="button"
                            aria-label={t("chat.edit_cancel")}
                            onClick={() => setRenamingId(null)}
                            className="shrink-0 rounded p-1 text-muted-foreground hover:text-foreground"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      );
                    }
                    return (
                      <div
                        key={row.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => openConversation(row.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            openConversation(row.id);
                          }
                        }}
                        className="group/session flex min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2 py-2 transition-colors text-foreground hover:bg-muted/50"
                      >
                        {/* 12px 状态标记:流式=蓝点旋转,idle=琥珀圆环(与侧栏同款) */}
                        <span
                          aria-hidden="true"
                          className="relative inline-flex shrink-0 items-center justify-center opacity-80"
                          style={{ width: 12, height: 12 }}
                        >
                          {isLive ? (
                            <Loader2 size={11} className="animate-spin text-blue-600" />
                          ) : (
                            <SessionIdleDot className="text-amber-500" />
                          )}
                        </span>
                        <span className="inline-flex min-w-0 flex-1">
                          <span
                            className={
                              "min-w-0 flex-1 truncate text-[13px] " +
                              (untitled ? "ly-breathing-text italic " : "") +
                              (row.id === runtime.activeId ? "font-medium" : "")
                            }
                          >
                            {untitled ? t("sidebar.untitled") : row.title}
                          </span>
                        </span>
                        {/* 时间/⋯ 换位:hover 时时间隐身,⋯ 从同槽浮现 */}
                        <span className="relative flex shrink-0 items-center justify-end">
                          <time
                            className="ly-record-time group-hover/session:invisible group-focus-within/session:invisible"
                            dateTime={row.created_at}
                            title={exactTime(row.created_at)}
                          >
                            {relativeTime(row.created_at)}
                          </time>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button
                                type="button"
                                className="absolute right-0 rounded p-1 opacity-0 transition-opacity hover:bg-muted focus:opacity-100 group-hover/session:opacity-100 data-[state=open]:opacity-100"
                                aria-label={t("sidebar.row_actions")}
                                aria-haspopup="menu"
                              >
                                <Ellipsis size={14} strokeWidth={2} />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start" className="w-40">
                              <DropdownMenuItem
                                onClick={() => {
                                  setDraft(row.title ?? "");
                                  setRenamingId(row.id);
                                }}
                              >
                                <Pencil size={14} />
                                {t("sidebar.rename")}
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onClick={() => void handleDelete(row.id)}
                              >
                                <Trash2 size={14} />
                                {t("sidebar.delete")}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </span>
                      </div>
                    );
                  })}
                </section>
              ))}
            </div>
          )}
        </div>
      </section>
    </FeaturePage>
  );
}

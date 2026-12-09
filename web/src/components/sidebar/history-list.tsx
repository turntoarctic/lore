/** DeepTutor's session section, full anatomy:
 *  ly-record-header (h2 + count + sort radio menu + in-place search) over
 *  ly-record-group day buckets; each row = role=button with a 12px status
 *  dot, 12.5px title (untitled -> italic breathing 新对话), a ly-record-time
 *  that turns invisible on hover while the ⋯ menu fades in (time/… swap
 *  slot), Enter/Space selects. Rename is inline; delete confirms in place. */
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDownUp, Check, Ellipsis, Loader2, Pencil, Search, Trash2, X } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { SessionIdleDot } from "./shelf-icons";
import { exactTime, relativeTime } from "@/lib/relative-time";
import type { ConversationInfo } from "../../contracts";
import { deleteConversation, renameConversation } from "../../pages/chat/api";

// DeepTutor 的日历桶:今天 / 一周内 / 更早(本地日轴计算)

type DayBucket = "today" | "week" | "earlier";

function bucketOf(createdAt: string): DayBucket {
  const date = new Date(createdAt);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (date >= startOfToday) return "today";
  const weekAgo = new Date(startOfToday);
  weekAgo.setDate(weekAgo.getDate() - 7);
  if (date >= weekAgo) return "week";
  return "earlier";
}

const BUCKET_ORDER: DayBucket[] = ["today", "week", "earlier"];

const SORT_KEY = "lore-record-sort";
type SortMode = "latest" | "earliest";

interface HistoryListProps {
  workspaceId: string;
  conversations: ConversationInfo[] | null; // null = 首次加载
  activeId: string | null;
  streaming: boolean;
  onSelect: (id: string) => void;
  onDeleted: (id: string) => void;
  onRenamed: () => void;
}

export default function HistoryList({
  workspaceId,
  conversations,
  activeId,
  streaming,
  onSelect,
  onDeleted,
  onRenamed,
}: HistoryListProps) {
  const { t } = useTranslation();
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [sort, setSort] = useState<SortMode>(
    () => (localStorage.getItem(SORT_KEY) === "earliest" ? "earliest" : "latest"),
  );

  const pickSort = (mode: SortMode) => {
    setSort(mode);
    localStorage.setItem(SORT_KEY, mode);
  };

  const filtered = useMemo(() => {
    const rows = conversations ?? [];
    const needle = query.trim().toLowerCase();
    const matched = needle
      ? rows.filter((row) =>
          (row.title ?? "").toLowerCase().includes(needle) ||
            exactTime(row.created_at).toLowerCase().includes(needle),
        )
      : rows;
    const sorted = [...matched].sort((a, b) =>
      sort === "latest"
        ? new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        : new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
    );
    return sorted;
  }, [conversations, query, sort]);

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

  async function saveRename(id: string) {
    const next = draft.trim();
    setRenamingId(null);
    if (next === (conversations?.find((row) => row.id === id)?.title ?? "")) return;
    try {
      await renameConversation(workspaceId, id, next);
      onRenamed();
    } catch {
      // 失败静默:行保持原标题
    }
  }

  async function handleDelete(id: string) {
    if (!window.confirm(t("sidebar.delete_confirm"))) return;
    try {
      await deleteConversation(workspaceId, id);
      onDeleted(id);
    } catch {
      // 失败静默:行保留
    }
  }

  return (
    <section className="ly-session-section">
      {/* ly-record-header:标题+计数 / 排序+搜索 */}
      <div className="ly-record-header">
        <div className="ly-navigation-heading">
          <h2>
            {t("sidebar.records")}
            <span className="ly-navigation-count">
              {conversations === null ? "…" : conversations.length}
            </span>
          </h2>
          <div className="ly-navigation-actions">
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="ly-nav-icon"
                  aria-label={t("sidebar.sort")}
                  aria-haspopup="menu"
                >
                  <ArrowDownUp size={14} strokeWidth={1.7} />
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom">{t("sidebar.sort")}</TooltipContent>
            </Tooltip>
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
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className={"ly-nav-icon" + (searchOpen ? " is-active" : "")}
                aria-label={t("sidebar.search_conversations")}
                aria-expanded={searchOpen}
                onClick={() => setSearchOpen((open) => !open)}
              >
                <Search size={14} strokeWidth={1.7} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">{t("sidebar.search_conversations")}</TooltipContent>
          </Tooltip>
          </div>
        </div>
      </div>

      {/* 搜索行:在表头下方展开(autofocus;Esc/X 关闭并清空) */}
      {searchOpen && (
        <div className="mt-1 mx-2 flex items-center gap-1 rounded-md border bg-background px-1.5">
          <Search size={13} className="shrink-0 text-muted-foreground" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setQuery("");
                setSearchOpen(false);
              }
            }}
            placeholder={t("sidebar.search_conversations")}
            className="h-6 min-w-0 flex-1 bg-transparent text-xs outline-none"
          />
          <button
            type="button"
            aria-label={t("sidebar.cancel_search")}
            onClick={() => {
              setQuery("");
              setSearchOpen(false);
            }}
            className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {conversations === null ? (
        <div aria-busy="true" className="space-y-1.5 px-2 py-1">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-4 w-3/4 animate-pulse rounded bg-muted/40" />
          ))}
        </div>
      ) : groups.length === 0 ? (
        <div className="px-2 py-2 text-xs text-muted-foreground">
          {query.trim() ? t("sidebar.no_matches") : t("chat.history_empty")}
        </div>
      ) : (
        <div className="py-0.5">
          {groups.map(([bucket, rows]) => (
            <section key={bucket} className="ly-record-group">
              <h2>{t("sidebar." + bucket)}</h2>
              {rows.map((row) => {
                const isActive = row.id === activeId;
                const isLive = isActive && streaming;
                const untitled = !row.title?.trim();
                if (renamingId === row.id) {
                  return (
                    <div key={row.id} className="mx-1 flex items-center gap-1 rounded-md border bg-background px-1.5 py-1">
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
                        className="h-6 min-w-0 flex-1 bg-transparent text-[12.5px] outline-none"
                      />
                      <button
                        type="button"
                        aria-label={t("workspace.create")}
                        onClick={() => void saveRename(row.id)}
                        className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground"
                      >
                        <Check size={14} />
                      </button>
                      <button
                        type="button"
                        aria-label={t("sidebar.cancel_search")}
                        onClick={() => setRenamingId(null)}
                        className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground"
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
                    onClick={() => onSelect(row.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelect(row.id);
                      }
                    }}
                    className={
                      "group/session flex min-w-0 cursor-pointer items-center gap-1.5 rounded-lg py-1.5 pl-1.5 pr-1 transition-colors text-foreground " +
                      (isActive
                        ? "bg-muted font-medium hover:bg-muted"
                        : "hover:bg-background/40")
                    }
                  >
                    {/* 12px 状态标记:流式=蓝点旋转,idle=琥珀圆环 */}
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
                          "min-w-0 flex-1 truncate text-[12.5px] " +
                          (untitled ? "ly-breathing-text italic " : "") +
                          (isActive ? "text-foreground" : "text-foreground/85")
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
                            data-no-drag="true"
                            className="absolute right-0 rounded p-1 opacity-0 transition-opacity hover:bg-muted focus:opacity-100 group-hover/session:opacity-100 data-[state=open]:opacity-100"
                            aria-label={t("sidebar.row_actions")}
                            aria-haspopup="menu"
                          >
                            <Ellipsis size={13} strokeWidth={2} />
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
    </section>
  );
}
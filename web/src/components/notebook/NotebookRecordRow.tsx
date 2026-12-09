/** 单条收藏记录行(参考 NotebookRecordRow 的收起态):kind 图标 + content
 *  摘要 + summary + 相对时间;conversation_id 存在时给「定位原文」按钮,
 *  删除走行内确认(KnowledgePage 原位确认组)。 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Bookmark,
  BookOpen,
  Calculator,
  Check,
  ExternalLink,
  FileQuestion,
  MessageSquare,
  Search,
  Trash2,
  X,
  type LucideIcon,
} from "lucide-react";
import type { NotebookRecordInfo } from "../../contracts";
import { exactTime, relativeTime } from "@/lib/relative-time";

// kind → 图标/标签/色调(参考 favorite-kinds;色值取自 DT folder 调色板)
const KIND_META: Record<string, { labelKey: string; icon: LucideIcon; tone: string }> = {
  chat: { labelKey: "notebook.kind_chat", icon: MessageSquare, tone: "#4f86f7" },
  chat_snippet: { labelKey: "notebook.kind_chat", icon: MessageSquare, tone: "#4f86f7" }, // 聊天页「保存到笔记本」落库的 kind
  research: { labelKey: "notebook.kind_research", icon: Search, tone: "#43b05c" },
  reading: { labelKey: "notebook.kind_reading", icon: BookOpen, tone: "#1fb5a8" },
  question: { labelKey: "notebook.kind_question", icon: FileQuestion, tone: "#f07b3f" },
  solve: { labelKey: "notebook.kind_solve", icon: Calculator, tone: "#8e6cf0" },
};
const FALLBACK_META = { labelKey: "notebook.kind_fallback", icon: Bookmark, tone: "#6b7a90" };

interface Props {
  record: NotebookRecordInfo;
  /** conversation_id 存在时才传:跳 chat 视图并带会话 */
  onLocate?: () => void;
  onDelete: () => Promise<void>;
}

export default function NotebookRecordRow({ record, onLocate, onDelete }: Props) {
  const { t } = useTranslation();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const { labelKey, icon: Icon, tone } = KIND_META[record.kind] ?? FALLBACK_META;

  const destroy = async () => {
    setBusy(true);
    try {
      await onDelete();
    } finally {
      setBusy(false);
    }
  };

  return (
    <article
      className={
        "group/rec flex items-start gap-3 rounded-xl border border-border/65 bg-card p-3.5 transition-colors hover:border-foreground/20 " +
        (busy ? "pointer-events-none opacity-50" : "")
      }
    >
      <span
        aria-hidden
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px]"
        style={{ color: tone, backgroundColor: tone + "21" }} // 13% 透明度 ≈ 参考 dt-fav-kind 的 color-mix
      >
        <Icon size={16} strokeWidth={1.7} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13.5px] font-medium leading-6" title={record.content}>
          {record.content.split("\n", 1)[0] || record.content}
        </p>
        {record.summary && (
          <p className="mt-0.5 line-clamp-2 text-[12.5px] leading-relaxed text-muted-foreground">
            {record.summary}
          </p>
        )}
        <p className="mt-1.5 flex items-center gap-1 text-[11.5px] tabular-nums text-muted-foreground">
          {t(labelKey)}
          <span aria-hidden>·</span>
          <time title={exactTime(record.created_at)}>{relativeTime(record.created_at)}</time>
        </p>
      </div>
      {confirming ? (
        <div className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
          {t("notebook.delete_question")}
          <button
            type="button"
            aria-label={t("notebook.delete")}
            disabled={busy}
            onClick={() => void destroy()}
            className="rounded-md p-1.5 text-destructive transition-colors hover:bg-destructive/10"
          >
            <Check size={14} />
          </button>
          <button
            type="button"
            aria-label={t("notebook.cancel")}
            onClick={() => setConfirming(false)}
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted/55"
          >
            <X size={14} />
          </button>
        </div>
      ) : (
        <div className="flex shrink-0 items-center gap-1">
          {onLocate && (
            <button
              type="button"
              onClick={onLocate}
              className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-[12px] text-foreground transition-colors hover:bg-muted"
            >
              <ExternalLink size={12} /> {t("notebook.locate")}
            </button>
          )}
          <button
            type="button"
            aria-label={t("notebook.delete")}
            onClick={() => setConfirming(true)}
            className="rounded-md p-1.5 text-muted-foreground opacity-0 transition-all hover:bg-muted/55 hover:text-destructive focus-visible:opacity-100 group-hover/rec:opacity-100 [@media(hover:none)]:opacity-100"
          >
            <Trash2 size={14} />
          </button>
        </div>
      )}
    </article>
  );
}

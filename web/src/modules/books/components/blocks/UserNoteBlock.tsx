import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Pencil, StickyNote, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import MarkdownRenderer from "@/widgets/common/MarkdownRenderer";
import type { Block } from "@/utils/book-types";
import Tooltip from "@/core/ui/Tooltip";

export interface UserNoteBlockProps {
  block: Block;
  /** 省略则以只读方式渲染（例如在预览上下文中）。 */
  onSave?: (body: string) => Promise<void> | void;
  /** 以编辑模式启动——在笔记刚插入时使用。 */
  autoEdit?: boolean;
}

/**
 * 读者自己的页边笔记。
 *
 * 之前它渲染了"开始写下你自己的批注"的邀请，却无处可写：
 * 块类型、载荷字段和插入动作都存在，但从未接上任何编辑器。
 */
export default function UserNoteBlock({
  block,
  onSave,
  autoEdit = false,
}: UserNoteBlockProps) {
  const { t } = useTranslation();
  const body = String(block.payload?.body || "");
  const editable = !!onSave;

  const [editing, setEditing] = useState(autoEdit && editable);
  const [draft, setDraft] = useState(body);
  const [saving, setSaving] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // 当块在背后发生变化时重新同步（一次刷新、另一台设备）。
  useEffect(() => {
    if (!editing) setDraft(body);
  }, [body, editing]);

  useEffect(() => {
    if (!editing) return;
    const node = textareaRef.current;
    if (!node) return;
    node.focus();
    node.setSelectionRange(node.value.length, node.value.length);
  }, [editing]);

  const commit = async () => {
    if (!onSave || saving) return;
    setSaving(true);
    try {
      await onSave(draft);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const cancel = () => {
    setDraft(body);
    setEditing(false);
  };

  return (
    <aside className="group/note flex gap-3 border-l-[3px] border-dashed border-[var(--primary)]/50 bg-[var(--primary)]/[0.04] py-2 pl-4 pr-3">
      <StickyNote className="mt-[3px] h-4 w-4 shrink-0 text-[var(--primary)]" />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--primary)]">
            {t("Your note")}
          </div>
          {editable && !editing && (
            <Tooltip label={t("Edit note")}>
              <button
                type="button"
                onClick={() => setEditing(true)}
                aria-label={t("Edit note")}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--muted-foreground)] opacity-0 transition-opacity hover:bg-[var(--background)] hover:text-[var(--foreground)] group-hover/note:opacity-100 focus-visible:opacity-100"
              >
                <Pencil className="h-3 w-3" />
              </button>
            </Tooltip>
          )}
        </div>

        {editing ? (
          <div className="space-y-1.5">
            <textarea
              ref={textareaRef}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  cancel();
                } else if (
                  event.key === "Enter" &&
                  (event.metaKey || event.ctrlKey)
                ) {
                  event.preventDefault();
                  void commit();
                }
              }}
              rows={4}
              placeholder={t("Markdown supported. ⌘/Ctrl + Enter to save.")}
              className="w-full resize-y dt-soft-input rounded-lg bg-[var(--background)] px-2 py-1.5 text-sm text-[var(--foreground)] outline-none placeholder:text-[var(--muted-foreground)]/60"
            />
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={cancel}
                disabled={saving}
                className="inline-flex items-center gap-1 rounded-md bg-[rgb(var(--dt-ink,55_53_47)/0.05)] px-2 py-0.5 transition-colors hover:bg-[rgb(var(--dt-ink,55_53_47)/0.085)] text-[11px] font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)] disabled:opacity-50"
              >
                <X className="h-3 w-3" />
                {t("Cancel")}
              </button>
              <button
                type="button"
                onClick={() => void commit()}
                disabled={saving}
                className="inline-flex items-center gap-1 rounded-md bg-[var(--primary)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-foreground)] hover:opacity-90 disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Check className="h-3 w-3" />
                )}
                {t("Save")}
              </button>
            </div>
          </div>
        ) : body ? (
          <MarkdownRenderer content={body} variant="compact" />
        ) : (
          <button
            type="button"
            onClick={() => editable && setEditing(true)}
            disabled={!editable}
            className="text-left text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)] disabled:cursor-default disabled:hover:text-[var(--muted-foreground)]"
          >
            {editable
              ? t("Empty note — click to start writing your own annotation.")
              : t("Empty note.")}
          </button>
        )}
      </div>
    </aside>
  );
}

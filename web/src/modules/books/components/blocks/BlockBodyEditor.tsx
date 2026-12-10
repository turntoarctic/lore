import { useEffect, useRef, useState } from "react";
import { Check, Loader2, X } from "lucide-react";
import { useTranslation } from "react-i18next";

export interface BlockBodyEditorProps {
  initialValue: string;
  onSave: (value: string) => Promise<void> | void;
  onCancel: () => void;
}

/**
 * 单个块的内联正文编辑器。
 *
 * 刻意保持朴素。修正一个错误的句子应该像修改一份文档，
 * 而不是操作一个 CMS——任何比润色更宏大的事情都属于 Co-Writer，
 * 而不是阅读器。
 */
export default function BlockBodyEditor({
  initialValue,
  onSave,
  onCancel,
}: BlockBodyEditorProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(initialValue);
  const [saving, setSaving] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const node = textareaRef.current;
    if (!node) return;
    node.focus();
    node.setSelectionRange(node.value.length, node.value.length);
    // 自动增高以适应内容，使一个长章节不会以四行高的槽位打开。
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, 640)}px`;
  }, []);

  const commit = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await onSave(draft);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2 rounded-xl border border-[var(--primary)]/40 bg-[var(--card)] p-2">
      <textarea
        ref={textareaRef}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onCancel();
          } else if (
            event.key === "Enter" &&
            (event.metaKey || event.ctrlKey)
          ) {
            event.preventDefault();
            void commit();
          }
        }}
        className="w-full resize-y dt-soft-input rounded-lg bg-[var(--background)] px-3 py-2 font-mono text-[13px] leading-relaxed text-[var(--foreground)] outline-none"
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-[var(--muted-foreground)]">
          {t("Markdown supported. ⌘/Ctrl + Enter to save, Esc to cancel.")}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="inline-flex items-center gap-1 rounded-md bg-[rgb(var(--dt-ink,55_53_47)/0.05)] px-2 py-1 transition-colors hover:bg-[rgb(var(--dt-ink,55_53_47)/0.085)] text-[11px] font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)] disabled:opacity-50"
          >
            <X className="h-3 w-3" />
            {t("Cancel")}
          </button>
          <button
            type="button"
            onClick={() => void commit()}
            disabled={saving}
            className="inline-flex items-center gap-1 rounded-md bg-[var(--primary)] px-2.5 py-1 text-[11px] font-medium text-[var(--primary-foreground)] hover:opacity-90 disabled:opacity-50"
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
    </div>
  );
}

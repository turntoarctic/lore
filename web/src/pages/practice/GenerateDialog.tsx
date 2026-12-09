/** 从知识库选文档生成题目:文档单选 + 数量 → POST generate。
 *  生成失败(含未配 LLM key 的 502)在框内出真实错误横幅;成功把新题回交页面。 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import type { DocumentInfo, QuestionInfo } from "../../contracts";
import { listDocuments } from "../knowledge/api";
import { generateQuestions } from "./api";

export default function GenerateDialog({
  workspaceId,
  onClose,
  onGenerated,
}: {
  workspaceId: string;
  onClose: () => void;
  onGenerated: (items: QuestionInfo[]) => void;
}) {
  const { t } = useTranslation();
  const [docs, setDocs] = useState<DocumentInfo[] | null>(null);
  const [docId, setDocId] = useState("");
  const [count, setCount] = useState(5);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    listDocuments(workspaceId)
      .then((items) => {
        if (!active) return;
        setDocs(items);
        if (items.length > 0) setDocId(items[0].id);
      })
      .catch((err) => {
        if (active) {
          setDocs([]);
          setError(err instanceof Error ? err.message : String(err));
        }
      });
    return () => {
      active = false;
    };
  }, [workspaceId]);

  const generate = async () => {
    if (busy || !docId) return;
    setBusy(true);
    setError("");
    try {
      const items = await generateQuestions(workspaceId, { doc_id: docId, count });
      onGenerated(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-[12vh]"
      onClick={busy ? undefined : onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("practice.generate_title")}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !busy) onClose();
        }}
        className="w-full max-w-md overflow-hidden rounded-xl border bg-background shadow-lg"
      >
        <div className="border-b px-4 py-3 text-sm font-semibold">
          {t("practice.generate_title")}
        </div>
        <div className="max-h-[60vh] overflow-y-auto p-4">
          {error && (
            <div role="alert" className="mb-3 rounded-lg bg-destructive/5 p-3 text-sm text-destructive">
              {error}
            </div>
          )}
          {docs === null ? (
            <p role="status" className="py-4 text-sm text-muted-foreground">
              {t("practice.loading")}
            </p>
          ) : docs.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">{t("practice.generate_empty")}</p>
          ) : (
            <>
              <fieldset className="grid gap-1.5">
                <legend className="mb-1.5 text-xs font-medium text-muted-foreground">
                  {t("practice.doc_select")}
                </legend>
                {docs.map((doc) => (
                  <label
                    key={doc.id}
                    className={
                      "flex cursor-pointer items-center gap-2.5 rounded-lg border p-2.5 text-sm " +
                      (docId === doc.id
                        ? "border-primary bg-primary/5"
                        : "border-border hover:bg-muted/40")
                    }
                  >
                    <input
                      type="radio"
                      name="practice-doc"
                      checked={docId === doc.id}
                      onChange={() => setDocId(doc.id)}
                      disabled={busy}
                      className="accent-primary"
                    />
                    <span className="min-w-0 flex-1 truncate">{doc.filename}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {t("knowledge.chunks", { count: doc.chunk_count })}
                    </span>
                  </label>
                ))}
              </fieldset>
              <label className="mt-4 flex items-center gap-3 text-sm">
                {t("practice.generate_count")}
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={count}
                  onChange={(e) =>
                    setCount(Math.max(1, Math.min(10, Number(e.target.value) || 1)))
                  }
                  disabled={busy}
                  className="h-9 w-20 rounded-lg border border-border bg-background px-2.5 text-sm outline-none focus:border-ring"
                />
              </label>
            </>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-muted disabled:opacity-50"
          >
            {t("practice.cancel")}
          </button>
          <button
            type="button"
            onClick={() => void generate()}
            disabled={busy || !docId}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-60"
          >
            {busy && <Loader2 size={13} className="animate-spin" />}
            {busy ? t("practice.generating") : t("practice.generate_go")}
          </button>
        </div>
      </div>
    </div>
  );
}

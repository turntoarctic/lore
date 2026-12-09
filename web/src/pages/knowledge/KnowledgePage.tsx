/** Knowledge workspace, laid out after DeepTutor's KnowledgeHome/KbFilesTab:
 *  page header w/ top-right primary action, dashed dropzone (dragenter depth
 *  counting + invalid detection + selection summary card), document card
 *  grid with hover actions and in-place delete confirm. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  FileText,
  Files,
  Loader2,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { FeaturePage, PageHeader } from "@/components/layout/feature-page";
import { deleteDocument, listDocuments, uploadDocument } from "./api";
import { relativeTime } from "@/lib/relative-time";
import type { DocumentInfo } from "../../contracts";

interface PickedFile {
  file: File;
  valid: boolean;
}

function mergePicked(existing: PickedFile[], incoming: File[]): PickedFile[] {
  // 合并去重(名字+大小+最后修改时间),像 DeepTutor 的 mergeSelectedFiles
  const seen = new Set(existing.map((row) => row.file.name + ":" + row.file.size + ":" + row.file.lastModified));
  const merged = [...existing];
  for (const file of incoming) {
    const key = file.name + ":" + file.size + ":" + file.lastModified;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push({ file, valid: file.size > 0 });
  }
  return merged;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

export default function KnowledgePage({ workspaceId }: { workspaceId: string }) {
  const { t, i18n } = useTranslation();
  const [docs, setDocs] = useState<DocumentInfo[] | null>(null); // null = 首次加载
  const [picked, setPicked] = useState<PickedFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [dragDepth, setDragDepth] = useState(0);
  const [dragInvalid, setDragInvalid] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragCounter = useRef(0);

  const refresh = useCallback(async () => {
    try {
      setDocs(await listDocuments(workspaceId));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [workspaceId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const totalPickedSize = useMemo(
    () => picked.reduce((sum, row) => sum + row.file.size, 0),
    [picked],
  );
  const invalidCount = useMemo(() => picked.filter((row) => !row.valid).length, [picked]);

  async function upload() {
    const valid = picked.filter((row) => row.valid);
    if (valid.length === 0 || uploading) return;
    setUploading(true);
    setError(null);
    try {
      for (const row of valid) {
        await uploadDocument(workspaceId, row.file);
      }
      setPicked([]);
      if (fileInputRef.current) fileInputRef.current.value = "";
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setUploading(false);
    }
  }

  async function confirmDelete(id: string) {
    setDeletingId(null);
    setError(null);
    try {
      await deleteDocument(workspaceId, id);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  // 拖拽:dragenter/leave 用深度计数防子元素抖动;含文件才响应
  const onDragEnter = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    dragCounter.current += 1;
    setDragDepth(1);
    const files = Array.from(e.dataTransfer.items)
      .filter((item) => item.kind === "file")
      .map((item) => item.type);
    setDragInvalid(files.length > 0 && files.every((type) => !type));
  };
  const onDragLeave = () => {
    dragCounter.current = Math.max(0, dragCounter.current - 1);
    if (dragCounter.current === 0) {
      setDragDepth(0);
      setDragInvalid(false);
    }
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    dragCounter.current = 0;
    setDragDepth(0);
    setDragInvalid(false);
    setPicked((prev) => mergePicked(prev, Array.from(e.dataTransfer.files)));
  };

  const filtered = useMemo(() => {
    const rows = docs ?? [];
    const needle = query.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((row) => row.filename.toLowerCase().includes(needle));
  }, [docs, query]);

  const dropTitle =
    dragDepth > 0
      ? dragInvalid
        ? t("knowledge.drop_invalid")
        : t("knowledge.drop_active")
      : picked.length > 0
        ? t("knowledge.files_ready", { count: picked.length })
        : t("knowledge.dropzone_title");
  const dropSubtitle =
    dragDepth > 0
      ? t("knowledge.drop_count", { count: picked.length })
      : picked.length > 0
        ? formatSize(totalPickedSize)
        : t("knowledge.dropzone_subtitle");

  return (
    <FeaturePage>
      <PageHeader
        icon={Files}
        title={t("knowledge.title")}
        description={t("knowledge.description")}
        meta={docs ? t("knowledge.doc_count", { count: docs.length }) : undefined}
        action={
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="ly-page-action inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-[12.5px] font-medium leading-[18px] text-primary-foreground transition-colors hover:opacity-90 disabled:opacity-60"
          >
            {uploading ? <Loader2 size={14} className="animate-spin" /> : <Files size={14} />}
            {t("knowledge.upload")}
          </button>
        }
      />

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-destructive px-3 py-2 text-sm text-destructive"
          >
            <span className="min-w-0 truncate">{error}</span>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => void refresh()}
                className="rounded-md px-2 py-0.5 text-xs underline-offset-2 hover:underline"
              >
                {t("knowledge.retry")}
              </button>
              <button
                type="button"
                aria-label={t("palette.close")}
                onClick={() => setError(null)}
                className="rounded-md p-1 hover:bg-muted/55"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        {/* Dropzone:虚线主按钮 + 拖拽态 */}
        <div
          onDragEnter={onDragEnter}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("Files")) {
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
            }
          }}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
          className="mt-5"
        >
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className={
              "flex w-full flex-col items-center gap-1.5 rounded-2xl border-2 border-dashed px-5 py-7 transition-colors " +
              (dragDepth > 0
                ? dragInvalid
                  ? "border-amber-500/60 bg-amber-500/10"
                  : "border-primary/60 bg-primary/10"
                : "border-border hover:border-foreground/25 hover:bg-muted/40")
            }
          >
            {uploading ? <Loader2 size={20} className="animate-spin" /> : <FileText size={20} strokeWidth={1.7} />}
            <span className="text-[13px] font-medium">{dropTitle}</span>
            <span className="text-[11px] text-muted-foreground">{dropSubtitle}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              setPicked((prev) => mergePicked(prev, Array.from(e.target.files ?? [])));
              e.target.value = ""; // 允许再次选同一文件
            }}
          />
        </div>

        {/* 选择摘要卡 */}
        {picked.length > 0 && (
          <div
            className={
              "mt-4 rounded-2xl border p-4 " +
              (invalidCount > 0 ? "border-amber-500/40 bg-amber-500/5" : "border-emerald-500/30 bg-emerald-500/5")
            }
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                {invalidCount > 0 ? (
                  <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-500" />
                ) : (
                  <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-500" />
                )}
                <div>
                  <div className="text-sm font-medium">
                    {invalidCount > 0
                      ? t("knowledge.files_partial", { ready: picked.length - invalidCount, invalid: invalidCount })
                      : t("knowledge.files_ready", { count: picked.length })}
                  </div>
                  <div className="text-[11px] text-muted-foreground">{formatSize(totalPickedSize)}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPicked([]);
                  if (fileInputRef.current) fileInputRef.current.value = "";
                }}
                className="shrink-0 rounded-md px-2 py-1 text-xs text-muted-foreground underline-offset-2 hover:underline"
              >
                {t("knowledge.clear_selection")}
              </button>
            </div>
            <div className="mt-2 max-h-48 space-y-1 overflow-y-auto">
              {picked.map((row, index) => (
                <div key={row.file.name + index} className="flex items-center gap-2 rounded-lg px-1.5 py-1 text-sm">
                  <FileText size={14} className="shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{row.file.name}</span>
                  <span className="shrink-0 text-[11px] text-muted-foreground">{formatSize(row.file.size)}</span>
                  <span
                    className={
                      "shrink-0 rounded-full px-1.5 py-0.5 text-[10px] " +
                      row.valid ? "bg-muted text-muted-foreground" : "bg-amber-500/15 text-amber-600"
                    }
                  >
                    {row.valid ? t("knowledge.supported") : t("knowledge.needs_attention")}
                  </span>
                  <button
                    type="button"
                    aria-label={t("knowledge.remove_file")}
                    onClick={() => setPicked((prev) => prev.filter((_, i) => i !== index))}
                    className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground"
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
            </div>
            <div className="mt-3 flex justify-end">
              <Button
                onClick={() => void upload()}
                disabled={uploading || picked.filter((row) => row.valid).length === 0}
                className="gap-1.5"
              >
                {uploading && <Loader2 size={14} className="animate-spin" />}
                {uploading ? t("knowledge.processing") : t("knowledge.upload")}
              </Button>
            </div>
          </div>
        )}

        {/* 小节头:大写小标题 + 计数 + 搜索(>6 个才出) */}
        <div className="mt-6 flex items-center gap-2">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {t("knowledge.section_documents")}
          </h2>
          <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
            {docs?.length ?? "…"}
          </span>
          <div className="ml-auto">
            {(docs?.length ?? 0) > 6 ? (
              searchOpen ? (
                <div className="flex items-center gap-1 rounded-md border bg-background px-1.5">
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
                    placeholder={t("knowledge.search_documents")}
                    className="h-7 w-48 bg-transparent text-[12px] outline-none"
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
              ) : (
                <button
                  type="button"
                  aria-label={t("knowledge.search_documents")}
                  onClick={() => setSearchOpen(true)}
                  className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted/55 hover:text-foreground"
                >
                  <Search size={14} strokeWidth={1.7} />
                </button>
              )
            ) : null}
          </div>
        </div>

        {/* 三态:空 / 无匹配 / 卡片网格 */}
        {docs === null ? (
          <div aria-busy="true" className="mt-3 space-y-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 animate-pulse rounded-xl bg-muted/40" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="mt-3 flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-5 py-10 text-center">
            <Files size={22} className="text-muted-foreground/60" />
            <div className="text-sm font-medium">
              {query.trim() ? t("knowledge.no_matches") : t("knowledge.empty")}
            </div>
            {!query.trim() && <p className="text-xs text-muted-foreground">{t("knowledge.empty_hint")}</p>}
          </div>
        ) : (
          <div className={"ly-page-grid ly-page-grid-2 mt-3"}>
            {filtered.map((doc) => (
              <div
                key={doc.id}
                className="group/doc rounded-2xl border p-3.5 transition-colors hover:border-foreground/20"
              >
                <div className="flex items-start gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border bg-background">
                    <FileText size={15} strokeWidth={1.6} className="text-muted-foreground" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        aria-hidden
                        className={
                          "h-2 w-2 shrink-0 rounded-full " +
                          (doc.chunk_count > 0 ? "bg-emerald-500" : "bg-amber-500 animate-pulse")
                        }
                      />
                      <span className="min-w-0 truncate text-sm font-medium" title={doc.filename}>
                        {doc.filename}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                      <span className="rounded-full border px-1.5 py-0.5">
                        {t("knowledge.chunks", { count: doc.chunk_count })}
                      </span>
                      <span title={new Date(doc.created_at).toLocaleString(i18n.language)}>
                        {relativeTime(doc.created_at)}
                      </span>
                    </div>
                  </div>
                  {/* 行内删除确认(DeepTutor 原位确认组) */}
                  {deletingId === doc.id ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <span className="text-xs text-muted-foreground">{t("knowledge.delete_question")}</span>
                      <button
                        type="button"
                        aria-label={t("knowledge.delete")}
                        onClick={() => void confirmDelete(doc.id)}
                        className="rounded-md p-1.5 text-destructive transition-colors hover:bg-destructive/10"
                      >
                        <Check size={14} />
                      </button>
                      <button
                        type="button"
                        aria-label={t("knowledge.cancel")}
                        onClick={() => setDeletingId(null)}
                        className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted/55"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      aria-label={t("knowledge.delete")}
                      onClick={() => setDeletingId(doc.id)}
                      className="shrink-0 rounded-md p-1.5 text-muted-foreground opacity-0 transition-all hover:bg-muted/55 hover:text-destructive group-hover/doc:opacity-100 focus-visible:opacity-100"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
    </FeaturePage>
  );
}
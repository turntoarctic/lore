import Tooltip from "@/core/ui/Tooltip";
import lazyComponent from "@/router/lazy-component";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Check,
  Copy,
  Download,
  FileText,
  Loader2,
  Maximize2,
  Minimize2,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { apiUrl } from "@/utils/api";
import { docIconFor, formatBytes } from "@/utils/doc-attachments";
import {
  previewKindFor,
  resolveSourceUrl,
  type FilePreviewSource,
} from "@/widgets/chat/preview/previewerFor";

// 全尺寸加载占位符。关键在于，为每个 lazyComponent() 单独指定 `loading`
// 可以把 chunk 加载的挂起限制在预览面板*内部*。否则挂起会向上冒泡到
// 包裹整页的路由级 <Suspense>，导致首次预览/切换文件类型时整个页面
// 都闪现为加载动画。
const PreviewLoading = () => (
  <div className="flex h-full w-full items-center justify-center bg-[var(--background)]">
    <Loader2 className="h-4 w-4 animate-spin text-[var(--muted-foreground)]" />
  </div>
);

// 复用聊天中的渲染器 —— 给定 (url, filename) 它们是纯展示组件，
// 不携带任何聊天特有的状态。
const PdfPreview = lazyComponent(
  () => import("@/widgets/chat/preview/previewers/PdfPreview"),
  { loading: PreviewLoading, ssr: false },
);
const ImagePreview = lazyComponent(
  () => import("@/widgets/chat/preview/previewers/ImagePreview"),
  { loading: PreviewLoading, ssr: false },
);
const VideoPreview = lazyComponent(
  () => import("@/widgets/chat/preview/previewers/VideoPreview"),
  { loading: PreviewLoading, ssr: false },
);
const SvgPreview = lazyComponent(
  () => import("@/widgets/chat/preview/previewers/SvgPreview"),
  { loading: PreviewLoading, ssr: false },
);
const MarkdownPreview = lazyComponent(
  () => import("@/widgets/chat/preview/previewers/MarkdownPreview"),
  { loading: PreviewLoading, ssr: false },
);
const TextPreview = lazyComponent(
  () => import("@/widgets/chat/preview/previewers/TextPreview"),
  { loading: PreviewLoading, ssr: false },
);
const DocxPreview = lazyComponent(
  () => import("@/widgets/chat/preview/previewers/DocxPreview"),
  { loading: PreviewLoading, ssr: false },
);
const XlsxPreview = lazyComponent(
  () => import("@/widgets/chat/preview/previewers/XlsxPreview"),
  { loading: PreviewLoading, ssr: false },
);
const OfficePdfPreview = lazyComponent(
  () => import("@/widgets/chat/preview/previewers/OfficePdfPreview"),
  { loading: PreviewLoading, ssr: false },
);
const OfficeTextPreview = lazyComponent(
  () => import("@/widgets/chat/preview/previewers/OfficeTextPreview"),
  { loading: PreviewLoading, ssr: false },
);
const FallbackPreview = lazyComponent(
  () => import("@/widgets/chat/preview/previewers/FallbackPreview"),
  { loading: PreviewLoading, ssr: false },
);

interface KbFilePreviewProps {
  source: FilePreviewSource | null;
  /**
   * 渲染在面包屑 / 标题右侧的可选插槽 —— 用于在预览头部内联展示元信息
   * （如文件数、修改日期）。因为本组件是主从布局的右面板，其上方没有
   * 独立的头部。
   */
  metaSuffix?: React.ReactNode;
  /** 文件列表当前的折叠状态。提供该值时，预览头部会显示切换按钮，
   *  让用户无需去够文件列表自身的切换按钮即可获得更宽的空间。 */
  fileListCollapsed?: boolean;
  onToggleFileList?: () => void;
}

/**
 * 适配 /knowledge 主从布局的内联文件预览面板。
 *
 * 与聊天的滑入式抽屉不同，这只是一个文档流内的面板 —— 顶部是头部
 * （文件名 + 操作），下方是主体（渲染器）。它不拥有动画计时器，也不
 * 使用 portal；由父组件决定如何以及何时挂载。这样能让视觉语言与知识
 * 界面的其余部分（标签页、侧边栏、普通面板）保持一致，而不是引入一个
 * 与页面既有主从结构相冲突的抽屉外壳。
 */
export default function KbFilePreview({
  source,
  metaSuffix,
  fileListCollapsed,
  onToggleFileList,
}: KbFilePreviewProps) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  // 主从布局限制了内联面板的高度；全屏模式让较高的 PDF 占满整个窗口，
  // 不必一次只读半页。
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fullscreen]);

  const previewUrl = useMemo(
    () => (source ? resolveSourceUrl(source, apiUrl) : null),
    [source],
  );
  const extractedTextUrl = useMemo(() => {
    if (!source?.extractedTextUrl) return null;
    return source.extractedTextUrl.startsWith("http")
      ? source.extractedTextUrl
      : apiUrl(source.extractedTextUrl);
  }, [source]);
  const kind = useMemo(
    () => (source ? previewKindFor(source) : null),
    [source],
  );

  if (!source) {
    return (
      <div className="flex h-full flex-col">
        {onToggleFileList && (
          <div className="flex items-center justify-end border-b border-[var(--border)] bg-[var(--card)]/40 px-3 py-1.5">
            <Tooltip label={
                fileListCollapsed ? t("Show file list") : t("Hide file list")
              } side="top">
              <button
                type="button"
                onClick={onToggleFileList}
                aria-label={
                  fileListCollapsed ? t("Show file list") : t("Hide file list")
                }
                className="flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted-foreground)] transition-colors hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
              >
                {fileListCollapsed ? (
                  <PanelLeftOpen size={13} strokeWidth={1.7} />
                ) : (
                  <PanelLeftClose size={13} strokeWidth={1.7} />
                )}
              </button>
            </Tooltip>
          </div>
        )}
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--muted)] text-[var(--muted-foreground)]">
            <FileText className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[13px] font-medium text-[var(--foreground)]">
              {t("Select a file to preview")}
            </div>
            <p className="mt-1 max-w-xs text-[12px] leading-relaxed text-[var(--muted-foreground)]">
              {t(
                "Pick any document from the list on the left to view it here without leaving the knowledge base.",
              )}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const spec = docIconFor(source.filename);
  const HeaderIcon = spec.Icon;
  const sizeLabel = source.size ? formatBytes(source.size) : "";

  const handleCopy = async () => {
    if (!previewUrl) return;
    try {
      await navigator.clipboard.writeText(previewUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // 剪贴板被拒绝；忽略
    }
  };

  return (
    <div
      className={
        fullscreen
          ? "fixed inset-0 z-50 flex min-h-0 flex-col bg-[var(--background)]"
          : "mx-auto flex h-full w-full min-h-0 max-w-5xl flex-col"
      }
    >
      {/* 头部 */}
      <div className="flex items-center gap-2 border-b border-[var(--border)] bg-[var(--card)]/80 px-3 py-2">
        {onToggleFileList && !fullscreen && (
          <Tooltip label={
              fileListCollapsed ? t("Show file list") : t("Hide file list")
            } side="top">
            <button
              type="button"
              onClick={onToggleFileList}
              aria-label={
                fileListCollapsed ? t("Show file list") : t("Hide file list")
              }
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--muted-foreground)] transition-colors hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
            >
              {fileListCollapsed ? (
                <PanelLeftOpen size={13} strokeWidth={1.7} />
              ) : (
                <PanelLeftClose size={13} strokeWidth={1.7} />
              )}
            </button>
          </Tooltip>
        )}
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[var(--muted)]/60">
          <HeaderIcon size={15} strokeWidth={1.6} className={spec.tint} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-medium text-[var(--foreground)]">
            {source.filename}
          </div>
          <div className="truncate text-[12px] uppercase tracking-wide text-[var(--muted-foreground)]">
            {sizeLabel ? `${spec.label} · ${sizeLabel}` : spec.label}
          </div>
        </div>

        {metaSuffix && (
          <div className="shrink-0 text-[12px] text-[var(--muted-foreground)]">
            {metaSuffix}
          </div>
        )}

        <Tooltip label={fullscreen ? t("Exit fullscreen") : t("Fullscreen")} side="top">
          <button
            type="button"
            onClick={() => setFullscreen((value) => !value)}
            aria-label={fullscreen ? t("Exit fullscreen") : t("Fullscreen")}
            className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted-foreground)] transition-colors hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
          >
            {fullscreen ? (
              <Minimize2 size={13} strokeWidth={1.7} />
            ) : (
              <Maximize2 size={13} strokeWidth={1.7} />
            )}
          </button>
        </Tooltip>

        {previewUrl && (
          <>
            <Tooltip label={t("Download")} side="top">
              <a
                href={previewUrl}
                download={source.filename}
                aria-label={t("Download")}
                className="flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted-foreground)] transition-colors hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
              >
                <Download size={13} strokeWidth={1.7} />
              </a>
            </Tooltip>
            <Tooltip label={t("Copy link")} side="top">
              <button
                type="button"
                onClick={() => void handleCopy()}
                aria-label={t("Copy link")}
                className="flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted-foreground)] transition-colors hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
              >
                {copied ? (
                  <Check
                    size={13}
                    strokeWidth={1.7}
                    className="text-emerald-500"
                  />
                ) : (
                  <Copy size={13} strokeWidth={1.7} />
                )}
              </button>
            </Tooltip>
          </>
        )}
      </div>

      {/* 主体 */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {!previewUrl ? (
          <FallbackPreview
            filename={source.filename}
            url={null}
            reason="legacy"
          />
        ) : kind === "office-text" ? (
          <OfficePdfPreview
            url={previewUrl}
            filename={source.filename}
            fallback={
              <OfficeTextPreview
                filename={source.filename}
                extractedText={source.extractedText}
                extractedTextUrl={extractedTextUrl}
                url={previewUrl}
              />
            }
          />
        ) : kind === "pdf" ? (
          <PdfPreview url={previewUrl} filename={source.filename} />
        ) : kind === "docx" ? (
          <OfficePdfPreview
            url={previewUrl}
            filename={source.filename}
            fallback={<DocxPreview url={previewUrl} />}
          />
        ) : kind === "xlsx" ? (
          <OfficePdfPreview
            url={previewUrl}
            filename={source.filename}
            fallback={<XlsxPreview url={previewUrl} />}
          />
        ) : kind === "image" ? (
          <ImagePreview url={previewUrl} filename={source.filename} />
        ) : kind === "video" ? (
          <VideoPreview url={previewUrl} filename={source.filename} />
        ) : kind === "svg" ? (
          <SvgPreview url={previewUrl} filename={source.filename} />
        ) : kind === "markdown" ? (
          <div className="h-full overflow-y-auto">
            <MarkdownPreview url={previewUrl} />
          </div>
        ) : kind === "code" || kind === "text" ? (
          <div className="h-full overflow-y-auto">
            <TextPreview url={previewUrl} filename={source.filename} />
          </div>
        ) : (
          <FallbackPreview filename={source.filename} url={previewUrl} />
        )}
      </div>
    </div>
  );
}

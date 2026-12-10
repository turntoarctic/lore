import {
  type MouseEvent as ReactMouseEvent,
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { isEditableTarget } from "@/utils/shortcuts";
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import RichMarkdownRenderer from "@/widgets/common/RichMarkdownRenderer";
import type { AnnotationItem, UnitKind } from "@/utils/reading-api";
import {
  getMaterialMedia,
  getUnitText,
  materialMediaUrl,
  type MaterialMediaItem,
} from "@/utils/reading-api";
import {
  DEFAULT_FONT_SIZE,
  DEFAULT_LINE_WIDTH,
  DEFAULT_READER_DISPLAY_PREFERENCES,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  loadReaderDisplayPreferences,
  readerDisplayShortcut,
  saveReaderDisplayPreferences,
  type EpubSpreadMode,
  type ReaderDisplayPreferences,
  type ReaderTheme,
} from "@/utils/reading-display-preferences";
import {
  activeReaderHeading,
  extractReaderHeadings,
  readerLinesWithHeadings,
  type ReaderHeading,
} from "@/utils/reading-outline";
import { cleanQuote } from "@/utils/reading-selection";
import {
  imageMarkerNames,
  MarkdownLine,
} from "@/utils/reading-inline-markdown";
import { collectLightboxImages } from "@/utils/reading-images";
import { toRecogitoTextAnnotation } from "@/utils/reading-w3c-annotations";
import type { JumpRequest, SelectionPayload } from "./PdfDocumentView";
import { PreferenceButton, ReaderDisplayControls } from "./ReaderDisplayControls";
import lazyComponent from "@/router/lazy-component";

import type { LightboxImage } from "./ReaderImageLightbox";

const ReaderImageLightbox = lazyComponent(
  () => import("./ReaderImageLightbox").then((module) => module.ReaderImageLightbox),
  { ssr: false },
);

const COLOR_INK: Record<string, string> = {
  yellow: "250 220 90",
  green: "140 219 148",
  blue: "122 192 250",
  pink: "250 161 199",
  purple: "199 174 250",
};

export interface TextUnitViewProps {
  materialId: string;
  unit: UnitKind;
  unitCount: number;
  contentFormat?: "plain_text" | "web_markdown";
  sourceType?: string;
  annotations: AnnotationItem[];
  jump: JumpRequest | null;
  highlightedAnnotationId?: string | null;
  onSelection: (payload: SelectionPayload | null) => void;
  onAnnotationClick?: (annotation: AnnotationItem) => void;
  onVisibleLocatorChange?: (locator: number) => void;
  onHeadingsChange?: (headings: ReaderHeading[]) => void;
  onActiveHeadingChange?: (headingId: string | null) => void;
  headingJump?: { id: string; nonce: number } | null;
}

/**
 * 针对没有忠实原始视图的资料的逐单元阅读器。
 *
 * EPUB、DOCX、幻灯片和纯文本从提取的文本读取，因此没有可叠加的页面图像。
 * 高亮因此锚定于*引文*而非几何位置：文本随面板重排，
 * 存储的矩形会偏离其文字。在这里做的选择以无矩形的形式保存，
 * Markdown 导出消费的正是这种格式。
 */
export function TextUnitView({
  materialId,
  unit,
  unitCount,
  contentFormat = "plain_text",
  sourceType,
  annotations,
  jump,
  highlightedAnnotationId,
  onSelection,
  onAnnotationClick,
  onVisibleLocatorChange,
  onHeadingsChange,
  onActiveHeadingChange,
  headingJump,
}: TextUnitViewProps) {
  const { t } = useTranslation();
  const readerRootRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const articleRef = useRef<HTMLElement | null>(null);
  const textSelectorToolsRef = useRef<{
    rangeToSelector: (
      range: Range,
      container: HTMLElement,
    ) => { quote: string; start: number; end: number };
    getQuoteContext: (
      range: Range,
      container: HTMLElement,
    ) => { prefix: string; suffix: string };
  } | null>(null);
  const [locator, setLocator] = useState(1);
  const [text, setText] = useState("");
  const [media, setMedia] = useState<MaterialMediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fontSize, setFontSize] = useState(DEFAULT_FONT_SIZE);
  const [lineWidth, setLineWidth] = useState(DEFAULT_LINE_WIDTH);
  const [serif, setSerif] = useState(true);
  const [readerTheme, setReaderTheme] = useState<ReaderTheme>("auto");
  const [spreadMode, setSpreadMode] = useState<EpubSpreadMode>("none");
  const isWebMarkdown = contentFormat === "web_markdown";
  const [lightbox, setLightbox] = useState<{
    images: LightboxImage[];
    index: number;
  } | null>(null);

  /**
   * 一个捕获阶段处理器覆盖文章可能包含的每一张图片：
   * 提取媒体的图、内联图片标记和 Markdown 图片。
   * 分别修补三条渲染路径总会漏掉下一条。
   */
  const openImageFromClick = useCallback((event: ReactMouseEvent) => {
    // 结束在图片上的拖动是一次选择，不是"打开它"。
    if ((window.getSelection()?.toString() ?? "").trim()) return;
    const target = event.target as Element | null;
    // React portal 的事件沿 React 树而非 DOM 树冒泡，因此查看器内部的点击
    // 会像页面上的点击一样到达这里。响应它会从页面重建列表并重置索引
    // ——存在重复图片时计数器从 3/3 跳到 1/3——随后的 `preventDefault`
    // 又压制了查看器自身的点击处理。
    const scope = containerRef.current ?? articleRef.current;
    if (scope && target && !scope.contains(target)) return;
    const image = target?.closest("img") as HTMLImageElement | null;
    // 链接内的图片仍属于该链接。
    if (!image || image.closest("a[href]")) return;
    const src = image.currentSrc || image.getAttribute("src") || "";
    if (!src) return;
    event.preventDefault();
    // 本单元的每一张图片，按阅读顺序排列，查看器借此在图片间切换。
    // 基于 DOM 而非 `media` 构建：三条渲染路径（提取媒体、内联标记、
    // Markdown）都把图片放到这里，只有 DOM 知道页面上实际有什么。
    // 用容器而非文章：后备图片条渲染在 `</article>` 之后，
    // 以文章为范围恰恰会漏掉本阅读器最常见的那些图片。
    setLightbox(collectLightboxImages(scope, image));
  }, []);
  // 泛黄与夜间模式是整面纸张：在其上再画一张纸
  // 会在第一张里出现另一个颜色的第二页。
  const paperSheet = readerTheme === "auto";

  useEffect(() => {
    const value = loadReaderDisplayPreferences();
    setFontSize(value.fontSize);
    setLineWidth(value.lineWidth);
    setSerif(value.serif);
    setReaderTheme(value.readerTheme);
    setSpreadMode(value.spreadMode);
  }, []);

  const updatePreferences = useCallback(
    (
      next: Partial<ReaderDisplayPreferences>,
    ) => {
      const merged = { fontSize, lineWidth, serif, readerTheme, spreadMode, ...next };
      setFontSize(merged.fontSize);
      setLineWidth(merged.lineWidth);
      setSerif(merged.serif);
      setReaderTheme(merged.readerTheme);
      setSpreadMode(merged.spreadMode);
      saveReaderDisplayPreferences(merged);
    },
    [fontSize, lineWidth, readerTheme, serif, spreadMode],
  );

  const changeFontSize = useCallback(
    (next: number) => {
      updatePreferences({
        fontSize: Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, next)),
      });
    },
    [updatePreferences],
  );

  const resetPreferences = useCallback(() => {
    updatePreferences(DEFAULT_READER_DISPLAY_PREFERENCES);
  }, [updatePreferences]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const root = readerRootRef.current;
      const action = readerDisplayShortcut({
        key: event.key,
        modifier: event.metaKey || event.ctrlKey,
        readerHovered: root?.matches(":hover") ?? false,
        readerFocused: Boolean(root && root.contains(document.activeElement)),
        editableTarget: isEditableTarget(event.target),
      });
      if (!action) return;
      event.preventDefault();
      if (action === "increase") changeFontSize(fontSize + 1);
      if (action === "decrease") changeFontSize(fontSize - 1);
      if (action === "reset") resetPreferences();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [changeFontSize, fontSize, resetPreferences]);
  const headingsChangeRef = useRef(onHeadingsChange);
  const activeHeadingChangeRef = useRef(onActiveHeadingChange);

  useEffect(() => {
    headingsChangeRef.current = onHeadingsChange;
    activeHeadingChangeRef.current = onActiveHeadingChange;
  }, [onActiveHeadingChange, onHeadingsChange]);

  useEffect(() => {
    setLocator(1);
  }, [materialId]);

  // 内嵌图片（DOCX/PPTX 摄取），按定位符为键。没有图片的资料
  // 直接返回空索引；失败时保持文本可读、省略图片条。
  useEffect(() => {
    let cancelled = false;
    setMedia([]);
    getMaterialMedia(materialId)
      .then((items) => {
        if (!cancelled) setMedia(items);
      })
      .catch(() => {
        if (!cancelled) setMedia([]);
      });
    return () => {
      cancelled = true;
    };
  }, [materialId]);

  // 内联渲染器未认领标记行的图片（例如标记嵌在段落中间）仍需要文章下方的
  // 后备图片条；其余图片在正文原位置渲染。只有本单元的图片归这里
  // ——标记位于其他单元的图片会在那里内联渲染。
  const fallbackMedia = useMemo(() => {
    const claimed = imageMarkerNames(text);
    return media.filter(
      (item) => item.locator === locator && !claimed.has(item.name),
    );
  }, [locator, media, text]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const unitText = await getUnitText(materialId, locator);
        if (!cancelled) setText(unitText.text);
      } catch (loadError) {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : t("Could not load this section."),
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [materialId, locator, t]);

  useEffect(() => {
    onVisibleLocatorChange?.(locator);
  }, [locator, onVisibleLocatorChange]);

  // 这是响应来自 React 之外的命令（智能体要求阅读器移动），
  // 而不是从 props 推导状态——因此在这里设置状态是预期形态。
  // 定位符也可通过箭头按钮由用户控制，
  // 这正是它不能简单从 `jump` 计算得出的原因。
  useEffect(() => {
    if (!jump) return;
    const target = Math.min(Math.max(1, jump.locator), unitCount);
    setLocator(target);
    // 直接赋值而非动画：程序化平滑滚动在某些嵌入式浏览器中静默无效，
    // 而落到章节顶部才是关键。CSS `scroll-behavior` 提供缓动。
    if (containerRef.current) containerRef.current.scrollTop = 0;
  }, [jump, unitCount]);

  useEffect(() => {
    const article = articleRef.current;
    if (!article || loading || error) return;
    let cancelled = false;
    let annotator: { destroy: () => void } | null = null;

    void import("@recogito/text-annotator")
      .then((module) => {
        if (cancelled) return;
        textSelectorToolsRef.current = {
          rangeToSelector: module.rangeToSelector,
          getQuoteContext: module.getQuoteContext,
        };
        const instance = module.createTextAnnotator(article, {
          annotatingEnabled: false,
          renderer: "SPANS",
          style: (annotation) => {
            const properties = annotation.properties as
              | { annotationId?: string; color?: string; kind?: string }
              | undefined;
            const color =
              COLOR_INK[properties?.color ?? ""] ?? COLOR_INK.yellow;
            if (properties?.kind === "underline") {
              return {
                fill: "transparent",
                underlineColor: `rgb(${color})`,
                underlineThickness: 2,
              };
            }
            return {
              fill: `rgb(${color})`,
              fillOpacity:
                properties?.annotationId === highlightedAnnotationId
                  ? 0.8
                  : 0.55,
            };
          },
        });
        annotator = instance;
        const rows = annotations
          .filter((annotation) => annotation.locator === locator)
          .map((annotation) =>
            toRecogitoTextAnnotation(annotation, article.textContent ?? ""),
          )
          .filter((annotation) => annotation !== null);
        instance.setAnnotations(rows);
        instance.on("clickAnnotation", (selected) => {
          const id = selected.id;
          const annotation = annotations.find(
            (row) => row.annotation_id === id,
          );
          if (annotation) onAnnotationClick?.(annotation);
        });
        if (highlightedAnnotationId) {
          instance.scrollIntoView(
            highlightedAnnotationId,
            containerRef.current ?? article,
          );
        }
      })
      .catch(() => {
        // 文本保持可读，选择回退到旧式引文。
        if (!cancelled) textSelectorToolsRef.current = null;
      });

    return () => {
      cancelled = true;
      annotator?.destroy();
      textSelectorToolsRef.current = null;
    };
  }, [
    annotations,
    error,
    highlightedAnnotationId,
    loading,
    locator,
    onAnnotationClick,
    text,
  ]);

  const pageHeadings = useMemo(
    () => extractReaderHeadings([text], locator),
    [locator, text],
  );

  useEffect(() => {
    if (!isWebMarkdown) return;
    const article = articleRef.current;
    if (!article || loading || error) return;
    article
      .querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6")
      .forEach((element, index) => {
        const heading = pageHeadings[index];
        if (!heading) return;
        element.id = heading.id;
        element.dataset.readerHeadingId = heading.id;
      });
  }, [error, isWebMarkdown, loading, pageHeadings]);

  useEffect(() => {
    headingsChangeRef.current?.(pageHeadings);
    return () => headingsChangeRef.current?.([]);
  }, [pageHeadings]);

  useEffect(() => {
    if (!headingJump) return;
    const container = containerRef.current;
    const element = container?.querySelector<HTMLElement>(
      `[data-reader-heading-id="${CSS.escape(headingJump.id)}"]`,
    );
    if (!container || !element) return;
    const containerRect = container.getBoundingClientRect();
    const elementRect = element.getBoundingClientRect();
    container.scrollTo({
      top: Math.max(
        0,
        container.scrollTop + elementRect.top - containerRect.top - 24,
      ),
    });
    activeHeadingChangeRef.current?.(headingJump.id);
  }, [headingJump]);

  const handleContainerScroll = useCallback(() => {
    const container = containerRef.current;
    if (!container || pageHeadings.length === 0) return;
    const containerRect = container.getBoundingClientRect();
    activeHeadingChangeRef.current?.(
      activeReaderHeading(pageHeadings, (heading) => {
        const element = container.querySelector<HTMLElement>(
          `[data-reader-heading-id="${CSS.escape(heading.id)}"]`,
        );
        if (!element) return null;
        return element.getBoundingClientRect().top - containerRect.top;
      }),
    );
  }, [pageHeadings]);

  const handlePointerUp = useCallback(() => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) {
      onSelection(null);
      return;
    }
    const range = selection.getRangeAt(0);
    if (
      !text.trim() ||
      !articleRef.current?.contains(range.commonAncestorContainer)
    ) {
      onSelection(null);
      return;
    }
    const tools = textSelectorToolsRef.current;
    const selector = tools?.rangeToSelector(range, articleRef.current);
    const quote =
      selector && selector.quote.length <= 2000
        ? selector.quote
        : cleanQuote(selection.toString());
    if (!quote) {
      onSelection(null);
      return;
    }
    const rects = [...range.getClientRects()];
    const last = rects[rects.length - 1];
    onSelection({
      locator,
      quote,
      // 不存几何信息：会重排的文本视图没有值得存储的几何。
      rects: [],
      selectors:
        selector && selector.quote === quote
          ? [
              {
                type: "TextQuoteSelector",
                exact: selector.quote,
                ...tools?.getQuoteContext(range, articleRef.current),
              },
              {
                type: "TextPositionSelector",
                start: selector.start,
                end: selector.end,
              },
            ]
          : [],
      anchor: last
        ? { x: last.left + last.width / 2, y: last.top }
        : { x: 0, y: 0 },
    });
  }, [locator, onSelection, text]);

  const canPrev = locator > 1;
  const canNext = locator < unitCount;

  return (
    <div
      ref={readerRootRef}
      tabIndex={-1}
      onClickCapture={openImageFromClick}
      onPointerDown={(event) => {
        // 灯箱虽经 portal 成为 React 子组件，但其 DOM 位于 <body> 之下。
        // 它的指针事件不得重新聚焦模态框背后的阅读器：
        // 只有*位于*本阅读器 DOM 之内的 pointerdown 才会这样做。
        const root = readerRootRef.current;
        if (root?.contains(event.target as Node)) {
          root.focus({ preventScroll: true });
        }
      }}
      className="flex h-full flex-col"
      style={
        readerTheme === "sepia"
          ? { background: "#f4ecd8", color: "#473c2c" }
          : readerTheme === "night"
            ? { background: "#16181d", color: "#e8e5df" }
            // 是桌面而非页面——页面是下方的文章，正如滚动 PDF 中灰色底面
            // 与其上白色纸页的关系。泛黄与夜间模式在设计上就是整面纸张，
            // 因此继续保持铺满整个边缘。
            : { background: "var(--secondary)" }
      }
    >
      {/* 左侧是显示控件，右侧是位置。

          这一行过去还会在按钮之间打印 "106%" 和 "84ch"，并重复阅读器位置
          —— "Section 1 of 74" —— 位于顶栏自己的 "Section 1/74" 下方 44px 处，
          还用了等宽字体。三个没人要求查看的状态读数让阅读界面看起来像
          调试面板，其中一个还把同一件事说了两遍。

          每个值现在都在它该在的地方：字号与行宽存在于改变它们的控件的
          标签里（屏幕阅读器按下时播报新值，沉默的 span 从未做到），
          位置则由顶栏声明，因为那是每种渲染模式下都在的唯一一行。
          这里剩下的就是你*能做什么*。 */}
      <div className="flex shrink-0 items-center justify-between gap-2 px-2 py-2 sm:px-3">
        {/* #1641: 让显示控件独立滚动，窄阅读器永远不会藏起
            前往下一单元的唯一途径。 */}
        <div className="min-w-0 flex-1 overflow-x-auto">
          <ReaderDisplayControls
            preferences={{ fontSize, lineWidth, serif, readerTheme, spreadMode }}
            onChange={updatePreferences}
          />
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <PreferenceButton
            label={t("Previous {{unit}}", { unit: t(unitLabel(unit)) })}
            icon={ChevronLeft}
            disabled={!canPrev}
            onClick={() => setLocator((current) => Math.max(1, current - 1))}
          />
          <PreferenceButton
            label={t("Next {{unit}}", { unit: t(unitLabel(unit)) })}
            icon={ChevronRight}
            disabled={!canNext}
            onClick={() =>
              setLocator((current) => Math.min(unitCount, current + 1))
            }
          />
        </div>
      </div>

      <div
        ref={containerRef}
        data-reader-unit={locator}
        onMouseUp={handlePointerUp}
        onScroll={handleContainerScroll}
        className="dt-reader-scroll flex-1 overflow-y-auto overscroll-contain px-5 py-6 sm:px-8"
      >
        {loading ? (
          <div className="flex items-center gap-2 text-[12px] text-[var(--muted-foreground)]">
            <Loader2 size={14} className="animate-spin" />
            {t("Loading…")}
          </div>
        ) : error ? (
          <p className="text-[12px] text-[var(--muted-foreground)]">{error}</p>
        ) : (
          <>
          <article
            ref={articleRef}
            // 纸页。过去文字在与其周围相同的白色上通栏铺开，
            // 所选行宽毫无可见性，阅读栏也没有可以栖身的边界
            // ——四块被细线隔开的白色面板。PDF 已经呈现为桌面上的纸张；
            // 这让文本模式获得同样的表面。
            //
            // 边缘用 border 令牌而非黑色细线，因为桌面并不总是比纸页深：
            // 四套配色中，Dark 是 --secondary 高于 --card 的那套。
            // `--border` 针对每套配色自己的表面定义，因此边界在所有配色下
            // 都成立——掌握度卡片也是用它绘制的。
            className={`mx-auto leading-[1.75] selection:bg-[color-mix(in_srgb,var(--primary)_20%,transparent)] ${
              paperSheet
                ? "rounded-2xl bg-[var(--card)] px-6 py-8 shadow-[0_0_0_1px_rgba(0,0,0,0.035),0_1px_3px_rgba(0,0,0,0.06),0_10px_30px_-16px_rgba(0,0,0,0.14)] sm:px-10 "
                : ""
            }${isWebMarkdown ? "" : "whitespace-pre-wrap "}${
              serif ? "font-serif" : "font-sans"
            }`}
            style={{
              // 纸页的内边距叠加在行宽之上，无论哪种方式 "84ch"
              // 都保持 84 个字符的文本。
              maxWidth: paperSheet
                ? `calc(${lineWidth}ch + 5rem)`
                : `${lineWidth}ch`,
              fontSize: `${fontSize}px`,
              color: readerTheme === "auto" ? "var(--foreground)" : "inherit",
            }}
          >
            {!text.trim() ? (
              <span className="text-[var(--muted-foreground)]">
                {t("This section has no extractable text.")}
              </span>
            ) : isWebMarkdown ? (
              <RichMarkdownRenderer
                content={text}
                allowHtml={false}
                enableMath
                enableCode
                enableMermaid={false}
                // 网页快照把图片存储在本地。上传文件的图片链接指向任意位置，
                // 因此保持不渲染。
                enableImages={sourceType !== "upload"}
                variant="prose"
              />
            ) : (
              <TextWithHeadings
                text={text}
                headings={pageHeadings}
                media={media}
                materialId={materialId}
              />
            )}
            </article>
            {fallbackMedia.length > 0 && (
              <div
                className="mx-auto mt-6 flex flex-col gap-5 pb-4"
                style={{ maxWidth: `${lineWidth}ch` }}
              >
                {fallbackMedia.map((item) => (
                  <figure
                    key={item.name}
                    className="flex flex-col items-center"
                  >
                    <img
                      src={materialMediaUrl(materialId, item.name)}
                      alt={item.name}
                      loading="lazy"
                      className="max-h-[70vh] w-auto max-w-full rounded-lg border border-[var(--border)]"
                    />
                    <figcaption className="mt-1.5 text-center text-[10.5px] text-[var(--muted-foreground)]">
                      {item.name}
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}
          </>
        )}
      </div>
      {lightbox && (
        <ReaderImageLightbox
          images={lightbox.images}
          index={lightbox.index}
          onIndexChange={(index) =>
            setLightbox((current) => (current ? { ...current, index } : current))
          }
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
}

function TextWithHeadings({
  text,
  headings,
  media,
  materialId,
}: {
  text: string;
  headings: ReaderHeading[];
  media: MaterialMediaItem[];
  materialId: string;
}) {
  const lines = useMemo(
    () => readerLinesWithHeadings(text, headings),
    [headings, text],
  );

  // 内嵌图片标记行渲染为图片本身，位于图片在段落之间的原始位置。
  // 标记文本留在 DOM 中（HiddenMark 模式，与其他所有折叠标记相同），
  // 使 Recogito 的字符级选择器始终能对照保存标注时的确切文本解析。
  // 媒体记录缺失的图片保留其字面标记，而不是悄然消失。
  const renderImage = useCallback(
    (name: string, markerText: string) => {
      const item = media.find((row) => row.name === name);
      if (!item) return null;
      return (
        <figure className="my-6 flex flex-col items-center">
          <span
            aria-hidden="true"
            className="inline-block size-0 overflow-hidden align-top text-[0px]"
          >
            {markerText}
          </span>
          <img
            src={materialMediaUrl(materialId, item.name)}
            alt={item.name}
            loading="lazy"
            className="max-h-[70vh] w-auto max-w-full rounded-lg border border-[var(--border)]"
          />
        </figure>
      );
    },
    [materialId, media],
  );

  return (
    <>
      {lines.map((line, lineIndex) => {
        const key = `line-${lineIndex}`;
        if (line.heading) {
          const Heading = `h${line.heading.level}` as
            | "h1"
            | "h2"
            | "h3"
            | "h4"
            | "h5"
            | "h6";
          const titleOffset = line.text.indexOf(line.heading.title);
          const markerPrefix =
            titleOffset >= 0 ? line.text.slice(0, titleOffset) : "";
          const markerSuffix =
            titleOffset >= 0
              ? line.text.slice(titleOffset + line.heading.title.length)
              : "";
          return (
            <Fragment key={key}>
              {lineIndex > 0 && "\n"}
              <Heading
                id={line.heading.id}
                data-reader-heading-id={line.heading.id}
                className="mt-5 mb-2 font-serif text-[var(--foreground)] first:mt-0"
              >
                {markerPrefix && (
                  <span
                    aria-hidden="true"
                    className="inline-block size-0 overflow-hidden align-top text-[0px]"
                  >
                    {markerPrefix}
                  </span>
                )}
                {titleOffset >= 0 ? line.heading.title : line.text}
                {markerSuffix && (
                  <span
                    aria-hidden="true"
                    className="inline-block size-0 overflow-hidden align-top text-[0px]"
                  >
                    {markerSuffix}
                  </span>
                )}
              </Heading>
            </Fragment>
          );
        }
        return (
          <Fragment key={key}>
            {lineIndex > 0 && "\n"}
            {/* 围栏代码完全按字面渲染——代码块内的 Markdown 语法
                是内容，不是格式。 */}
            {line.fence ? line.text : (
              <MarkdownLine text={line.text} renderImage={renderImage} />
            )}
          </Fragment>
        );
      })}
    </>
  );
}

/** 单元类型的可翻译标签。键保持字面量，便于 i18n 查找。 */
export function unitLabel(unit: UnitKind): string {
  switch (unit) {
    case "chapter":
      return "Chapter";
    case "slide":
      return "Slide";
    case "section":
      return "Section";
    default:
      return "Page";
  }
}

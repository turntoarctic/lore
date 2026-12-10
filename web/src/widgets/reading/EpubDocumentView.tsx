import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { apiFetch } from "@/utils/api";
import {
  getReadingPosition,
  renderMaterialUrl,
  saveReadingPosition,
  type AnnotationItem,
  type UnitReference,
} from "@/utils/reading-api";
import {
  allowsEpubPageTurn,
  directionForEpubLayout,
  locatorForEpubHref,
  resolveEpubPageTurnSwipe,
  type EpubPageTurnDirection,
} from "@/utils/epub-page-turn";
import { extractEpubHeadings, type ReaderHeading } from "@/utils/reading-outline";
import {
  DEFAULT_READER_DISPLAY_PREFERENCES,
  loadReaderDisplayPreferences,
  saveReaderDisplayPreferences,
  type ReaderDisplayPreferences,
} from "@/utils/reading-display-preferences";
import { cleanQuote } from "@/utils/reading-selection";
import type { JumpRequest, SelectionPayload } from "./PdfDocumentView";
import { ReaderDisplayControls } from "./ReaderDisplayControls";
import lazyComponent from "@/router/lazy-component";

import { collectLightboxImages } from "@/utils/reading-images";
import type { LightboxImage } from "./ReaderImageLightbox";

const ReaderImageLightbox = lazyComponent(
  () => import("./ReaderImageLightbox").then((module) => module.ReaderImageLightbox),
  { ssr: false },
);

type EpubLocation = {
  start?: { cfi?: string; href?: string; percentage?: number };
  atEnd?: boolean;
};

type EpubContents = {
  document?: Document;
  window?: Window;
};

type EpubAnnotationLayer = {
  highlight: (
    cfi: string,
    data?: Record<string, string>,
    callback?: () => void,
    className?: string,
    styles?: Record<string, string>,
  ) => void;
  remove: (cfi: string, type?: string) => void;
};

type EpubRendition = {
  display: (target?: string) => Promise<unknown>;
  currentLocation: () => EpubLocation | undefined;
  next: () => Promise<unknown>;
  prev: () => Promise<unknown>;
  resize: (width: number, height: number) => void;
  spread: (mode: "none" | "auto") => void;
  destroy: () => void;
  on: (event: string, callback: (...args: unknown[]) => void) => void;
  off: (event: string, callback: (...args: unknown[]) => void) => void;
  annotations: EpubAnnotationLayer;
  hooks: {
    content: {
      register: (callback: (contents: EpubContents) => void) => void;
    };
  };
  themes: {
    registerCss: (name: string, css: string) => void;
    select: (name: string) => void;
    fontSize: (size: string) => void;
    override: (name: string, value: string, priority?: boolean) => void;
  };
};

type EpubSection = {
  href?: string;
  load: (loader: (path: string) => Promise<unknown>) => Promise<unknown>;
  find: (query: string) => Array<{ cfi: string }>;
};

type EpubBook = {
  open: (input: ArrayBuffer) => Promise<unknown>;
  ready: Promise<unknown>;
  package?: { metadata?: { direction?: string } };
  load: (path: string) => Promise<unknown>;
  spine: { get: (target: string | number) => EpubSection | undefined };
  locations?: {
    percentageFromCfi?: (cfi: string) => number | null;
    generate?: (characters: number) => Promise<unknown>;
  };
  renderTo: (
    element: Element,
    options: Record<string, unknown>,
  ) => EpubRendition;
  destroy: () => void;
};

const HIGHLIGHT_COLORS: Record<string, string> = {
  yellow: "rgba(250, 220, 90, 0.55)",
  green: "rgba(140, 219, 148, 0.55)",
  blue: "rgba(122, 192, 250, 0.55)",
  pink: "rgba(250, 161, 199, 0.55)",
  purple: "rgba(199, 174, 250, 0.55)",
};

function applyEpubDisplayPreferences(
  rendition: EpubRendition,
  preferences: ReaderDisplayPreferences,
) {
  const fontFamily = preferences.serif
    ? "ui-serif, Georgia, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', serif"
    : "ui-sans-serif, system-ui, -apple-system, 'PingFang SC', sans-serif";
  const paper =
    preferences.readerTheme === "sepia"
      ? { background: "#f4ecd8", color: "#473c2c" }
      : preferences.readerTheme === "night"
        ? { background: "#16181d", color: "#e8e5df" }
        : null;

  // 主题样式表在每次偏好变更时重新注入。EPUB 出版方常常直接在段落或
  // span 上设置字体和文字颜色；仅作用于 body 的 epub.js 覆盖无法压过
  // 这些声明（#1447）。
  rendition.themes.registerCss(
    "lore",
    `body { font-family: ${fontFamily} !important; font-size: ${preferences.fontSize}px !important; ${paper ? `background-color: ${paper.background} !important; color: ${paper.color} !important;` : ""} }
     body :is(p, span, div, li, blockquote) { font-family: ${fontFamily} !important; font-size: inherit !important; ${paper ? `color: ${paper.color} !important;` : ""} }
     body :is(h1, h2, h3, h4, h5, h6) { font-family: ${fontFamily} !important; ${paper ? `color: ${paper.color} !important;` : ""} }
     body * { vertical-align: baseline; }
     img { max-width: 100% !important; max-height: 85vh !important; height: auto !important; object-fit: contain !important; }`,
  );
  rendition.themes.select("lore");
  rendition.themes.fontSize(`${preferences.fontSize}px`);
  // epub.js 会设置 column-width 但让 column-count 保持自动。侧栏收起后
  // 宽面板可能挤进第三列可见内容（#1447）。
  rendition.themes.override(
    "column-count",
    preferences.spreadMode === "none" ? "1" : "2",
    true,
  );
}

export interface EpubDocumentViewProps {
  materialId: string;
  unitCount: number;
  unitRefs: UnitReference[];
  annotations: AnnotationItem[];
  jump: JumpRequest | null;
  highlightedAnnotationId?: string | null;
  onSelection: (payload: SelectionPayload | null) => void;
  onAnnotationClick?: (annotation: AnnotationItem) => void;
  onVisibleLocatorChange?: (locator: number) => void;
  onProgressChange?: (percentage: number | null) => void;
  onHeadingsChange?: (headings: ReaderHeading[]) => void;
  headingJump?: {
    id: string;
    nonce: number;
    locator?: number;
    sourceHref?: string;
  } | null;
  onError?: (message: string) => void;
}

/** 忠于源文件、分页呈现并与服务端定位符对齐的 EPUB 渲染器。 */
export function EpubDocumentView({
  materialId,
  unitCount,
  unitRefs,
  annotations,
  jump,
  highlightedAnnotationId,
  onSelection,
  onAnnotationClick,
  onVisibleLocatorChange,
  onProgressChange,
  onHeadingsChange,
  headingJump,
  onError,
}: EpubDocumentViewProps) {
  const { t } = useTranslation();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const bookRef = useRef<EpubBook | null>(null);
  const renditionRef = useRef<EpubRendition | null>(null);
  const isRtlRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const renderedAnchorsRef = useRef<string[]>([]);
  const refsRef = useRef(unitRefs);
  const annotationClickRef = useRef(onAnnotationClick);
  const visibleChangeRef = useRef(onVisibleLocatorChange);
  const progressChangeRef = useRef(onProgressChange);
  const headingsChangeRef = useRef(onHeadingsChange);
  const headingsByLocatorRef = useRef<Map<number, ReaderHeading[]>>(new Map());
  const errorRef = useRef(onError);
  const locatorRef = useRef(1);
  const preferencesRef = useRef(DEFAULT_READER_DISPLAY_PREFERENCES);
  const activeSpreadRef = useRef(DEFAULT_READER_DISPLAY_PREFERENCES.spreadMode);
  const relayoutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const relayoutAnchorRef = useRef<string | undefined>(undefined);
  const [preferences, setPreferences] = useState<ReaderDisplayPreferences>(
    DEFAULT_READER_DISPLAY_PREFERENCES,
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [lightbox, setLightbox] = useState<{
    images: LightboxImage[];
    index: number;
  } | null>(null);
  // 点击监听器位于 iframe 的文档上，每个章节安装一次，
  // 因此通过 ref 获取当前的处理函数。
  const imageClickRef = useRef<
    ((images: LightboxImage[], index: number) => void) | null
  >(null);

  useEffect(() => {
    imageClickRef.current = (images, index) => setLightbox({ images, index });
  });

  useEffect(() => {
    const saved = loadReaderDisplayPreferences();
    preferencesRef.current = saved;
    setPreferences(saved);
  }, []);

  const updatePreferences = useCallback(
    (next: Partial<ReaderDisplayPreferences>) => {
      const merged = { ...preferencesRef.current, ...next };
      preferencesRef.current = merged;
      setPreferences(merged);
      saveReaderDisplayPreferences(merged);
    },
    [],
  );

  const scheduleRelayout = useCallback((anchor?: string) => {
    if (anchor) relayoutAnchorRef.current = anchor;
    if (relayoutTimerRef.current) clearTimeout(relayoutTimerRef.current);
    relayoutTimerRef.current = setTimeout(() => {
      relayoutTimerRef.current = null;
      const rendition = renditionRef.current;
      const host = hostRef.current;
      if (!rendition || !host) return;
      const bounds = host.getBoundingClientRect();
      const width = Math.round(bounds.width);
      const height = Math.round(bounds.height);
      if (!width || !height) return;
      const cfi =
        relayoutAnchorRef.current ?? rendition.currentLocation()?.start?.cfi;
      relayoutAnchorRef.current = undefined;
      rendition.resize(width, height);
      if (cfi) {
        void rendition.display(cfi).catch(() => {
          // 过期的出版方 CFI 不得破坏当前阅读页。
        });
      }
    }, 100);
  }, []);

  useEffect(() => {
    refsRef.current = unitRefs;
  }, [unitRefs]);
  useEffect(() => {
    annotationClickRef.current = onAnnotationClick;
  }, [onAnnotationClick]);
  useEffect(() => {
    progressChangeRef.current = onProgressChange;
  }, [onProgressChange]);

  useEffect(() => {
    visibleChangeRef.current = onVisibleLocatorChange;
  }, [onVisibleLocatorChange]);
  useEffect(() => {
    headingsChangeRef.current = onHeadingsChange;
  }, [onHeadingsChange]);
  useEffect(() => {
    headingsByLocatorRef.current.clear();
    headingsChangeRef.current?.([]);
  }, [materialId]);
  useEffect(() => {
    errorRef.current = onError;
  }, [onError]);

  const turnPage = useCallback((direction: EpubPageTurnDirection) => {
    const rendition = renditionRef.current;
    if (!rendition) return;
    const physical = directionForEpubLayout(direction, isRtlRef.current);
    void (physical === "next" ? rendition.next() : rendition.prev());
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    let rendition: EpubRendition | null = null;
    let book: EpubBook | null = null;

    const onRelocated = (raw: unknown) => {
      if (cancelled) return;
      const location = raw as EpubLocation;
      const href = location.start?.href ?? "";
      const nextLocator = locatorForEpubHref(href, refsRef.current) || 1;
      const cfi = location.start?.cfi ?? "";
      const observed = location.atEnd ? 1
        : book?.locations?.percentageFromCfi?.(cfi) ?? location.start?.percentage;
      const percentage = typeof observed === "number" && Number.isFinite(observed)
        ? Math.min(1, Math.max(0, observed)) : null;
      // spine 条目是一个章节，而不是全书文本的一个比例（#1673）。
      // 在 CFI 位置就绪之前，发布"未知"而不是 100%。
      progressChangeRef.current?.(percentage);
      locatorRef.current = nextLocator;
      visibleChangeRef.current?.(nextLocator);
      headingsChangeRef.current?.(
        headingsByLocatorRef.current.get(nextLocator) ?? [],
      );
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        void saveReadingPosition(materialId, {
          locator: nextLocator,
          source_anchor: cfi,
          ...(percentage === null ? {} : { percentage }),
        }).catch(() => {
          // 后台进度写入失败时阅读必须继续进行。
        });
      }, 350);
    };

    const onSelected = (rawCfi: unknown, rawContents: unknown) => {
      const cfi = String(rawCfi || "");
      const contents = rawContents as EpubContents;
      const selection = contents.window?.getSelection?.();
      const quote = cleanQuote(selection?.toString() ?? "");
      if (!quote || !cfi) return;
      const rect = selection?.rangeCount
        ? selection.getRangeAt(0).getBoundingClientRect()
        : null;
      onSelection({
        locator:
          locatorForEpubHref(
            (contents.document?.location?.pathname ?? "").replace(/^\//, ""),
            refsRef.current,
          ) || locatorRef.current,
        quote,
        rects: [],
        sourceAnchor: cfi,
        anchor: rect
          ? { x: rect.left + rect.width / 2, y: rect.top }
          : { x: 0, y: 0 },
      });
    };

    const onRenditionKey = (rawEvent: unknown) => {
      const event = rawEvent as KeyboardEvent;
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
        return;
      if (!allowsEpubPageTurn(event.target)) return;
      event.preventDefault();
      turnPage(event.key === "ArrowLeft" ? "previous" : "next");
    };

    const installContentSafety = (rawContents: unknown) => {
      const contents = rawContents as EpubContents;
      const doc = contents.document;
      if (!doc?.body || doc.body.dataset.dtReaderReady === "true") return;
      doc.body.dataset.dtReaderReady = "true";
      const href = (doc.location?.pathname ?? "").replace(/^\//, "");
      const locator =
        locatorForEpubHref(href, refsRef.current) || locatorRef.current;
      const sourceHref = bookRef.current?.spine.get(locator - 1)?.href || href;
      const headingElements = Array.from(
        doc.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6"),
      ).filter((element) => (element.textContent ?? "").trim());
      const headings = extractEpubHeadings(
        headingElements,
        locator,
        sourceHref,
      );
      headingElements.forEach((element, index) => {
        element.id = headings[index].id;
      });
      headingsByLocatorRef.current.set(locator, headings);
      if (locator === locatorRef.current) headingsChangeRef.current?.(headings);
      let gesture: { x: number; y: number } | null = null;
      doc.addEventListener(
        "touchstart",
        (event) => {
          gesture = null;
          if (event.touches.length !== 1) return;
          const touch = event.touches[0];
          if (!allowsEpubPageTurn(touch.target)) return;
          gesture = { x: touch.clientX, y: touch.clientY };
        },
        { passive: true },
      );
      doc.addEventListener(
        "touchend",
        (event) => {
          if (!gesture || event.changedTouches.length !== 1) return;
          const start = gesture;
          gesture = null;
          if ((doc.getSelection?.()?.toString() ?? "").trim()) return;
          const touch = event.changedTouches[0];
          const direction = resolveEpubPageTurnSwipe(
            start.x,
            start.y,
            touch.clientX,
            touch.clientY,
          );
          if (!direction) return;
          event.preventDefault();
          turnPage(direction);
        },
        { passive: false },
      );
      doc.addEventListener("click", (event) => {
        const anchor = (event.target as Element | null)?.closest?.("a[href]");
        const href = anchor?.getAttribute("href") ?? "";
        if (!/^https?:\/\//i.test(href)) return;
        event.preventDefault();
        window.open(href, "_blank", "noopener,noreferrer");
      });
      // 注入的样式表把图片限制在栏内，这对阅读正文是对的，
      // 对查看图表标注却毫无用处。把图片交给灯箱，
      // 在 iframe 之外按其原始尺寸绘制。
      doc.addEventListener("click", (event) => {
        if ((doc.getSelection?.()?.toString() ?? "").trim()) return;
        const image = (event.target as Element | null)?.closest?.(
          "img",
        ) as HTMLImageElement | null;
        if (!image || image.closest("a[href]")) return;
        // 从未加载成功的图片没有可用于全屏绘制的源地址；
        // 为它打开查看器只会显示空白遮罩。文本阅读器
        // 以相同方式防护，因此两条路径行为一致。
        const src = image.currentSrc || image.getAttribute("src") || "";
        if (!src) return;
        event.preventDefault();
        // 本章节的每一张图片，按阅读顺序排列。基于 iframe 自身的
        // DOM 构建，因此 blob URL 的有效期与所属章节完全一致——
        // 切换时只会显示本章的图片，这正是章节自身界定的范围。
        // 与文本阅读器共用：索引来自被点击的节点，而不是其 `src`。
        const { images, index } = collectLightboxImages(doc, image);
        imageClickRef.current?.(images, index);
      });
    };

    void (async () => {
      try {
        setLoading(true);
        setLoadError("");
        const [module, response, position] = await Promise.all([
          import("epubjs"),
          apiFetch(renderMaterialUrl(materialId), { cache: "no-store" }),
          getReadingPosition(materialId).catch(() => null),
        ]);
        if (!response.ok) throw new Error(t("Could not load this section."));
        const bytes = await response.arrayBuffer();
        if (cancelled) return;
        const createBook = module.default as unknown as (
          input?: ArrayBuffer,
        ) => EpubBook;
        // 在构造函数中直接传入字节调用 epubjs 会吞掉打开错误，
        // 让 `ready` 永远停在 pending。改为显式打开，使损坏的
        // 包进入阅读器的错误状态，而不是无限显示骨架屏。
        book = createBook();
        bookRef.current = book;
        await book.open(bytes);
        await book.ready;
        if (cancelled) return;
        isRtlRef.current = book.package?.metadata?.direction === "rtl";
        rendition = book.renderTo(host, {
          width: "100%",
          height: "100%",
          flow: "paginated",
          spread: preferencesRef.current.spreadMode,
          allowScriptedContent: false,
        });
        renditionRef.current = rendition;
        activeSpreadRef.current = preferencesRef.current.spreadMode;
        applyEpubDisplayPreferences(rendition, preferencesRef.current);
        rendition.on("relocated", onRelocated);
        rendition.on("selected", onSelected);
        rendition.on("keydown", onRenditionKey);
        rendition.hooks.content.register(installContentSafety);
        const fallbackHref =
          book.spine.get((position?.locator ?? 1) - 1)?.href ??
          refsRef.current.find(
            (ref) => ref.locator === (position?.locator ?? 1),
          )?.source_href;
        try {
          await rendition.display(
            position?.source_anchor || fallbackHref || undefined,
          );
        } catch {
          await rendition.display(
            fallbackHref ??
              book.spine.get(0)?.href ??
              refsRef.current[0]?.source_href,
          );
        }
        if (cancelled) return;
        setLoading(false);
        void book.locations?.generate?.(1600).then(() => {
          if (cancelled || !rendition) return;
          const location = rendition.currentLocation();
          if (location) onRelocated(location);
        }).catch(() => {
          // 即使无法计算进度，CFI 跳转仍然可用。
        });
      } catch (error) {
        if (cancelled) return;
        const message =
          error instanceof Error
            ? error.message
            : t("Could not load this section.");
        setLoadError(message);
        errorRef.current?.(message);
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (relayoutTimerRef.current) clearTimeout(relayoutTimerRef.current);
      relayoutTimerRef.current = null;
      relayoutAnchorRef.current = undefined;
      if (rendition) {
        rendition.off("relocated", onRelocated);
        rendition.off("selected", onSelected);
        rendition.off("keydown", onRenditionKey);
        rendition.destroy();
      }
      book?.destroy();
      renditionRef.current = null;
      bookRef.current = null;
      host.replaceChildren();
    };
  }, [materialId, unitCount, onSelection, t, turnPage]);

  useEffect(() => {
    const rendition = renditionRef.current;
    if (!rendition || loading) return;
    applyEpubDisplayPreferences(rendition, preferences);
    let anchor: string | undefined;
    if (activeSpreadRef.current !== preferences.spreadMode) {
      // 在 epub.js 替换其页面几何结构之前保留当前 CFI。
      anchor = rendition.currentLocation()?.start?.cfi;
      rendition.spread(preferences.spreadMode);
      activeSpreadRef.current = preferences.spreadMode;
    }
    scheduleRelayout(anchor);
  }, [loading, preferences, scheduleRelayout]);

  useEffect(() => {
    const host = hostRef.current;
    if (loading || !host || !renditionRef.current) return;
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => scheduleRelayout());
    observer.observe(host);
    return () => observer.disconnect();
  }, [loading, scheduleRelayout]);

  useEffect(() => {
    if (!headingJump || !renditionRef.current || !bookRef.current) return;
    const section = bookRef.current.spine.get(
      (headingJump.locator ?? locatorRef.current) - 1,
    );
    const sourceHref = section?.href || headingJump.sourceHref;
    if (!sourceHref) return;
    void renditionRef.current
      .display(`${sourceHref}#${headingJump.id}`)
      .catch(() => {
        // 出版方锚点损坏时阅读器停留在当前页。
      });
  }, [headingJump, loading]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
        return;
      if (!allowsEpubPageTurn(event.target)) return;
      event.preventDefault();
      turnPage(event.key === "ArrowLeft" ? "previous" : "next");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [turnPage]);

  useEffect(() => {
    const rendition = renditionRef.current;
    const book = bookRef.current;
    if (!rendition || !book) return;
    let cancelled = false;
    for (const anchor of renderedAnchorsRef.current) {
      rendition.annotations.remove(anchor, "highlight");
    }
    renderedAnchorsRef.current = [];
    void (async () => {
      for (const annotation of annotations) {
        let anchor = annotation.source_anchor;
        if (!anchor && annotation.quote) {
          const section = book.spine.get(annotation.locator - 1);
          if (section) {
            try {
              await section.load(book.load.bind(book));
              const matches = section.find(annotation.quote);
              if (matches.length === 1) anchor = matches[0].cfi;
            } catch {
              // 含义不明的旧引用保留在列表中，不伪造高亮墨迹。
            }
          }
        }
        if (!anchor || cancelled) continue;
        renderedAnchorsRef.current.push(anchor);
        rendition.annotations.highlight(
          anchor,
          { annotationId: annotation.annotation_id },
          () => annotationClickRef.current?.(annotation),
          `dt-epub-annotation-${annotation.annotation_id}`,
          {
            fill: HIGHLIGHT_COLORS[annotation.color] ?? HIGHLIGHT_COLORS.yellow,
            "fill-opacity":
              annotation.annotation_id === highlightedAnnotationId
                ? "0.8"
                : "0.55",
          },
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [annotations, highlightedAnnotationId, unitRefs]);

  useEffect(() => {
    if (!jump || !renditionRef.current) return;
    const sectionTarget = bookRef.current?.spine.get(jump.locator - 1);
    const ref = unitRefs.find((row) => row.locator === jump.locator);
    const target = sectionTarget?.href ?? ref?.source_href;
    if (!target) return;
    void renditionRef.current.display(target).then(async () => {
      if (!jump.quote || !bookRef.current || !renditionRef.current) return;
      const section = bookRef.current.spine.get(jump.locator - 1);
      if (!section) return;
      try {
        await section.load(bookRef.current.load.bind(bookRef.current));
        const matches = section.find(jump.quote);
        if (matches.length !== 1) return;
        renditionRef.current.annotations.highlight(
          matches[0].cfi,
          {},
          undefined,
          "dt-epub-jump",
          { fill: "rgba(99, 102, 241, 0.35)" },
        );
        window.setTimeout(() => {
          renditionRef.current?.annotations.remove(matches[0].cfi, "highlight");
        }, 2200);
      } catch {
        // 即使引文检索失败，到达目标定位符仍有价值。
      }
    });
  }, [jump, unitRefs]);

  const surface =
    preferences.readerTheme === "sepia"
      ? { background: "#f4ecd8", color: "#473c2c" }
      : preferences.readerTheme === "night"
        ? { background: "#16181d", color: "#e8e5df" }
        : { background: "var(--background)" };

  return (
    <div
      className="flex h-full min-h-0 flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
      style={surface}
    >
      <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-[var(--border)] px-2 py-2 sm:px-3">
        <ReaderDisplayControls
          preferences={preferences}
          onChange={updatePreferences}
          showSpread
        />
      </div>
      <div className="relative min-h-0 flex-1">
        <div
          ref={hostRef}
          className="mx-auto h-full w-full"
          style={{
            maxWidth:
              preferences.spreadMode === "none"
                ? `calc(${preferences.lineWidth}ch + 4rem)`
                : `calc(${preferences.lineWidth * 2}ch + 6rem)`,
            fontSize: `${preferences.fontSize}px`,
          }}
          aria-label={t("Immersive reading")}
        />
        {loading && (
          <div
            className="absolute inset-0 flex items-center justify-center gap-2 text-xs"
            style={surface}
          >
            <Loader2 size={15} className="animate-spin" />
            {t("Opening document…")}
          </div>
        )}
        {!loading && loadError && (
          <div
            role="alert"
            className="absolute inset-0 grid place-items-center p-8 text-center text-sm text-[var(--destructive)]"
          >
            {loadError}
          </div>
        )}
        {!loadError && (
          <>
            <button
              type="button"
              onClick={() => turnPage("previous")}
              className="absolute left-2 top-1/2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-current/20 bg-[color-mix(in_srgb,currentColor_8%,transparent)] text-inherit shadow-sm backdrop-blur transition hover:bg-[color-mix(in_srgb,currentColor_14%,transparent)]"
              aria-label={t("Previous")}
            >
              <ChevronLeft size={19} />
            </button>
            <button
              type="button"
              onClick={() => turnPage("next")}
              className="absolute right-2 top-1/2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-current/20 bg-[color-mix(in_srgb,currentColor_8%,transparent)] text-inherit shadow-sm backdrop-blur transition hover:bg-[color-mix(in_srgb,currentColor_14%,transparent)]"
              aria-label={t("Next")}
            >
              <ChevronRight size={19} />
            </button>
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

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  loadPdfjs,
  outputScale,
  pdfjsCMapUrl,
  pdfjsWasmUrl,
  type PdfDocument,
} from "@/utils/pdfjs-loader";
import type {
  AnnotationItem,
  NormalisedRect,
  ReadingTextSelector,
} from "@/utils/reading-api";
import { rawMaterialUrl } from "@/utils/reading-api";
import { domRangeForQuote } from "@/utils/reading-quote-locator";
import {
  cleanQuote,
  selectionTextWithoutLineNumbers,
  locatorOfSelection,
  normaliseRects,
  type Box,
} from "@/utils/reading-selection";
import {
  DEFAULT_PDF_ZOOM,
  READER_WIDTH_INSET,
  actualSizeWidth,
  clampPdfZoom,
  cropsPageMargins,
  effectiveZoomPercent,
  fitZoomRatio,
  fittedPageWidth,
  loadPdfZoom,
  pdfZoomShortcut,
  savePdfZoom,
  steppedPdfZoom,
  steppedPdfZoomByWidth,
  canStepPdfZoom,
  zoomedBy,
  zoomedPageWidth,
  type PdfZoomPreference,
} from "@/utils/reading-zoom";
import { measurePageInkBox, type NormalisedBox } from "@/utils/pdf-page-geometry";
import { isEditableTarget } from "@/utils/shortcuts";
import { PdfImageZoomOverlay } from "./PdfImageZoomOverlay";
import { PdfPage } from "./PdfPage";
import lazyComponent from "@/router/lazy-component";

const PdfZoomControls = lazyComponent(
  () => import("./PdfZoomControls").then((module) => module.PdfZoomControls),
  { ssr: false },
);

/** 视口两侧各保留渲染的页数。 */
const RENDER_MARGIN = 1;
/** 此范围内的页面在画布释放后仍保留解析结果。 */
const RETAIN_MARGIN = 6;
/** `reader_goto` 高亮在淡出前闪烁显示的时长。 */
const PAGE_GAP = 16;

/**
 * 页面已存储矩形归一化时参照的盒子：整页。
 *
 * `[data-reader-unit]` 是裁剪后可见的*条带*（宽度为 `visibleWidth`），
 * 而标注和引用闪烁绘制在它背后的整页表面上，宽度为 `fullWidth`，
 * 且起点位于条带左侧 `offsetX` 处。若针对条带归一化选区，会按裁剪比例
 * 拉伸并按裁掉的边距平移：在默认的 Fit text 模式下，标注按条带的比例
 * 存储，再按页面的相同比例绘制，结果完全偏离了对应的文字。页面会发布
 * 撤销裁剪所需的两个数字，因此存储的矩形保持在页面坐标系
 * ——也就是它们实际绘制的坐标系。
 */
function pageSpaceBox(page: HTMLElement): Box {
  const strip = page.getBoundingClientRect();
  // 回退值让缺少这些属性的页面（或裸测试 DOM）保持裁剪功能出现前的行为。
  const width = Number(page.dataset.pageWidth) || strip.width;
  const offsetX = Number(page.dataset.pageOffsetX) || 0;
  return {
    left: strip.left - offsetX,
    top: strip.top,
    width,
    height: strip.height,
  };
}

export interface SelectionPayload {
  locator: number;
  quote: string;
  /**
   * 以阅读文本形式呈现的引文，当页面把非文本内容（页边行号）混入其中时。
   * 提问携带此字段；标注保留 `quote`。
   */
  text?: string;
  rects: NormalisedRect[];
  sourceAnchor?: string;
  selectors?: ReadingTextSelector[];
  /** 选区的视口坐标，用于弹层定位。 */
  anchor: { x: number; y: number };
}

export interface JumpRequest {
  locator: number;
  quote?: string;
  /** 每次请求都会变化，使同一目标的重复跳转仍能触发。 */
  nonce: number;
}

export interface PdfDocumentViewProps {
  materialId: string;
  unitCount: number;
  annotations: AnnotationItem[];
  jump: JumpRequest | null;
  highlightedAnnotationId?: string | null;
  onSelection: (payload: SelectionPayload | null) => void;
  onAnnotationClick?: (annotation: AnnotationItem) => void;
  onVisibleLocatorChange?: (locator: number) => void;
}

/**
 * 采用窗口化渲染的滚动 PDF 视图。
 *
 * 每一页从一开始就按真实高度布局（从第 1 页测量并随渲染逐步修正），
 * 因此滚动条是真实的，跳转到定位符无需渲染中间页面也能落在正确位置。
 * 只有视口附近的页面持有画布——否则一本 600 页的书在读者到达末页之前
 * 就会耗尽画布内存。
 */
export function PdfDocumentView({
  materialId,
  unitCount,
  annotations,
  jump,
  highlightedAnnotationId,
  onSelection,
  onAnnotationClick,
  onVisibleLocatorChange,
}: PdfDocumentViewProps) {
  const { t } = useTranslation();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  // 已加载的文档和加载错误都带有所属资料的标记，因此切换文档时通过
  // 推导使它们失效，而不是在 effect 内同步重置（那会级联触发一次渲染）。
  const [loaded, setLoaded] = useState<{
    materialId: string;
    doc: PdfDocument;
    ratio: number;
    /** 第 1 页在 `scale: 1` 下的宽度（PDF 点数）——"100%" 的基准。 */
    intrinsicWidth: number;
  } | null>(null);
  const [loadError, setLoadError] = useState<{
    materialId: string;
    message: string;
  } | null>(null);
  // 第 1 页的实测墨迹盒，在页面列表绘制前确定。Fit-text 会裁掉页面
  // 两侧边距，使每页比其 A4 占位更高（390px 视口上为 484px -> 706px）。
  // 先测量并以结果初始化页面，可将这一变化挡在布局之外。
  const [firstPageInk, setFirstPageInk] = useState<{
    materialId: string;
    box: NormalisedBox | null;
  } | null>(null);
  // 预测量只服务于首次绘制。之后切换缩放模式必须保留已挂载的页面
  // （及其滚动锚点）不动。固定的初始缩放本就拥有真实的页面盒，
  // 因此直接以已绘制状态启动。
  const [pagesPainted, setPagesPainted] = useState(
    () => !cropsPageMargins(loadPdfZoom()),
  );
  // 面板能分配给页面的宽度。页面自身宽度由它与缩放偏好推导而来，
  // 因此缩放变更永远不会被误判为尺寸变化。
  const [measuredWidth, setMeasuredWidth] = useState(0);
  // 从存储中惰性初始化：在 ResizeObserver 和文档加载器都运行之前，
  // 页面宽度保持 0、工具栏未挂载，存储的缩放无法触达服务端渲染。
  const [zoom, setZoom] = useState<PdfZoomPreference>(loadPdfZoom);
  // 为滚轮/按键处理器镜像 `zoom`，使其无需在每次手势帧重新注册
  // 就能读取偏好。
  const zoomRef = useRef<PdfZoomPreference>(DEFAULT_PDF_ZOOM);
  // 对手势稳定后的缩放做防抖写入。
  const settleRef = useRef<number | null>(null);
  // 待执行的防抖将要写入的值，供卸载时冲刷。
  const pendingSaveRef = useRef<PdfZoomPreference>(DEFAULT_PDF_ZOOM);
  const controlsHideRef = useRef<number | null>(null);
  // 无悬停能力的设备永远无法把指针移入显示区，工具栏将永久不可达：
  // 因此索性保持显示。读取时机与上面的缩放偏好同理，采用惰性读取。
  const [controlsVisible, setControlsVisible] = useState(
    () =>
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(hover: none)").matches,
  );
  // 滚轮监听器只注册一次，因此通过 ref 而非依赖获取最新的
  // `showControls`。
  const showControlsRef = useRef<(() => void) | null>(null);
  const pointerNearBottom = useRef(false);
  const overControls = useRef(false);
  const committedWidthRef = useRef(0);
  // 页面形状变化时（适配文字与适配页面之间切换）读者所看的位置，
  // 使页面高度在其下方变化时正在阅读的行保持不动。
  const modeAnchorRef = useRef<{ locator: number; fraction: number } | null>(null);
  const resizeAnchorRef = useRef<{
    doc: PdfDocument;
    locator: string;
    /** 锚定点在页面内部的纵向位置。 */
    fraction: number;
    /** 在页面宽度方向上的同一比例。 */
    xFraction: number;
    /** 该点距面板顶部与左缘的距离。 */
    viewportOffset: number;
    horizontalOffset: number;
  } | null>(null);
  const [visibleLocator, setVisibleLocator] = useState(1);
  // 读者点击的图片，等待全屏预览。
  const [zoomTarget, setZoomTarget] = useState<{
    locator: number;
    box: NormalisedBox;
  } | null>(null);
  // 出于同样的原因带上跳转的 nonce 标记：过期的闪烁不能比产生它的
  // 请求活得更久。
  const [flash, setFlash] = useState<{
    nonce: number;
    locator: number;
    rects: NormalisedRect[];
  } | null>(null);

  // 比组件存活更久的定时器会触发到已拆除的阅读器上，因此两者在此清除。
  // 保存防抖是冲刷而非丢弃：缩放后立即关闭面板的读者已经选定了尺寸，
  // 静默丢失意味着下次打开时旧尺寸会令其意外。卸载期间写入偏好无害
  // ——那正是他们刚刚选择的值。
  useEffect(() => {
    // 关闭标签页或手机退到后台不会卸载组件，因此下方的卸载冲刷不会执行，
    // 150ms 防抖窗口内改变的缩放会丢失。这些监听在退出路径上触发。
    const flush = () => {
      if (settleRef.current === null) return;
      clearTimeout(settleRef.current);
      settleRef.current = null;
      savePdfZoom(pendingSaveRef.current);
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onHide);
      flush();
      if (controlsHideRef.current !== null) {
        clearTimeout(controlsHideRef.current);
      }
      settleRef.current = null;
      controlsHideRef.current = null;
    };
  }, []);

  const doc = loaded?.materialId === materialId ? loaded.doc : null;
  const fallbackRatio =
    loaded?.materialId === materialId ? loaded.ratio : 1.414; // 测量前按 A4 处理
  const error = loadError?.materialId === materialId ? loadError.message : null;
  const intrinsicWidth =
    loaded?.materialId === materialId ? loaded.intrinsicWidth : 0;
  const cropsMargins = cropsPageMargins(zoom);
  useEffect(() => {
    if (!doc || !cropsMargins) return;
    let cancelled = false;
    void doc
      .getPage(1)
      .then((page) => measurePageInkBox(page, `${materialId}:1`))
      .then((box) => {
        if (cancelled) return;
        setFirstPageInk({ materialId, box });
        setPagesPainted(true);
      })
      .catch(() => {
        if (cancelled) return;
        setFirstPageInk({ materialId, box: null });
        setPagesPainted(true);
      });
    return () => {
      cancelled = true;
    };
  }, [cropsMargins, doc, materialId]);
  // 两种适配模式都以缩放前的宽度填满面板——区别在于填充物是页面还是
  // 其文本块。`fixed` 是页面实际尺寸的一个比例，因此面板宽度变化时
  // 它保持不动。
  const widthFor = useCallback(
    (preference: PdfZoomPreference) => {
      if (measuredWidth <= 0) return 0;
      return preference.mode === "fixed"
        ? zoomedPageWidth(
            intrinsicWidth,
            preference.scale,
            fallbackRatio,
            outputScale(),
          )
        : fittedPageWidth(measuredWidth);
    },
    [measuredWidth, intrinsicWidth, fallbackRatio],
  );
  const pageWidth = widthFor(zoom);
  const zoomPercent = effectiveZoomPercent(pageWidth, intrinsicWidth);
  const initialPageInk =
    cropsMargins && firstPageInk?.materialId === materialId
      ? firstPageInk.box
      : undefined;
  // 在墨迹盒确定之前，Fit text 没有真实的页面高度。为首次测量暂缓加载器，
  // 而不是先绘制较矮的 A4 页面再在读者眼皮底下拉高。页面列表绘制完成后，
  // 后续的模式切换会保留页面与锚点。
  const awaitingPageBox =
    !pagesPainted &&
    cropsMargins &&
    firstPageInk?.materialId !== materialId;
  // 页面的绘制比例，由已提交状态而非手势 ref 推导：渲染不得读取 ref，
  // 而这正是工具栏可用性所描述的值。做记忆化是因为编译器无法提升一个
  // 依赖与周围回调相同值的普通推导。

  // -- 页面尺寸模式 --------------------------------------------------------

  // 读者实际看到的每页比例，按定位符为键：整页绘制时为 1，裁掉自身
  // 边距时为 `visible / full`。渲染窗口持有视口之外的页面，因此各页的
  // 报告必须彼此区分——无标记的比例会让邻近页面覆盖读者眼前的页面，
  // 导致"+"反而缩小它。尚未报告的页面在 `currentZoomRatio` 中回退为 1。
  // 以状态而非 ref 保存：工具栏可用性由它推导，而写 ref 不会触发重渲染
  // ——由于比例在最后一次渲染后才到达，按钮保持可用（按下反而缩小页面）。
  const [cropRatios, setCropRatios] = useState<Map<number, number>>(
    () => new Map(),
  );
  const reportCropRatio = useCallback((locator: number, ratio: number) => {
    const safe = Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
    setCropRatios((current) => {
      if (current.get(locator) === safe) return current;
      const next = new Map(current);
      next.set(locator, safe);
      return next;
    });
  }, []);

  const renderedZoomRatio = useMemo(() => {
    if (zoom.mode === "fixed") {
      const actual = actualSizeWidth(intrinsicWidth);
      return actual > 0 && pageWidth > 0 ? pageWidth / actual : zoom.scale;
    }
    // 与 `currentZoomRatio` 相同的算法，不做钳制：被裁剪的页面绘制得比
    // 它填充的条带更大，超过上限时控件必须禁用，而不是提供一次缩小页面的按压。
    const fit = fitZoomRatio(pageWidth, intrinsicWidth);
    const cropRatio = cropRatios.get(visibleLocator) ?? 1;
    return cropRatio > 0 ? fit / cropRatio : fit;
  }, [zoom, pageWidth, intrinsicWidth, visibleLocator, cropRatios]);
  // 屏幕上实际的宽度。在裁剪模式下页面绘制得比裁切它的条带更宽，
  // 因此 `pageWidth` 并非读者所见尺寸，步进的可用性必须与真实值比较。
  const drawnWidth = useMemo(() => {
    if (zoom.mode === "fixed") return pageWidth;
    const cropRatio = cropRatios.get(visibleLocator) ?? 1;
    return cropRatio > 0 ? pageWidth / cropRatio : pageWidth;
  }, [zoom, pageWidth, visibleLocator, cropRatios]);

  /**
   * 读者当前所看的位置，在页面形状变化前捕获。
   *
   * 适配文字与适配页面会给每页不同的高度，若不这样做，
   * 切换时读者眼前的行会跳动。
   */
  const captureModeAnchor = useCallback(() => {
    const root = scrollRef.current;
    if (!root) return;
    const rootRect = root.getBoundingClientRect();
    for (const page of root.querySelectorAll<HTMLElement>("[data-reader-unit]")) {
      const rect = page.getBoundingClientRect();
      if (rect.height <= 0 || rect.bottom <= rootRect.top) continue;
      if (rect.top >= rootRect.bottom) break;
      modeAnchorRef.current = {
        locator: Number(page.dataset.readerUnit ?? "0"),
        fraction: Math.max(0, (rootRect.top - rect.top) / rect.height),
      };
      return;
    }
  }, []);

  // 新页面高度提交后恢复锚定的行。
  useLayoutEffect(() => {
    const anchor = modeAnchorRef.current;
    if (!anchor) return;
    modeAnchorRef.current = null;
    const root = scrollRef.current;
    if (!root) return;
    const page = root.querySelector<HTMLElement>(
      `[data-reader-unit="${anchor.locator}"]`,
    );
    if (!page) return;
    const pageRect = page.getBoundingClientRect();
    const rootRect = root.getBoundingClientRect();
    root.scrollTop = Math.max(
      0,
      pageRect.top - rootRect.top + root.scrollTop + anchor.fraction * pageRect.height,
    );
  }, [zoom.mode]);

  // -- 文档 ----------------------------------------------------------------

  useEffect(() => {
    let cancelled = false;
    // 拥有 `destroy()` 的是加载任务而非文档代理，销毁它才会释放
    // worker 端口与缓冲的文件。
    let task: { destroy: () => Promise<void> } | null = null;

    (async () => {
      try {
        const pdfjs = await loadPdfjs();
        const loadingTask = pdfjs.getDocument({
          url: rawMaterialUrl(materialId),
          // 当 PDF 使用 JPEG2000 或其他无法在纯 JS 中解码的格式时，
          // PDF.js 会从这些资源加载 OpenJPEG/JBIG2/QCMS。
          wasmUrl: pdfjsWasmUrl(),
          // CID 字体（大多数 CJK 文档）通过 PDF.js 的预定义字符映射转换；
          // 缺少此项时字体会被丢弃，其文本片段从画布和文本层双双消失。
          cMapUrl: pdfjsCMapUrl(),
          cMapPacked: true,
          // 原始内容路由与其他 API 路由一样受会话 cookie 保护；
          // pdf.js 自行发起请求，因此需要显式告知。
          withCredentials: true,
          // pdf.js 默认以 64 KB 区段请求文件。在应用代理之后每个区段都是
          // 一次完整请求，浏览器同时最多六个，几 MB 的论文在页面可以绘制
          // 之前就排起了几十个请求。1 MB 区段用少量请求取回相同的字节。
          rangeChunkSize: 1 << 20,
        });
        task = loadingTask;
        const opened: PdfDocument = await loadingTask.promise;
        if (cancelled) return;
        const first = await opened.getPage(1);
        const viewport = first.getViewport({ scale: 1 });
        if (cancelled) return;
        setLoaded({
          materialId,
          doc: opened,
          ratio: viewport.width > 0 ? viewport.height / viewport.width : 1.414,
          // 回退到 Letter：612pt 是多数未上报尺寸的文档实际采用的宽度。
          intrinsicWidth: viewport.width || 612,
        });
      } catch (caught) {
        if (cancelled) return;
        setLoadError({
          materialId,
          message:
            caught instanceof Error
              ? caught.message
              : t("This document could not be opened."),
        });
      }
    })();

    return () => {
      cancelled = true;
      // 释放 worker 持有的文件副本；否则每个打开的文档都会在整个会话期间
      // 泄漏一个 worker 端口。
      void task?.destroy();
    };
  }, [materialId, t]);

  // -- 宽度 ----------------------------------------------------------------

  useLayoutEffect(() => {
    committedWidthRef.current = pageWidth;
    const anchor = resizeAnchorRef.current;
    resizeAnchorRef.current = null;
    const root = scrollRef.current;
    if (!root || !anchor || anchor.doc !== doc) return;
    const page = root.querySelector<HTMLElement>(
      `[data-reader-unit="${anchor.locator}"]`,
    );
    if (!page) return;
    const rect = page.getBoundingClientRect();
    const rootRect = root.getBoundingClientRect();
    // 在新页面高度提交后、绘制之前恢复，以免可见定位符 effect 以旧的
    // 像素滚动位置报告页面。
    root.scrollTop = Math.max(
      0,
      root.scrollTop +
        rect.top -
        rootRect.top +
        anchor.fraction * rect.height -
        anchor.viewportOffset,
    );
    // 横向做同样的运算：放大超过面板宽度的页面也会横向滚动——这正是
    // 缩放的意义——只恢复纵向轴会让每一列在每次缩放后弹回左缘。
    // 页面的 CSS 宽度在各页之间共享，但仍会随缩放变化，因此横向偏移
    // 必须重新推导，而不是放任不管。
    root.scrollLeft = Math.max(
      0,
      root.scrollLeft +
        rect.left -
        rootRect.left +
        anchor.xFraction * rect.width -
        anchor.horizontalOffset,
    );
  }, [doc, pageWidth]);

  /**
   * 记住屏幕上不可移动的那个点。
   *
   * 无 `clientY` 时锚点为视口顶缘——面板尺寸调整一贯如此。有 `clientY`
   * 时锚点为指针——缩放手势需要它，让页面背离读者光标生长，而不是
   * 跳到文档的另一处。`clientX` 是横向的同一思想：放大后的页面会横向
   * 溢出面板，没有 x 锚点时每一列会在每次手势后弹回左缘。
   */
  const captureAnchor = useCallback(
    (clientY?: number, clientX?: number) => {
      const root = scrollRef.current;
      if (!root || !doc) return;
      const rootRect = root.getBoundingClientRect();
      const y = clientY ?? rootRect.top;
      const x = clientX ?? rootRect.left;
      const pages = root.querySelectorAll<HTMLElement>("[data-reader-unit]");
      for (const page of pages) {
        const rect = page.getBoundingClientRect();
        if (rect.height <= 0 || rect.bottom <= y) continue;
        if (rect.top >= rootRect.bottom) break;
        // 页面坐标中的点，加上该页面上方的任何内边距/间隙。
        // 合并通知会保留此锚点，直到宽度提交。
        //
        // 当目标位于本页上方时——面板调整后视口中出现间隙或文档自身的
        // 顶部内边距——锚点是页面顶缘，而非页内某点。`Math.max` 同时
        // 表达两种情况：锚点绝不会浮到所属页面之上。
        const anchorY = Math.max(y, rect.top);
        // 横向做同样的钳制，外加纵向不需要的一条：窄于面板的页面会让指针
        // 落在页面两侧的"桌面"上，因此比例被固定在页面自身的边缘。
        // 当指针完全不在纸面上时，锚定最近的边缘正是"页面背离此处生长"
        // 的含义。
        const anchorX = Math.max(x, rect.left);
        resizeAnchorRef.current = {
          doc,
          locator: page.dataset.readerUnit!,
          fraction: Math.max(0, (anchorY - rect.top) / rect.height),
          xFraction:
            rect.width > 0
              ? Math.min(1, Math.max(0, (anchorX - rect.left) / rect.width))
              : 0,
          viewportOffset: Math.max(0, anchorY - rootRect.top),
          horizontalOffset: Math.max(0, anchorX - rootRect.left),
        };
        return;
      }
    },
    [doc],
  );

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const measure = () => {
      // 为滚动条槽和页面自身边距留出空间。
      const available = element.clientWidth - READER_WIDTH_INSET;
      const fitWidth = fittedPageWidth(available);
      if (fitWidth === committedWidthRef.current) {
        // 尺寸调整可能在 React 渲染前就回到已提交宽度。
        // 不要留下未使用的锚点去覆盖之后的用户滚动。
        resizeAnchorRef.current = null;
      } else if (doc && !resizeAnchorRef.current) {
        captureAnchor();
      }
      setMeasuredWidth(available);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [doc, captureAnchor]);

  // -- 缩放 ----------------------------------------------------------------

  // 让 ref 与状态保持同步；`applyZoom` 也会立即写入它，
  // 使同一帧内的第二次手势从新值出发。
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  const applyZoom = useCallback(
    (next: PdfZoomPreference, clientY?: number, clientX?: number) => {
      if (cropsPageMargins(next) !== cropsPageMargins(zoomRef.current)) {
        // 页面改变的是高度而非宽度，因此下方基于宽度的恢复不会执行：
        // 改为在此锚定行。任何仍保留的宽度锚点都属于即将离开的布局——
        // 让它与当前锚点一并应用正是模式切换跳动两次的原因。
        resizeAnchorRef.current = null;
        if (clientY === undefined) {
          // 无指针：面板调整或菜单选择，此时视口顶行是唯一有意义的锚点。
          captureModeAnchor();
        } else {
          // 从默认裁剪模式发起的手势仍知道读者指向何处。改为锚定顶行会让
          // 第一次 ⌘+/捏合/ctrl+滚轮表现为跳动而非从光标处放大，
          // 且完全丢失横向偏移。
          captureAnchor(clientY, clientX);
        }
      } else {
        captureAnchor(clientY, clientX);
      }
      // 恢复 effect 只在其监视的布局提交时运行。在 MIN_PAGE_WIDTH 下限或
      // 400% 上限处，请求宽度就是已提交宽度，因此不会有任何东西消费上面
      // 捕获的锚点：它滞留在 ref 中，直到之后的某次尺寸调整或模式切换
      // 应用它，把读者猛拉回本次手势指向的位置。丢弃它。
      if (widthFor(next) === committedWidthRef.current) {
        resizeAnchorRef.current = null;
      }
      setZoom(next);
      zoomRef.current = next;
      if (settleRef.current !== null) clearTimeout(settleRef.current);
      pendingSaveRef.current = next;
      settleRef.current = window.setTimeout(() => {
        settleRef.current = null;
        savePdfZoom(next);
      }, 150);
    },
    [captureAnchor, captureModeAnchor, widthFor],
  );

  /** 页面当前的绘制比例，作为单次步进的基准。 */
  const currentZoomRatio = useCallback(() => {
    const current = zoomRef.current;
    // `fixed` 报告实际落地的值而非请求值：画布预算会钳制绘制宽度，
    // 若从请求比例开始步进就会跳过那些画不出任何差异的档位。
    // `steppedPdfZoomByWidth` 随后跨过被预算压平的系数。
    if (current.mode === "fixed") {
      const actual = actualSizeWidth(intrinsicWidth);
      if (actual > 0 && pageWidth > 0) return pageWidth / actual;
      return current.scale;
    }
    // 被裁剪的页面绘制得比它填充的条带更大：条带是页面的 `cropRatio`，
    // 因此绘制尺寸为 fit / cropRatio。该比例取自可见页面报告的值，
    // 而不是最后发言的任意页面。
    const fit = fitZoomRatio(pageWidth, intrinsicWidth);
    const cropRatio = cropRatios.get(visibleLocator) ?? 1;
    const drawn = cropRatio > 0 ? fit / cropRatio : fit;
    // 刻意不做钳制：宽面板中的小页面绘制比例可以超过 400%，在这里钳制
    // 会丢掉它——步进随后请求 400%，比屏幕上的实际值更小，于是"放大"
    // 反而缩小了页面。超过上限时由步进逻辑自行决定如何处理。
    return drawn;
  }, [pageWidth, intrinsicWidth, visibleLocator, cropRatios]);

  const zoomBy = useCallback(
    (direction: 1 | -1, clientY?: number, clientX?: number) => {
      const current = currentZoomRatio();
      const next = steppedPdfZoomByWidth(
        current,
        direction,
        intrinsicWidth,
        fallbackRatio,
        outputScale(),
      );
      // 超过上限后没有更大的档位可到达，步进结果原样返回。此时仍切换到
      // `fixed` 会按 400% 重绘页面——比读者正在看的裁剪视图更小——
      // 于是"放大"反而缩小页面。保持模式不变。
      if (direction === 1 && next === current) return;
      applyZoom({ mode: "fixed", scale: next }, clientY, clientX);
    },
    [applyZoom, currentZoomRatio, intrinsicWidth, fallbackRatio],
  );

  // -- 缩放栏可见性 --------------------------------------------------------

  const showControls = useCallback(() => {
    if (controlsHideRef.current !== null) clearTimeout(controlsHideRef.current);
    setControlsVisible(true);
  }, []);

  const scheduleControlsHide = useCallback(() => {
    if (controlsHideRef.current !== null) clearTimeout(controlsHideRef.current);
    if (pointerNearBottom.current || overControls.current) return;
    controlsHideRef.current = window.setTimeout(
      () => setControlsVisible(false),
      420,
    );
  }, []);

  const handleControlsActive = useCallback(
    (active: boolean) => {
      overControls.current = active;
      if (active) showControls();
      else scheduleControlsHide();
    },
    [showControls, scheduleControlsHide],
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const rect = event.currentTarget.getBoundingClientRect();
      pointerNearBottom.current = event.clientY >= rect.bottom - 72;
      if (pointerNearBottom.current) showControls();
      else scheduleControlsHide();
    },
    [showControls, scheduleControlsHide],
  );

  const handlePointerLeave = useCallback(() => {
    pointerNearBottom.current = false;
    scheduleControlsHide();
  }, [scheduleControlsHide]);

  // Ctrl+滚轮——以及在 macOS 上被 Chromium 报告为同一事件的触控板捏合。
  // 以非被动方式注册，否则面板会纵向滚动而不是缩放。
  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      showControlsRef.current?.();
      const unit =
        event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? node.clientHeight
            : 1;
      // 单次滚轮滚动可能上报数百像素；对指数设上限可防止一格跳过半程。
      const delta = Math.max(-40, Math.min(40, event.deltaY * unit));
      // 手势乘以的是屏幕上实际的比例而非存储的请求：`currentZoomRatio`
      // 报告落地值，因此即使预算钳制了页面，一格滚动也是一次可见变化。
      applyZoom(
        {
          mode: "fixed",
          scale: clampPdfZoom(currentZoomRatio() * Math.exp(-delta * 0.01)),
        },
        event.clientY,
        event.clientX,
      );
    };
    node.addEventListener("wheel", onWheel, { passive: false });

    // Safari 把触控板捏合上报为元素上的 `gesturestart`/`gesturechange`，
    // 而非 ctrl+滚轮，因此缺少这些监听时浏览器会缩放整个页面，
    // 面板永远看不到该手势。非被动注册以便取消默认行为；在把捏合上报为
    // 滚轮的浏览器上缩放由上面的滚轮处理器驱动，Safari 上则不驱动——
    // 手势被取消，而不是半吊子支持。
    const onGesture = (event: Event) => event.preventDefault();
    node.addEventListener("gesturestart", onGesture, { passive: false });
    node.addEventListener("gesturechange", onGesture, { passive: false });

    return () => {
      node.removeEventListener("wheel", onWheel);
      node.removeEventListener("gesturestart", onGesture);
      node.removeEventListener("gesturechange", onGesture);
    };
  }, [applyZoom, currentZoomRatio]);

  useEffect(() => {
    showControlsRef.current = showControls;
  }, [showControls]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const root = scrollRef.current;
      // 缩放栏是滚动根的兄弟节点，根上的 `:hover` 与根内的 `activeElement`
      // 都覆盖不到它：点击 Zoom 后快捷键失效，直到指针重新移回页面上。
      // 缩放栏属于阅读器的一部分——其上的指针已经通过 `overControls`
      // 上报，其内的焦点在此匹配。
      const controls = document.querySelector<HTMLElement>(
        "[data-pdf-zoom-controls]",
      );
      const focused = document.activeElement;
      const action = pdfZoomShortcut({
        key: event.key,
        modifier: event.metaKey || event.ctrlKey,
        editableTarget: isEditableTarget(event.target),
        readerHovered:
          (root?.matches(":hover") ?? false) || overControls.current,
        readerFocused:
          Boolean(root && root.contains(focused)) ||
          Boolean(controls && focused && controls.contains(focused)),
      });
      if (!action) return;
      event.preventDefault();
      if (action === "increase") zoomBy(1);
      if (action === "decrease") zoomBy(-1);
      if (action === "reset") applyZoom(DEFAULT_PDF_ZOOM);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [applyZoom, zoomBy]);

  // -- 屏幕上显示的是哪一页 --------------------------------------------------

  /**
   * 直接测量滚动位置，据此跟踪屏幕上的页面。
   *
   * 刻意不用 `IntersectionObserver`。那是第一版实现，它在某些嵌入式浏览器中
   * 完全不触发——渲染窗口于是静默冻结在第 1 页，滚动到第 10 页只会永远看到
   * 空白占位。在节流的滚动事件上做矩形运算没有这种依赖，
   * "哪一页覆盖了视口的最大部分"正是它能直接回答的问题。
   */
  useEffect(() => {
    const root = scrollRef.current;
    if (!root || !doc) return;

    let frame = 0;
    const measure = () => {
      frame = 0;
      const rootRect = root.getBoundingClientRect();
      const pages = root.querySelectorAll<HTMLElement>("[data-reader-unit]");
      let best: { locator: number; covered: number } | null = null;
      for (const page of pages) {
        const rect = page.getBoundingClientRect();
        const covered =
          Math.min(rect.bottom, rootRect.bottom) -
          Math.max(rect.top, rootRect.top);
        if (covered <= 0) continue;
        const locator = Number(page.dataset.readerUnit ?? "0");
        if (!locator) continue;
        if (!best || covered > best.covered) best = { locator, covered };
      }
      if (best)
        setVisibleLocator((current) =>
          current === best.locator ? current : best.locator,
        );
    };

    const onScroll = () => {
      // 每帧只测量一次：快速滑动会触发几十次 scroll，
      // 而每次测量都要遍历所有页面元素。
      if (!frame) frame = window.requestAnimationFrame(measure);
    };

    measure();
    root.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      root.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [doc, unitCount, pageWidth]);

  useEffect(() => {
    onVisibleLocatorChange?.(visibleLocator);
  }, [visibleLocator, onVisibleLocatorChange]);

  /**
   * 哪些页面持有画布：视口附近的页面，加上未完成的跳转目标附近。
   *
   * 跳转锚点很重要——跳转到远处页面必须先渲染它，才能在其文本层中
   * 检索引文；若先等待平滑滚动把它带入视野，检索会超时。
   */
  const isActive = useCallback(
    (locator: number) => {
      const near = (anchor: number) =>
        Math.abs(locator - anchor) <= RENDER_MARGIN;
      return near(visibleLocator) || (jump ? near(jump.locator) : false);
    },
    [visibleLocator, jump],
  );

  // -- 跳转 ----------------------------------------------------------------

  const scrollToLocator = useCallback((locator: number) => {
    const root = scrollRef.current;
    if (!root) return false;
    const target = root.querySelector<HTMLElement>(
      `[data-reader-unit="${locator}"]`,
    );
    if (!target) return false;
    // 用测量值而非 `offsetTop`：最近的定位祖先是阅读器外壳（绝对定位），
    // 不是这个滚动容器，因此 `offsetTop` 会偏差一个头部高度。矩形运算
    // 不依赖 offset-parent 链，上方界面变化时也不会漂移。
    const top =
      target.getBoundingClientRect().top -
      root.getBoundingClientRect().top +
      root.scrollTop -
      PAGE_GAP;
    // 直接赋值，绝不使用动画。程序化平滑滚动在某些嵌入式浏览器中静默无效，
    // CSS 的 `scroll-behavior` 会让这里的赋值继承同样的失败——毫无反应的
    // 引用跳转远比不平滑的跳转糟糕。
    root.scrollTop = Math.max(0, top);
    return true;
  }, []);

  const handleInternalLinkClick = useCallback(
    (targetLocator: number) => {
      const clamped = Math.min(Math.max(1, targetLocator), unitCount);
      onSelection(null);
      setVisibleLocator(clamped);
      if (!scrollToLocator(clamped)) {
        window.setTimeout(() => {
          scrollToLocator(clamped);
        }, 0);
      }
    },
    [unitCount, onSelection, scrollToLocator],
  );

  useEffect(() => {
    if (!jump || !doc) return;
    const locator = Math.min(Math.max(1, jump.locator), unitCount);
    const nonce = jump.nonce;
    const quote = jump.quote;
    let cancelled = false;
    let timer: number | undefined;

    // 滚动与检索都等待一帧：跳转可能刚扩大了渲染窗口，目标页需要先
    // 出现在 DOM 中。
    let scrollTries = 0;
    const run = () => {
      if (cancelled) return;
      if (!scrollToLocator(locator)) {
        // 跳转扩大渲染窗口后，页面 div 可能一帧内还不在 DOM 中。设有上限，
        // 永不出现的定位符（例如文档被截断）不会无限循环。
        scrollTries += 1;
        if (scrollTries <= 20) timer = window.setTimeout(run, 120);
        return;
      }
      if (!quote) return;
      let attempts = 0;
      const findQuote = () => {
        if (cancelled) return;
        attempts += 1;
        const root = scrollRef.current;
        const page = root?.querySelector<HTMLElement>(
          `[data-reader-unit="${locator}"]`,
        );
        const layer = page?.querySelector<HTMLElement>(".textLayer");
        if (layer && layer.childElementCount > 0) {
          const range = domRangeForQuote(layer, quote);
          if (range && page) {
            // 页面坐标系而非条带坐标系：闪烁与已存标注一样绘制在整页表面上。
            const rects = normaliseRects(
              [...range.getClientRects()],
              pageSpaceBox(page),
            );
            if (rects.length) {
              setFlash({ nonce, locator, rects });
              return;
            }
          }
        }
        // 未命中时继续尝试而非放弃：文本层是渐进填充的，"已有子节点"
        // 不等于"全部就绪"——若把第一次非空轮询当作最终结果，跨过尚未
        // 渲染 span 的引文就会永久丢失。设有上限，真正不在页面上的引文
        // （图片说明、扫描件）会停止轮询；页面仍会滚动进入视野，
        // 这已是本次请求中有用的部分。
        if (attempts < 25) timer = window.setTimeout(findQuote, 120);
      };
      timer = window.setTimeout(findQuote, 140);
    };
    timer = window.setTimeout(run, 0);

    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [jump, doc, unitCount, scrollToLocator]);

  // 带上产生它的 nonce 标记，前一次跳转的高亮通过推导被取代——不需要
  // 定时器，过期高亮也不可能比产生它的请求活得更久。在此之前标注本身
  // 一直存在；至于它为何不淡出，见 `dt-reader-flash` 的样式规则。
  const activeFlash =
    flash && jump && flash.nonce === jump.nonce ? flash : null;

  // -- 选区 ----------------------------------------------------------------

  const handlePointerUp = useCallback(() => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
      onSelection(null);
      return;
    }
    const range = selection.getRangeAt(0);
    const root = scrollRef.current;
    if (!root || !root.contains(range.commonAncestorContainer)) {
      onSelection(null);
      return;
    }
    const quote = cleanQuote(selection.toString());
    if (!quote) {
      onSelection(null);
      return;
    }

    // 把选区归属到它起始的页面，并按该页面的盒子测量，
    // 使矩形位于其自身的归一化坐标系中。
    const startElement =
      range.startContainer.nodeType === Node.ELEMENT_NODE
        ? (range.startContainer as HTMLElement)
        : range.startContainer.parentElement;
    const page = startElement?.closest<HTMLElement>("[data-reader-unit]");
    const locator = locatorOfSelection([
      Number(page?.dataset.readerUnit ?? "0") || null,
    ]);
    if (!page || !locator) {
      onSelection(null);
      return;
    }

    const clientRects = [...range.getClientRects()];
    // 页面坐标系：裁剪后页面的条带窄于绘制标注的页面，
    // `data-page-width`/`data-page-offset-x` 负责把条带像素换算回页面比例。
    const rects = normaliseRects(clientRects, pageSpaceBox(page));
    if (!rects.length) {
      onSelection(null);
      return;
    }
    const last = clientRects[clientRects.length - 1];
    const text = selectionTextWithoutLineNumbers(range);
    onSelection({
      locator,
      quote,
      ...(text ? { text } : {}),
      rects,
      anchor: { x: last.left + last.width / 2, y: last.top },
    });
  }, [onSelection]);

  // -- 渲染 ----------------------------------------------------------------

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-8 text-center">
        <p className="text-[13px] font-medium text-[var(--foreground)]">
          {t("This document could not be opened.")}
        </p>
        <p className="max-w-[420px] text-[12px] text-[var(--muted-foreground)]">
          {error}
        </p>
      </div>
    );
  }

  return (
    <div className="relative h-full">
      <div
        ref={scrollRef}
        // 键盘用户必须能到达并滚动文档。`0`（而非 `-1`）把滚动口纳入
        // Tab 顺序；region 名称告诉屏幕阅读器可滚动区域的内容。
        tabIndex={0}
        role="region"
        aria-label={t("Document")}
        onPointerDown={() => scrollRef.current?.focus({ preventScroll: true })}
        onMouseUp={handlePointerUp}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        // 页面所在的"桌面"。这里原先写的是 `bg-[var(--muted)]/40`，但在此
        // 编译后什么都不剩——var() 颜色没有可供 `/NN` 修饰符取用的通道，
        // 规则被丢弃，桌面渲染成了与纸面相同的白色。`--secondary` 正是
        // 为此准备的令牌：比页面退后一步的颜色。
        //
        // 用 `overflow-auto` 而非 `overflow-y-auto`：放大超过面板宽度的页面
        // 会横向溢出，只允许纵向滚动的容器会裁掉它，右边的栏将无法到达。
        className="dt-reader-scroll h-full overflow-auto overscroll-contain bg-[var(--secondary)] px-6 py-4"
      >
        {!doc || awaitingPageBox ? (
          <div className="flex h-full items-center justify-center gap-2 text-[12px] text-[var(--muted-foreground)]">
            <Loader2 size={14} className="animate-spin" />
            {t("Opening document…")}
          </div>
        ) : (
          // 不用 `items-center`：当页面宽于面板时，居中的 flex 子项会向两侧
          // 溢出，左半边变得不可达。每页自带 `mx-auto`，一旦剩余空间为负，
          // 自动边距解析为零——于是页面从左缘开始，横向滚动条能到达其远端。
          <div className="flex flex-col" style={{ gap: PAGE_GAP }}>
            {Array.from({ length: unitCount }, (_, index) => index + 1).map(
              (locator) => (
                <PdfPage
                  key={locator}
                  doc={doc}
                  locator={locator}
                  width={pageWidth}
                  fallbackRatio={fallbackRatio}
                  active={isActive(locator)}
                  retain={Math.abs(locator - visibleLocator) <= RETAIN_MARGIN || isActive(locator)}
                  annotations={annotations}
                  initialInkBox={locator === 1 ? initialPageInk : undefined}
                  highlightedAnnotationId={highlightedAnnotationId}
                  flashRects={
                    activeFlash?.locator === locator
                      ? activeFlash.rects
                      : undefined
                  }
                  onAnnotationClick={onAnnotationClick}
                  cropMargins={cropsMargins}
                  onCropRatio={reportCropRatio}
                  inkKey={`${materialId}:${locator}`}
                  onImageClick={(targetLocator, box) =>
                    setZoomTarget({ locator: targetLocator, box })
                  }
                  onInternalLinkClick={handleInternalLinkClick}
                />
              ),
            )}
          </div>
        )}
      </div>

      {zoomTarget && doc && (
        <PdfImageZoomOverlay
          // 换图时重新挂载，使其画布从干净状态开始。
          key={`${zoomTarget.locator}:${zoomTarget.box.x0}:${zoomTarget.box.y0}:${zoomTarget.box.x1}:${zoomTarget.box.y1}`}
          doc={doc}
          locator={zoomTarget.locator}
          box={zoomTarget.box}
          onClose={() => setZoomTarget(null)}
        />
      )}


      {doc && (
        <PdfZoomControls
          preference={zoom}
          effectivePercent={zoomPercent}
          visible={controlsVisible}
          // 向按钮调用的同一函数询问，因此控件恰好在按压后绘制宽度不变时
          // 处于禁用状态。
          canZoomIn={canStepPdfZoom(
            1,
            renderedZoomRatio,
            intrinsicWidth,
            fallbackRatio,
            outputScale(),
            pageWidth,
          )}
          percentFor={(scale) =>
            effectiveZoomPercent(
              zoomedPageWidth(intrinsicWidth, scale, fallbackRatio, outputScale()),
              intrinsicWidth,
            )
          }
          canZoomOut={canStepPdfZoom(
            -1,
            renderedZoomRatio,
            intrinsicWidth,
            fallbackRatio,
            outputScale(),
            drawnWidth,
          )}
          onActiveChange={handleControlsActive}
          onZoomIn={() => zoomBy(1)}
          onZoomOut={() => zoomBy(-1)}
          onSelect={applyZoom}
          onReset={() => applyZoom(DEFAULT_PDF_ZOOM)}
        />
      )}
    </div>
  );
}

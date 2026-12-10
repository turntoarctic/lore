import lazyComponent from "@/router/lazy-component";
import { browserStorage } from "@/core/storage";
import Tooltip from "@/core/ui/Tooltip";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  Crosshair,
  Download,
  FileText,
  MoreHorizontal,
  Loader2,
  History,
  PanelRightClose,
  PanelRightOpen,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useReading } from "@/providers/ReadingContext";
import {
  READER_ACTION_EVENT,
  READER_TURN_END_EVENT,
  type ReaderActionPayload,
} from "@/utils/reading-reader-action";
import { scopedUrl } from "@/utils/workspace-scope";
import { citationTargetFromHref, readingPassageHref } from "@/utils/reading-citations";
import {
  fetchExport,
  getMaterial,
  getReadingPosition,
  saveReadingPosition,
  type AnnotationColor,
  type AnnotationItem,
  type MaterialDetail,
  type ReadingBookmark,
} from "@/utils/reading-api";
import { AnnotationList } from "./AnnotationList";
import { AnnotationPopover, type PopoverAiAction } from "./AnnotationPopover";
import { passagePrompts } from "@/utils/reading-passage-prompts";
import {
  PdfDocumentView,
  type JumpRequest,
  type SelectionPayload,
} from "./PdfDocumentView";
import { ReadingExtensionBar } from "./ReadingExtensionBar";
import {
  READER_ASK_EVENT,
  useReadingActions,
  type ReadingActionEntry,
} from "./reading-actions-context";
import {
  useWorkspaceMenuSection,
  type WorkspaceMenuItem,
} from "./workspace-menu-context";
import { TextUnitView, unitLabel } from "./TextUnitView";
import type { ReaderHeading } from "@/utils/reading-outline";
import {
  EMPTY_READING_HISTORY,
  loadReadingHistory,
  moveReadingHistory,
  pushReadingLocation,
  replaceCurrentReadingLocation,
  saveReadingHistory,
  selectReadingHistoryIndex,
  type ReadingLocationEntry,
  type ReadingLocationHistory,
} from "@/utils/reading-location-history";

function EpubLoading() {
  const { t } = useTranslation();
  return (
    <div role="status" aria-label={t("Loading")} className="flex h-full items-center justify-center">
      <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin text-[var(--muted-foreground)]" />
    </div>
  );
}

const EpubDocumentView = lazyComponent(
  () => import("./EpubDocumentView").then(module => module.EpubDocumentView),
  { ssr: false, loading: EpubLoading },
);

/** 阅读器派发的事件，用选区预填输入框。 */
export { READER_ASK_EVENT } from "./reading-actions-context";
const AUTO_JUMP_KEY = "dt.reader.autoJump";

function locationEntry(
  material: MaterialDetail,
  locator: number,
): ReadingLocationEntry {
  return {
    materialId: material.material_id,
    locator,
    title: material.title || material.filename,
    source: {
      filename: material.filename,
      unit: material.unit,
      mime: material.mime,
      renderMode: material.render_mode,
    },
  };
}

export interface ReaderPaneProps {
  onClose: () => void;
  sessionId?: string | null;
  /** 来自工作区源文件大纲的用户主动导航。 */
  externalJump?: JumpRequest | null;
  /**
   * 文本视图在打开单元中发现的标题。只有渲染后的文档知道它们，
   * 而读者是在工作区导航器里寻找结构——因此向上上报，
   * 而不是在此显示。
   */
  onHeadingsChange?: (headings: ReaderHeading[]) => void;
  onActiveHeadingChange?: (headingId: string | null) => void;
  /** 导航器要求滚动到的标题。 */
  headingJump?: {
    id: string;
    nonce: number;
    locator?: number;
    sourceHref?: string;
  } | null;
  /**
   * 本资料中收藏的位置。由工作区持有，因为大纲面板负责列出它们，
   * 本工具栏只需回答"我当前页是否在其中？"——见 `useReadingWorkspace`。
   */
  bookmarks?: ReadingBookmark[];
  onToggleBookmark?: (locator: number, label?: string) => void;
  /**
   * 读者当前在资料中的位置。
   *
   * 只有渲染后的文档知道它，而工作区正是需要它的地方：大纲面板会高亮
   * 读者所在的行。媒体舞台一直在上报；文档界面此前没有，因此在 EPUB、
   * PDF 或 Markdown 上，大纲停留在最后一次点击的行，
   * 而标题栏的页码不断上涨（#1447）。
   */
  onLocatorChange?: (locator: number) => void;
  /**
   * 面板是否在文档旁显示自己的标注栏。工作区会将其关闭，改为在导航器中
   * 列出笔记：在页面与对话伙伴之间加第四栏，会让页面本身成为屏幕上
   * 最窄的东西。
   */
  ownAnnotationList?: boolean;
  /**
   * 宿主提供标题栏时文档标题行的去处。工作区提供自己的顶栏，
   * 让标题、位置与书签与集合同一行显示，而不是在下面再出现一条横带。
   * 没有时该行就在这里渲染，位于面板顶部。
   */
  headSlot?: HTMLElement | null;
}

/**
 * 阅读工作区的文档界面，带有自己的标注。
 * 源文件导航、标签页和大纲由工作区外壳持有——本组件渲染一个打开的
 * 文档以及锚定其上的一切。
 *
 * 两个行为值得特别说明，因为它们是明确的产品决策而非默认值：
 *
 * * **自动跳转是用户拥有的开关，不是限流。** 智能体可以随意调用
 *   `reader_goto`——每讨论一段调用一次正是预期用法。开关打开时，
 *   视图跟随每一次调用，读者看着模型阅读。关闭时跳转被忽略，
 *   回答中的引用仍可点击，用户始终掌控自己的滚动位置。该偏好跨会话持久化。
 * * **标注是乐观更新的。** 高亮在划下的一刻出现，写入返回时与服务端的
 *   记录对齐；写入失败则将其移除并显示错误。等一个来回才显示墨迹，
 *   会让高亮显得坏掉了。
 */
export function ReaderPane({
  onClose,
  sessionId,
  externalJump = null,
  onHeadingsChange,
  onActiveHeadingChange,
  headingJump = null,
  bookmarks = [],
  onToggleBookmark,
  onLocatorChange,
  ownAnnotationList = true,
  headSlot = null,
}: ReaderPaneProps) {
  const { t, i18n } = useTranslation();
  // 文档与标注保存在 provider（工作区布局）中，因此能挺过发送第一条
  // 消息引发的重新挂载。
  const {
    material,
    annotations,
    loading: loadingMaterial,
    error: notice,
    openMaterial,
    closeMaterial,
    saveMark,
    removeMark,
    mergeMark,
    dismissError,
    setError,
    reportViewport,
  } = useReading();

  const [activeAnnotationId, setActiveAnnotationId] = useState<string | null>(
    null,
  );
  const [selection, setSelection] = useState<SelectionPayload | null>(null);
  // 标注弹层是否显示，与"是否存在选区"分开保存。两者过去是同一个标志，
  // 而弹层会在文档级捕获阶段的 `pointerdown` 上自行关闭——于是按下
  // 工具栏按钮时 `selection` 在 click 落地前就被清空，React 把按钮重渲染为
  // `disabled`（全部四个依赖选区的操作都声明了 `requires: ["selection"]`），
  // 浏览器随后拒绝向禁用控件派发激活序列的其余部分。没有请求、没有
  // 加载指示、没有错误：引导我 / 翻译成英文 / 翻译成中文 / 解释词汇
  // 自工具栏上线以来一直无法用指针触达。
  const [popoverOpen, setPopoverOpen] = useState(false);

  /** 打开选区的唯一入口，避免弹层状态失步。 */
  const openSelection = useCallback((payload: SelectionPayload | null) => {
    setSelection(payload);
    setPopoverOpen(payload !== null);
  }, []);

  /** 彻底丢弃选区——它已过期，不只是失焦。 */
  const clearSelection = useCallback(() => {
    setSelection(null);
    setPopoverOpen(false);
  }, []);
  const [jump, setJump] = useState<JumpRequest | null>(null);
  // `null` = 跟随文档：面板有内容时才显示。空面板是页面旁边一整列的
  // 空白，看起来像布局错误而不是功能入口。显式的 true/false 表示用户
  // 已做决定，此后以用户的决定为准。
  const [annotationPanel, setAnnotationPanel] = useState<boolean | null>(null);
  const [autoJump, setAutoJump] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [currentLocator, setCurrentLocator] = useState(1);
  const [epubPosition, setEpubPosition] = useState<{
    materialId: string; percentage: number | null;
  } | null>(null);
  const handleEpubProgress = useCallback((percentage: number | null) => {
    if (material) setEpubPosition({ materialId: material.material_id, percentage });
  }, [material]);
  const nonceRef = useRef(0);
  const headingLocatorRef = useRef(1);
  const jumpMaterialIdRef = useRef<string | null>(null);
  const [locationHistory, setLocationHistory] =
    useState<ReadingLocationHistory>(EMPTY_READING_HISTORY);
  const [historySessionId, setHistorySessionId] = useState<
    string | null | undefined
  >(undefined);
  const [showHistory, setShowHistory] = useState(false);
  const [showMoreTools, setShowMoreTools] = useState(false);
  const moreToolsButtonRef = useRef<HTMLButtonElement>(null);
  const moreToolsMenuRef = useRef<HTMLDivElement>(null);
  const [unavailableMaterials, setUnavailableMaterials] = useState<Set<string>>(
    new Set(),
  );

  useEffect(() => {
    if (!showMoreTools) return;
    moreToolsMenuRef.current?.querySelector<HTMLElement>("[role^='menuitem']")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setShowMoreTools(false);
      moreToolsButtonRef.current?.focus();
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        !moreToolsMenuRef.current?.contains(target) &&
        !moreToolsButtonRef.current?.contains(target)
      ) {
        setShowMoreTools(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [showMoreTools]);
  // 历史列表过去只能通过选择条目或再次点击打开它的 ⋯ 来关闭。
  // 从工作区菜单打开时这里没有 ⋯ 可点，因此按菜单的方式关闭：
  // 点击外部，或 Escape。
  const historyPanelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!showHistory) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setShowHistory(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        !historyPanelRef.current?.contains(target) &&
        !moreToolsMenuRef.current?.contains(target)
      ) {
        setShowHistory(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [showHistory]);
  const navigationNonceRef = useRef(0);
  const pendingNavigationRef = useRef<{
    mode: "push" | "replay";
    materialId: string;
    locator: number;
  } | null>(null);
  const historyRestoreAttemptRef = useRef<{
    sessionId: string | null;
  } | null>(null);
  const externalJumpNonceRef = useRef(0);
  const positionSaveTimerRef = useRef<number | null>(null);
  /** 已应用过存储位置的资料。 */
  const resumedMaterialRef = useRef("");
  const headingJumpNonceRef = useRef(0);
  const historyReady = historySessionId === (sessionId ?? null);

  // -- 持久化的自动跳转偏好 --------------------------------------------------

  useEffect(() => {
    try {
      const stored = browserStorage.readRaw("local", AUTO_JUMP_KEY);
      if (stored !== null) setAutoJump(stored === "1");
    } catch {
      // 隐私模式 / 存储被禁用——保持默认值。
    }
  }, []);

  const toggleAutoJump = useCallback(() => {
    setAutoJump((current) => {
      const next = !current;
      try {
        browserStorage.writeRaw("local", AUTO_JUMP_KEY, next ? "1" : "0");
      } catch {
        // 非致命：本会话内开关仍然可用。
      }
      return next;
    });
  }, []);

  // -- 视口上报 --------------------------------------------------------------

  const handleVisibleLocator = useCallback(
    (locator: number) => {
      setCurrentLocator(locator);
      onLocatorChange?.(locator);
      reportViewport({ locator });
      // 记住读者读到了哪里，再次打开这份资料时从这里开始而不是第 1 页。
      // EPUB 写入自己的位置——重排页面内定位所需的 CFI——因此不动它，
      // 正是"从段落继续"与"从章节继续"的差别；媒体舞台同样用时间戳处理。
      if (material && material.render_mode !== "epub") {
        const materialId = material.material_id;
        const total = material.unit_count;
        if (positionSaveTimerRef.current) {
          clearTimeout(positionSaveTimerRef.current);
        }
        positionSaveTimerRef.current = window.setTimeout(() => {
          void saveReadingPosition(materialId, {
            locator,
            source_anchor: "",
            percentage: total > 0 ? locator / total : 0,
          }).catch(() => {
            // 后台进度写入失败时阅读继续进行。
          });
        }, 400);
      }
      if (material && historyReady) {
        const pending = pendingNavigationRef.current;
        if (
          pending?.materialId === material.material_id &&
          pending.locator !== locator
        ) {
          return;
        }
        setLocationHistory((current) => {
          const entry = locationEntry(material, locator);
          return current.entries[current.index]?.materialId ===
            material.material_id
            ? replaceCurrentReadingLocation(current, entry)
            : pushReadingLocation(current, entry);
        });
      }
    },
    [historyReady, material, onLocatorChange, reportViewport],
  );

  useEffect(() => {
    reportViewport({ selection: selection?.quote ?? "" });
  }, [selection, reportViewport]);

  // -- 来自智能体的阅读器操作 --------------------------------------------------

  const requestJump = useCallback(
    (locator: number, quote?: string, targetMaterialId?: string) => {
      nonceRef.current += 1;
      setJump({ locator, quote, nonce: nonceRef.current });
      jumpMaterialIdRef.current =
        targetMaterialId ?? material?.material_id ?? null;
    },
    [material?.material_id],
  );

  const rememberExplicitLocation = useCallback(
    (locator: number) => {
      if (!material || !historyReady) return;
      setLocationHistory((current) =>
        pushReadingLocation(current, locationEntry(material, locator)),
      );
    },
    [historyReady, material],
  );

  const openHistoryEntry = useCallback(
    async (
      entry: ReadingLocationEntry,
      mode: "push" | "replay",
      forceOpen = false,
      candidate?: MaterialDetail,
    ) => {
      const navigationNonce = ++navigationNonceRef.current;
      if (forceOpen || entry.materialId !== material?.material_id) {
        setJump(null);
        pendingNavigationRef.current = {
          mode,
          materialId: entry.materialId,
          locator: entry.locator,
        };
        const opened = await openMaterial(candidate ?? entry.materialId);
        if (navigationNonce !== navigationNonceRef.current) return false;
        if (!opened) {
          setUnavailableMaterials((current) =>
            new Set(current).add(entry.materialId),
          );
          pendingNavigationRef.current = null;
          return false;
        }
      } else {
        pendingNavigationRef.current = null;
      }
      setUnavailableMaterials((current) => {
        if (!current.has(entry.materialId)) return current;
        const next = new Set(current);
        next.delete(entry.materialId);
        return next;
      });
      requestJump(entry.locator, undefined, entry.materialId);
      return true;
    },
    [material?.material_id, openMaterial, requestJump],
  );

  const selectHistoryEntry = useCallback(
    (index: number) => {
      const next = selectReadingHistoryIndex(locationHistory, index);
      const entry = next.entries[next.index];
      if (!entry) return;
      setLocationHistory(next);
      setShowHistory(false);
      void openHistoryEntry(entry, "replay");
    },
    [locationHistory, openHistoryEntry],
  );

  const stepHistory = useCallback(
    (delta: -1 | 1) => {
      const next = moveReadingHistory(locationHistory, delta);
      if (next.index === locationHistory.index) return;
      const entry = next.entries[next.index];
      if (!entry) return;
      setLocationHistory(next);
      void openHistoryEntry(entry, "replay");
    },
    [locationHistory, openHistoryEntry],
  );

  useEffect(() => {
    const scopedSessionId = sessionId ?? null;
    if (loadingMaterial) return;
    if (!material) return;
    if (historyRestoreAttemptRef.current?.sessionId === scopedSessionId) {
      return;
    }
    historyRestoreAttemptRef.current = { sessionId: scopedSessionId };
    const hadPendingNavigation = pendingNavigationRef.current !== null;
    navigationNonceRef.current += 1;
    pendingNavigationRef.current = null;
    const restored = scopedSessionId
      ? loadReadingHistory(scopedSessionId)
      : EMPTY_READING_HISTORY;
    setLocationHistory(restored);
    setUnavailableMaterials(new Set());
    setHistorySessionId(sessionId ?? null);
    const entry = restored.entries[restored.index];
    if (entry) void openHistoryEntry(entry, "replay", hadPendingNavigation);
    else if (hadPendingNavigation) closeMaterial();
    // 每个会话 id 只恢复一次。恢复引起的资料切换不得用新建的回调闭包
    // 重启它。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, loadingMaterial]);

  useEffect(() => {
    if (!historyReady || !sessionId || historySessionId !== sessionId) return;
    saveReadingHistory(sessionId, locationHistory);
  }, [historyReady, historySessionId, locationHistory, sessionId]);

  useEffect(() => {
    if (!historyReady || !material) return;
    const pending = pendingNavigationRef.current;
    if (pending?.materialId === material.material_id) {
      pendingNavigationRef.current = null;
      setCurrentLocator(pending.locator);
      if (pending.mode === "push") {
        setLocationHistory((current) =>
          pushReadingLocation(
            current,
            locationEntry(material, pending.locator),
          ),
        );
      }
      return;
    }
    if (pending) return;
    setJump(null);
    setCurrentLocator(1);
    setLocationHistory((current) =>
      pushReadingLocation(current, locationEntry(material, 1)),
    );
  }, [historyReady, material]);

  // -- 从读者上次停下的地方继续 -----------------------------------------------
  //
  // 上面的 effect 会把每个新打开的资料放到第 1 页。对一份学习者读到一半的
  // 74 页文档而言，第 1 页恰恰是他肯定不想去的地方——因此改由存储的位置
  // （若有）决定。每个资料只执行一次：之后由读者主导，
  // 重复执行会把他们拽回去。
  //
  // EPUB 与媒体舞台自行恢复（CFI、时间戳），而已在进行中的导航——一条
  // 引用、一条历史记录——是学习者主动请求的目的地，
  // 优先级高于上次停下的位置。
  useEffect(() => {
    const materialId = material?.material_id;
    if (!materialId || material?.render_mode === "epub") return;
    if (resumedMaterialRef.current === materialId) return;
    if (pendingNavigationRef.current) return;
    // 在 await 之前先标记：本次渲染并非请求返回前的最后一次渲染。
    resumedMaterialRef.current = materialId;
    let cancelled = false;
    void getReadingPosition(materialId)
      .then((position) => {
        if (cancelled || position.locator <= 1) return;
        requestJump(position.locator);
      })
      .catch(() => {
        // 从未打开过，或读取失败：从第 1 页开始即可。
      });
    return () => {
      cancelled = true;
    };
  }, [material?.material_id, material?.render_mode, requestJump]);

  useEffect(
    () => () => {
      if (positionSaveTimerRef.current) {
        clearTimeout(positionSaveTimerRef.current);
      }
    },
    [],
  );

  const navigateCitation = useCallback(
    async (href: string | null | undefined) => {
      const target = citationTargetFromHref(href);
      if (!target) return false;
      if (target.materialId && target.materialId !== material?.material_id) {
        try {
          const candidate = await getMaterial(target.materialId);
          if (
            target.materialRevision &&
            candidate.revision !== target.materialRevision
          ) {
            setError(
              "This citation points to an older material revision that is not available in the reader.",
            );
            return true;
          }
          const entry = locationEntry(candidate, target.locator);
          await openHistoryEntry(entry, "push", false, candidate);
        } catch (caught) {
          setError(
            caught instanceof Error
              ? caught.message
              : "This citation's material could not be opened.",
          );
          return true;
        }
      } else if (
        target.materialRevision &&
        material?.revision !== target.materialRevision
      ) {
        setError(
          "This citation points to an older material revision that is not available in the reader.",
        );
        return true;
      }
      rememberExplicitLocation(target.locator);
      requestJump(target.locator);
      return true;
    },
    [
      material?.material_id,
      material?.revision,
      openHistoryEntry,
      rememberExplicitLocation,
      requestJump,
      setError,
    ],
  );

  const followedSource = useRef('');
  useEffect(() => {
    const follow = () => {
      const href = window.location.hash;
      if (!material || !citationTargetFromHref(href) || followedSource.current === href) return;
      followedSource.current = href;
      void navigateCitation(href);
    };
    follow();
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, [material, navigateCitation]);

  useEffect(() => {
    if (!externalJump) return;
    if (externalJumpNonceRef.current === externalJump.nonce) return;
    externalJumpNonceRef.current = externalJump.nonce;
    rememberExplicitLocation(externalJump.locator);
    requestJump(externalJump.locator, externalJump.quote);
  }, [externalJump, rememberExplicitLocation, requestJump]);

  useEffect(() => {
    headingLocatorRef.current = currentLocator;
  }, [currentLocator]);

  useEffect(() => {
    if (!headingJump) return;
    if (headingJumpNonceRef.current === headingJump.nonce) return;
    headingJumpNonceRef.current = headingJump.nonce;
    rememberExplicitLocation(headingJump.locator ?? headingLocatorRef.current);
  }, [headingJump, rememberExplicitLocation]);

  useEffect(() => {
    const onReaderAction = (event: Event) => {
      const detail = (event as CustomEvent<ReaderActionPayload>).detail;
      if (!detail || !material) return;
      // 忽略针对已关闭文档的操作——早前轮次重放过来的过期事件
      // 不得移动当前视图。
      if (detail.material_id && detail.material_id !== material.material_id)
        return;

      if (detail.reader_action === "annotate" && detail.annotation) {
        const incoming = detail.annotation as unknown as AnnotationItem;
        if (incoming.annotation_id) {
          mergeMark(incoming);
        }
      }
      if (!autoJump) return;
      const locator = Number(detail.locator ?? 0);
      if (locator >= 1) {
        rememberExplicitLocation(locator);
        requestJump(locator, detail.quote || undefined);
      }
    };
    window.addEventListener(READER_ACTION_EVENT, onReaderAction);
    return () =>
      window.removeEventListener(READER_ACTION_EVENT, onReaderAction);
  }, [material, autoJump, requestJump, mergeMark, rememberExplicitLocation]);

  /**
   * 在模型未自行移动阅读器时跟随回答。
   *
   * `reader_goto` 是预期路径并会高亮引文；这是模型只在行文中引用 `[p.5]`
   * 而从不调用它的轮次的兜底。没有它，阅读器停在第 1 页，
   * 旁边却是关于第 5 页的回答，无论责任在谁都显得坏了。
   *
   * 刻意只取最后一条回答的第一条引用，且仅在自动跳转开启时生效：
   * 这与开关承诺的一致——视图跟随智能体正在谈论的内容。
   */
  useEffect(() => {
    const onTurnEnd = (event: Event) => {
      const moved = (event as CustomEvent<{ moved?: boolean }>).detail?.moved;
      if (moved || !autoJump || !material) return;
      // 延后一帧：轮次结束时最终回答仍在写入 DOM。
      const timer = window.setTimeout(() => {
        const answers = document.querySelectorAll('[role="article"]');
        const last = answers[answers.length - 1];
        const anchor = last?.querySelector<HTMLAnchorElement>(
          'a[href^="#dt-locator-"], a[href^="#dt-material-"]',
        );
        void navigateCitation(anchor?.getAttribute("href"));
      }, 120);
      return () => window.clearTimeout(timer);
    };
    window.addEventListener(READER_TURN_END_EVENT, onTurnEnd);
    return () => window.removeEventListener(READER_TURN_END_EVENT, onTurnEnd);
  }, [autoJump, material, navigateCitation]);

  /**
   * 智能体行文中的引用点击，在捕获阶段拦截。
   *
   * 必须是捕获阶段，也必须在这里。共享的 Markdown 渲染器会在查找具有该 id
   * 的元素之前，对*每一个* `#` 前缀链接调用 `preventDefault()`
   * （RichMarkdownRenderer 的 hash-link 分支），而聊天页面自己的委托处理器
   * 遇到 `event.defaultPrevented` 就直接返回。于是在冒泡阶段引用会被吞掉，
   * 什么都不发生。捕获在 React 派发这一切之前运行，
   * `stopPropagation` 阻止渲染器随后触发其 hash 处理。
   */
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      // 带修饰键的点击交给浏览器——在新标签页打开引用的用户要的是链接，
      // 不是移动阅读器。
      if (event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return;
      const element = event.target as HTMLElement | null;
      const anchor = element?.closest?.("a[href]") as HTMLAnchorElement | null;
      const citation = citationTargetFromHref(anchor?.getAttribute("href"));
      if (!citation) return;
      event.preventDefault();
      event.stopPropagation();
      void navigateCitation(anchor?.getAttribute("href"));
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [navigateCitation]);

  // -- 标注 ------------------------------------------------------------------

  const commitSelection = useCallback(
    (
      kind: "highlight" | "underline" | "note" | "citation",
      color: AnnotationColor,
      note = "",
    ) => {
      if (!selection || !material) return;
      const temporaryId = `pending-${Date.now()}-${Math.round(Math.random() * 1e6)}`;
      const now = Date.now() / 1000;
      void saveMark(
        {
          locator: selection.locator,
          kind: kind === "note" ? "highlight" : kind,
          color,
          quote: selection.quote,
          note,
          rects: selection.rects,
          source_anchor: selection.sourceAnchor ?? "",
          selectors: selection.selectors ?? [],
        },
        {
          annotation_id: temporaryId,
          locator: selection.locator,
          material_revision: material.revision ?? 1,
          kind: kind === "note" ? "highlight" : kind,
          color,
          quote: selection.quote,
          note,
          rects: selection.rects,
          source_anchor: selection.sourceAnchor ?? "",
          selectors: selection.selectors ?? [],
          author: "user",
          created_at: now,
          updated_at: now,
        },
      );
      clearSelection();
      window.getSelection()?.removeAllRanges();
    },
    [selection, material, saveMark, clearSelection],
  );

  // 关于选区的提问所携带的文本：视图能将其与页面装饰（页边行号）区分开时
  // 使用阅读文本，否则用原始选区。标注保留原始文本，
  // 这正是它们在页面上重新锚定的依据。
  const selectionText = selection ? selection.text || selection.quote : "";

  const askAboutSelection = useCallback(
    (prompt?: string) => {
      if (!selection || !material) return;
      window.dispatchEvent(
        new CustomEvent(READER_ASK_EVENT, {
          detail: {
            quote: selectionText,
            locator: selection.locator,
            unit: material.unit,
            ...(prompt ? { prompt } : {}),
          },
        }),
      );
      clearSelection();
      window.getSelection()?.removeAllRanges();
    },
    [selection, selectionText, material, clearSelection],
  );

  // 在工作区内，选区的 AI 操作放在弹层上，紧邻它们作用的文本。
  // 讲解、翻译和引导是阅读会话中的消息（见 reading-passage-prompts）；
  // 已安装扩展自己的选区操作排在其后，以卡片形式作答。
  const readingActions = useReadingActions();
  const aiActions = useMemo<PopoverAiAction[] | undefined>(() => {
    if (!readingActions || readingActions.ageMode !== "default") return undefined;
    if (!selection || !material) return undefined;
    const target = { locator: selection.locator, selection: selectionText };
    const prompts = passagePrompts(selectionText, i18n.language, t).map(
      (prompt): PopoverAiAction => ({
        key: prompt.key,
        label: prompt.label,
        title: prompt.message,
        onClick: () => askAboutSelection(prompt.message),
      }),
    );
    const extensions = readingActions.actions
      .filter((entry) => entry.needsSelection)
      .map(
        (entry: ReadingActionEntry): PopoverAiAction => ({
          key: entry.key,
          label: entry.label,
          title: entry.label,
          onClick: () => {
            void readingActions.run(entry, target);
            clearSelection();
            window.getSelection()?.removeAllRanges();
          },
        }),
      );
    return [...prompts, ...extensions];
  }, [
    readingActions,
    selection,
    selectionText,
    material,
    askAboutSelection,
    clearSelection,
    i18n.language,
    t,
  ]);

  // -- 导出 ------------------------------------------------------------------

  const runExport = useCallback(async () => {
    if (!material || exporting) return;
    setExporting(true);
    dismissError();
    try {
      const { blob, filename } = await fetchExport(material.material_id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      // 下一帧再撤销：同步撤销在某些浏览器中会在读取 blob 之前取消下载。
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setError(error instanceof Error ? error.message : t("Export failed."));
    } finally {
      setExporting(false);
    }
  }, [material, exporting, t, dismissError, setError]);

  // -- 渲染 ------------------------------------------------------------------

  const showAnnotations = annotationPanel ?? annotations.length > 0;
  const unitWord = material ? t(unitLabel(material.unit)) : "";
  const isEpub = material?.render_mode === "epub";
  const currentUnitTitle = isEpub
    ? material?.unit_refs.find((row) => row.locator === currentLocator)?.title
    : undefined;
  const epubProgress = epubPosition?.materialId === material?.material_id
    && epubPosition?.percentage != null
    ? Math.round(epubPosition.percentage * 100) : null;
  const bookmarkedHere = bookmarks.some(
    (row) => row.locator === currentLocator,
  );
  const materialJump =
    material && jumpMaterialIdRef.current === material.material_id
      ? jump
      : null;

  // 在工作区内这些操作进入顶栏的 ⋯，与集合和会话的操作并列；
  // 独立使用时面板保留自己的入口。
  const hasHistory = locationHistory.entries.length > 0;
  const menuItems = useMemo<WorkspaceMenuItem[] | null>(() => {
    if (!material) return null;
    const items: WorkspaceMenuItem[] = [];
    if (hasHistory) {
      items.push({
        key: "history",
        icon: History,
        label: t("History"),
        onSelect: () => setShowHistory(true),
      });
      // 顶栏的"前进"按钮仅桌面端显示；手机上学习者跟随引用后
      // 从菜单返回这里。
      items.push({
        key: "forward",
        icon: ArrowRight,
        label: t("Forward"),
        disabled:
          locationHistory.index < 0 ||
          locationHistory.index >= locationHistory.entries.length - 1,
        onSelect: () => stepHistory(1),
        mobileOnly: true,
      });
    }
    items.push({
      key: "follow",
      icon: Crosshair,
      label: t("Follow the assistant"),
      hint: autoJump
        ? t("Auto-jump on — the view follows what the assistant reads")
        : t("Auto-jump off — the assistant will not move your view"),
      active: autoJump,
      onSelect: toggleAutoJump,
    });
    if (ownAnnotationList) {
      items.push({
        key: "annotations",
        icon: showAnnotations ? PanelRightClose : PanelRightOpen,
        label: t("Annotations"),
        active: showAnnotations,
        onSelect: () => setAnnotationPanel(!showAnnotations),
      });
    }
    items.push({
      key: "export",
      icon: exporting ? Loader2 : Download,
      label: t("Export annotated file"),
      spinning: exporting,
      disabled: exporting,
      onSelect: () => void runExport(),
    });
    return items;
  }, [
    autoJump,
    exporting,
    hasHistory,
    locationHistory,
    material,
    ownAnnotationList,
    runExport,
    showAnnotations,
    stepHistory,
    t,
    toggleAutoJump,
  ]);
  const menuHosted = useWorkspaceMenuSection("material", menuItems);

  return (
    <div className="dt-reader-pane relative flex h-full min-w-0 flex-col bg-[var(--background)]">
      <ReaderHead slot={headSlot}>
        {/* 在工作区顶栏之下，文档只是该栏的一个面包屑
            （它在集合的文件之间切换），因此标题栏只带位置、历史和书签。 */}
        {!headSlot && (
          <>
            <FileText
              size={14}
              className="hidden shrink-0 text-[var(--muted-foreground)] md:block"
            />
            {/* 显示标题而非文件名。从网页保存的资料以内容哈希存储，
                学习者打开的每一页都会在这里显示 "65228f9f372d6e9b.md"
                ——阅读器中唯一标明正在读什么的地方，却拼成了一个校验和。
                文件名对上传的资料仍然有价值，那是学习者认识它的方式，
                因此保留为工具提示。 */}
            <span
              className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-[var(--foreground)]"
              title={material?.filename || material?.title}
            >
              {material?.title || material?.filename || t("Immersive reading")}
            </span>
          </>
        )}

        {/* 后退与前进留在标题栏，因为它们是学习者从智能体跳转到的引用
            返回的途径。其余曾放在这里的东西——历史、自动跳转、导出、
            笔记面板——要么是设置，要么是一次性操作，标题旁七个灰色小图标
            只会读作噪音。它们归入 ⋯。768px 以下标题栏进一步收敛（#916）：
            后退、标题 + 章节、书签、⋯。前进在那里是次级命令，移入菜单，
            文件图标把宽度让给章节指示器。 */}
        {locationHistory.entries.length > 0 && (
          <>
            <HeaderButton
              icon={ArrowLeft}
              label={t("Back")}
              disabled={locationHistory.index <= 0}
              onClick={() => stepHistory(-1)}
            />
            <HeaderButton
              icon={ArrowRight}
              label={t("Forward")}
              disabled={
                locationHistory.index < 0 ||
                locationHistory.index >= locationHistory.entries.length - 1
              }
              className="hidden md:inline-flex"
              onClick={() => stepHistory(1)}
            />
          </>
        )}

        {material && (
          <>
            {/* 唯一声明阅读器位置的地方。等宽字体属于代码而非一行 UI 文案；
                仅靠等宽数字就能避免学习者滚动时数字抖动。md 以下它是收敛
                标题中的"章节"一半——标题与指示器各自在自己那份行宽内截断，
                合在一起也绝不会把按钮挤出边缘。 */}
            <span className="min-w-0 max-w-[45%] shrink truncate whitespace-nowrap px-1 text-[11.5px] tabular-nums text-[var(--muted-foreground)] md:max-w-none md:shrink-0">
              {isEpub ? (
                <>
                  <span className="max-w-[180px] truncate">
                    {currentUnitTitle || material.title}
                  </span>
                  {epubProgress !== null && <span>{` · ${epubProgress}%`}</span>}
                </>
              ) : (
                t("{{unit}} {{n}} / {{total}}", {
                  unit: unitWord,
                  n: currentLocator,
                  total: material.unit_count,
                })
              )}
            </span>
            {onToggleBookmark && (
              <HeaderButton
                icon={bookmarkedHere ? BookmarkCheck : Bookmark}
                label={
                  bookmarkedHere
                    ? t("Remove the bookmark on this {{unit}}", {
                        unit: unitWord.toLocaleLowerCase(),
                      })
                    : t("Bookmark this {{unit}}", {
                        unit: unitWord.toLocaleLowerCase(),
                      })
                }
                active={bookmarkedHere}
                onClick={() => onToggleBookmark(currentLocator)}
              />
            )}
            {!menuHosted && (
              <HeaderButton
                icon={MoreHorizontal}
                label={t("More")}
                active={showMoreTools}
                menu
                buttonRef={moreToolsButtonRef}
                onClick={() => {
                  setShowMoreTools(!showMoreTools);
                  if (!showMoreTools) setShowHistory(false);
                }}
              />
            )}
          </>
        )}
      </ReaderHead>

      {showMoreTools && material && !menuHosted && (
        <div
          ref={moreToolsMenuRef}
          role="menu"
          aria-label={t("More")}
          className={`absolute ${headSlot ? "top-2" : "top-11"} right-2 z-40 w-64 rounded-xl border border-[var(--border)] bg-[var(--background)] p-1.5 shadow-xl`}
        >
          {locationHistory.entries.length > 0 && (
            <MenuToolButton
              icon={History}
              label={t("History")}
              onClick={() => {
                setShowHistory(true);
                setShowMoreTools(false);
              }}
            />
          )}
          {locationHistory.entries.length > 0 && (
            <MenuToolButton
              icon={ArrowRight}
              label={t("Forward")}
              disabled={
                locationHistory.index < 0 ||
                locationHistory.index >= locationHistory.entries.length - 1
              }
              className="md:hidden"
              onClick={() => {
                stepHistory(1);
                setShowMoreTools(false);
              }}
            />
          )}
          <MenuToolButton
            icon={Crosshair}
            label={t("Follow the assistant")}
            hint={
              autoJump
                ? t("Auto-jump on — the view follows what the assistant reads")
                : t("Auto-jump off — the assistant will not move your view")
            }
            active={autoJump}
            onClick={toggleAutoJump}
          />
          {ownAnnotationList && (
            <MenuToolButton
              icon={showAnnotations ? PanelRightClose : PanelRightOpen}
              label={t("Annotations")}
              active={showAnnotations}
              onClick={() => {
                setAnnotationPanel(!showAnnotations);
                setShowMoreTools(false);
              }}
            />
          )}
          <div className="my-1 h-px bg-[var(--border)]" aria-hidden />
          <MenuToolButton
            icon={exporting ? Loader2 : Download}
            label={t("Export annotated file")}
            spinning={exporting}
            onClick={() => {
              void runExport();
              setShowMoreTools(false);
            }}
          />
        </div>
      )}

      {showHistory && locationHistory.entries.length > 0 && (
        <div
          ref={historyPanelRef}
          className={`absolute ${headSlot ? "top-2" : "top-11"} right-2 z-30 max-h-72 w-72 overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--background)] p-1.5 shadow-xl`}>
          {[...locationHistory.entries]
            .map((entry, index) => ({ entry, index }))
            .reverse()
            .map(({ entry, index }) => {
              const unavailable = unavailableMaterials.has(entry.materialId);
              return (
                <button
                  key={`${entry.materialId}:${entry.locator}:${index}`}
                  type="button"
                  aria-current={
                    index === locationHistory.index ? "location" : undefined
                  }
                  onClick={() => selectHistoryEntry(index)}
                  className={`flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left transition hover:bg-[var(--muted)] ${
                    index === locationHistory.index
                      ? "bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] text-[var(--primary)]"
                      : "text-[var(--foreground)]"
                  }`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[11.5px] font-medium">
                      {entry.title}
                    </span>
                    <span className="block truncate font-mono text-[10px] text-[var(--muted-foreground)]">
                      {t(unitLabel(entry.source?.unit || "section"))}{" "}
                      {entry.locator}
                      {unavailable ? ` · ${t("Unavailable")}` : ""}
                    </span>
                  </span>
                </button>
              );
            })}
        </div>
      )}

      {notice && (
        <div
          role="alert"
          className="flex items-start gap-2 border-b border-[color-mix(in_srgb,var(--destructive)_25%,transparent)] bg-[var(--destructive)]/[0.06] px-3 py-2"
        >
          <p className="flex-1 text-[11.5px] leading-relaxed text-[var(--destructive)]">
            {notice}
          </p>
          <button
            type="button"
            onClick={dismissError}
            className="text-[color-mix(in_srgb,var(--destructive)_70%,transparent)] transition hover:text-[var(--destructive)]"
            aria-label={t("Dismiss")}
          >
            <X size={12} />
          </button>
        </div>
      )}

      {material && (
        <ReadingExtensionBar
          materialId={material.material_id}
          locator={currentLocator}
          selectionLocator={selection?.locator}
          selection={selection?.quote}
          sessionId={sessionId}
          onError={setError}
        />
      )}

      <div className="relative flex min-h-0 flex-1">
        <div className="min-w-0 flex-1">
          {loadingMaterial ? (
            <div className="flex h-full items-center justify-center gap-2 text-[12px] text-[var(--muted-foreground)]">
              <Loader2 size={14} className="animate-spin" />
              {t("Opening document…")}
            </div>
          ) : !material ? (
            <div className="flex h-full flex-col items-center justify-center gap-1 px-6 text-center">
              <p className="text-[12.5px] text-[var(--muted-foreground)]">
                {t("This document could not be opened.")}
              </p>
              <button
                type="button"
                onClick={onClose}
                className="text-[11.5px] font-medium text-[var(--primary)] underline-offset-2 hover:underline"
              >
                {t("Back to the library")}
              </button>
            </div>
          ) : material.render_mode === "epub" ? (
            <EpubDocumentView
              key={material.material_id}
              materialId={material.material_id}
              unitCount={material.unit_count}
              unitRefs={material.unit_refs}
              annotations={annotations}
              jump={materialJump}
              highlightedAnnotationId={activeAnnotationId}
              onSelection={openSelection}
              onAnnotationClick={(annotation) =>
                setActiveAnnotationId(annotation.annotation_id)
              }
              onVisibleLocatorChange={handleVisibleLocator}
              onProgressChange={handleEpubProgress}
              onHeadingsChange={onHeadingsChange}
              headingJump={headingJump}
              onError={setError}
            />
          ) : material.has_raw_view ? (
            <PdfDocumentView
              key={material.material_id}
              materialId={material.material_id}
              unitCount={material.unit_count}
              annotations={annotations}
              jump={materialJump}
              highlightedAnnotationId={activeAnnotationId}
              onSelection={openSelection}
              onAnnotationClick={(annotation) =>
                setActiveAnnotationId(annotation.annotation_id)
              }
              onVisibleLocatorChange={handleVisibleLocator}
            />
          ) : (
            <TextUnitView
              key={material.material_id}
              materialId={material.material_id}
              unit={material.unit}
              unitCount={material.unit_count}
              contentFormat={material.content_format}
              sourceType={material.source_type}
              annotations={annotations}
              jump={materialJump}
              highlightedAnnotationId={activeAnnotationId}
              onSelection={openSelection}
              onAnnotationClick={(annotation) =>
                setActiveAnnotationId(annotation.annotation_id)
              }
              onVisibleLocatorChange={handleVisibleLocator}
              onHeadingsChange={onHeadingsChange}
              onActiveHeadingChange={onActiveHeadingChange}
              headingJump={headingJump}
            />
          )}
        </div>

        {material && ownAnnotationList && showAnnotations && (
          <aside className="hidden w-[248px] shrink-0 bg-[var(--background)] lg:block">
            <AnnotationList
              annotations={annotations}
              unit={material.unit}
              activeId={activeAnnotationId}
              onSelect={(annotation) => {
                setActiveAnnotationId(annotation.annotation_id);
                requestJump(annotation.locator, annotation.quote || undefined);
              }}
              onDelete={(annotation) => void removeMark(annotation)}
            />
          </aside>
        )}
      </div>

      {/* 用 `popoverOpen` 而不只是 `selection`：关闭弹层现在会为工具栏
          保留选区，若仅以选区决定挂载，Escape 与点击外部将失效。 */}
      {popoverOpen && selection && material && (
        <AnnotationPopover
          anchor={selection.anchor}
          quote={selection.quote}
          noteSource={{title: `${material.title} · ${unitLabel(material.unit)} ${selection.locator}`, url: scopedUrl(window.location.pathname + window.location.search) + readingPassageHref(material.material_id, selection.locator, material.revision), id: `${material.material_id}:${selection.locator}`}}
          onHighlight={(color) => commitSelection("highlight", color)}
          onUnderline={(color) => commitSelection("underline", color)}
          onNote={(note, color) => commitSelection("note", color, note)}
          onCitation={(color) => commitSelection("citation", color)}
          onAsk={() => askAboutSelection()}
          aiActions={aiActions}
          // 关闭弹层但不丢弃选区，工具栏依赖选区的操作仍然可用。
          onDismiss={() => setPopoverOpen(false)}
        />
      )}
    </div>
  );
}

function HeaderButton({
  icon: Icon,
  label,
  onClick,
  active,
  spinning,
  disabled,
  menu = false,
  buttonRef,
  className = "",
}: {
  icon: typeof FileText;
  label: string;
  onClick: () => void;
  active?: boolean;
  spinning?: boolean;
  disabled?: boolean;
  menu?: boolean;
  buttonRef?: RefObject<HTMLButtonElement | null>;
  className?: string;
}) {
  return (
    <Tooltip label={label} suppressed={Boolean(menu && active)}>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-pressed={menu ? undefined : active}
        aria-haspopup={menu ? "menu" : undefined}
        aria-expanded={menu ? active : undefined}
        disabled={spinning || disabled}
        onClick={onClick}
        className={`h-7 w-7 shrink-0 items-center justify-center rounded-lg transition disabled:cursor-default ${
          className || "inline-flex"
        } ${
          active
            ? "bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] text-[var(--primary)]"
            : "text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] disabled:opacity-35 disabled:hover:bg-transparent"
        }`}
      >
        <Icon size={14} className={spinning ? "animate-spin" : undefined} />
      </button>
    </Tooltip>
  );
}

function MenuToolButton({
  icon: Icon,
  label,
  onClick,
  active,
  spinning,
  disabled,
  hint,
  className = "",
}: {
  icon: typeof FileText;
  label: string;
  onClick: () => void;
  active?: boolean;
  spinning?: boolean;
  disabled?: boolean;
  /** 第二行文字，说明该设置当前的行为。 */
  hint?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      role={active === undefined ? "menuitem" : "menuitemcheckbox"}
      aria-label={hint ? `${label}. ${hint}` : label}
      aria-checked={active}
      disabled={spinning || disabled}
      onClick={onClick}
      className={`${className} flex w-full items-center gap-2 rounded-lg px-2.5 text-left text-[12px] transition disabled:cursor-default ${hint ? "py-1.5" : "h-9"} ${
        active
          ? "bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] text-[var(--primary)]"
          : "text-[var(--foreground)] hover:bg-[var(--muted)] disabled:opacity-35 disabled:hover:bg-transparent"
      }`}
    >
      <Icon
        size={14}
        className={
          spinning
            ? "animate-spin text-[var(--muted-foreground)]"
            : "text-[var(--muted-foreground)]"
        }
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{label}</span>
        {hint ? (
          <span className="block text-[10.5px] leading-snug opacity-75">
            {hint}
          </span>
        ) : null}
      </span>
    </button>
  );
}

/** 标题行：宿主提供栏时放入其中，否则位于面板顶部。 */
function ReaderHead({ slot, children }: { slot: HTMLElement | null; children: ReactNode }) {
  if (slot) return createPortal(children, slot);
  return (
    <header className="dt-reader-head flex h-11 shrink-0 items-center gap-1 px-3">
      {children}
    </header>
  );
}

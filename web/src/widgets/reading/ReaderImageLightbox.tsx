import { ChevronLeft, ChevronRight, Maximize, X, ZoomIn, ZoomOut } from "lucide-react";

import type { LightboxImage } from "@/utils/reading-images";

// 重新导出，让各阅读器继续从已导入组件的同一模块导入该类型。
export type { LightboxImage };
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

import { PreferenceButton } from "./ReaderDisplayControls";

const MIN_IMAGE_ZOOM = 1;
const MAX_IMAGE_ZOOM = 6;
const DOUBLE_TAP_ZOOM = 2.5;
const WHEEL_STEP = 0.002;
const BUTTON_STEP = 1.25;

interface ImageView {
  scale: number;
  x: number;
  y: number;
}

const FIT_VIEW: ImageView = { scale: 1, x: 0, y: 0 };

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

/** Tab 按键可能落在的控件，按 DOM 顺序排列。 */
function focusableControls(root: HTMLElement): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter((node) => node.tabIndex >= 0);
}

/**
 * 文本或 EPUB 阅读器中图片的全屏查看器。
 *
 * 阅读器自身的图片受所在栏位限制——文本视图中为 `max-h-[70vh]`，
 * EPUB iframe 中注入的是 `max-height: 85vh`——阅读尺寸下图表的标注
 * 无法辨认。这里改为按图片自身尺寸绘制，并允许读者缩放与平移。
 *
 * 使用 portal 而非共享的 `Dialog`：后者带有页眉、页脚和 `max-w-*` 盒子，
 * 都不适合一张应填满窗口的图片。
 */
export function ReaderImageLightbox({
  images,
  index,
  onIndexChange,
  onClose,
}: {
  /**
   * 读者可逐步浏览的全部图片，按阅读顺序排列。
   *
   * 查看器过去只接收一个 `src`。没有列表就无法用方向键导航，而阅读器在
   * 单元内确实会渲染多张图片——提取的媒体、内联标记和 Markdown 图片
   * ——因此列表正是调用方 DOM 中已有的内容。
   */
  images: readonly LightboxImage[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}) {
  const current = images[index] ?? images[0];
  const hasNeighbours = images.length > 1;
  const atFirst = index <= 0;
  const atLast = index >= images.length - 1;
  const { t } = useTranslation();
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    captured: boolean;
  } | null>(null);
  // 拖动在舞台上释放时浏览器会随后上报一次 click。
  // 那次 click 结束的是平移，而不是关闭正在平移的视图的请求。
  const dragMovedRef = useRef(false);
  // 手势的起点：空舞台为 `true`，图片（或其内部任何元素）为 `false`，
  // 未见 pointerdown 时为 `null`（键盘激活，或只派发 click 的测试）。
  //
  // 之所以需要它，是因为指针捕获会让浏览器把 pointerup 和 click 重定向到
  // 捕获方舞台：点在图片上的一击随后会以
  // `event.target === event.currentTarget` 到达这里，看起来与点击空白处
  // 完全一样。捕获被推迟到平移真正开始之后，但起点在图片上的手势
  // 绝不能关闭查看器，即使浏览器把 click 报告在舞台上。
  const pressOnStageRef = useRef<boolean | null>(null);
  const [view, setView] = useState<ImageView>(FIT_VIEW);

  /**
   * 当持有焦点的控件变为禁用时把焦点拉回来。
   *
   * 浏览器会在按钮变为 `disabled` 的瞬间使其失焦，并把焦点留在 `<body>`。
   * 查看器的 keydown 监听在 `window` 的冒泡阶段，仍能看到方向键——但
   * EPUB 阅读器的翻页守卫会询问 `allowsEpubPageTurn(event.target)`，
   * 而 `body` 不是可交互元素，于是章节在打开的遮罩背后翻了页。
   * 走到最后一张图片恰好就会这样禁用"下一张"。
   */
  useEffect(() => {
    const root = backdropRef.current;
    if (!root) return;
    const active = document.activeElement;
    if (active && active !== root && root.contains(active)) return;
    if (active && active !== document.body) return;
    root.focus({ preventScroll: true });
  }, [index, images.length, view.scale]);

  const zoomByFactor = useCallback((factor: number) => {
    setView((current) => {
      const scale = Math.min(
        MAX_IMAGE_ZOOM,
        Math.max(MIN_IMAGE_ZOOM, current.scale * factor),
      );
      if (scale === current.scale) return current;
      // 回到适配状态后没有可平移的余地，因此连同偏移一并丢弃。
      return scale === MIN_IMAGE_ZOOM ? FIT_VIEW : { ...current, scale };
    });
  }, []);

  const resetView = useCallback(() => setView(FIT_VIEW), []);

  /**
   * 显示 `next` 处的图片，或处于两端时不做任何事。
   *
   * 每次切换都会丢弃缩放与平移。它们属于屏幕上那一张图片，而不是查看器：
   * 把 6 倍缩放及其偏移带到下一张图片上，会让它以裁剪且偏离中心的样子
   * 出现，读起来像图片坏了，而不是换了一张图。
   */
  const stepTo = useCallback(
    (next: number) => {
      if (next < 0 || next >= images.length || next === index) return;
      setView(FIT_VIEW);
      onIndexChange(next);
    },
    [images.length, index, onIndexChange],
  );

  // 焦点落在对话框上并在关闭时返回原处，键盘读者不会被丢到文档顶部。
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    backdropRef.current?.focus();
    return () => previous?.focus?.();
  }, []);

  // 非被动的滚轮监听器：React 以被动方式附加滚轮处理器，
  // 其中的 `preventDefault` 只会记录警告，遮罩背后的文档仍会滚动。
  useEffect(() => {
    const node = backdropRef.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const unit =
        event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? node.clientHeight
            : 1;
      const delta = Math.max(-40, Math.min(40, event.deltaY * unit));
      zoomByFactor(Math.exp(-delta * WHEEL_STEP));
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, [zoomByFactor]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "Tab") {
        // `aria-modal` 只是告知辅助技术页面其余部分已失效；
        // 浏览器仍会在其中 Tab。改为在对话框自身的控件间循环，
        // 若焦点跑出去则拉回来。
        const root = backdropRef.current;
        if (!root) return;
        const controls = focusableControls(root);
        if (controls.length === 0) {
          event.preventDefault();
          root.focus();
          return;
        }
        const first = controls[0];
        const last = controls[controls.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (!active || !root.contains(active)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
          return;
        }
        if (event.shiftKey && (active === first || active === root)) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
        return;
      }
      // 方向键在图片之间切换。它们先于缩放键检查，且按住修饰键时从不生效，
      // 因此浏览器快捷键仍然优先。
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        // 即使无处可切换也照样拦截：查看器打开时方向键属于它，
        // 让章节在不透明遮罩背后翻页绝不会是读者的本意。
        event.preventDefault();
        event.stopPropagation();
        if (!hasNeighbours) return;
        stepTo(event.key === "ArrowLeft" ? index - 1 : index + 1);
        return;
      }
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        zoomByFactor(BUTTON_STEP);
      } else if (event.key === "-") {
        event.preventDefault();
        zoomByFactor(1 / BUTTON_STEP);
      } else if (event.key === "0") {
        event.preventDefault();
        resetView();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, resetView, zoomByFactor, hasNeighbours, index, stepTo]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={backdropRef}
      role="dialog"
      aria-modal="true"
      aria-label={t("Image")}
      tabIndex={-1}
      // EPUB 阅读器通过 `window` 上的冒泡阶段 keydown 监听器翻页，
      // 因此这里的 `preventDefault()` 拦不住它。该监听器会询问
      // `allowsEpubPageTurn`，它拒绝任何位于 `[data-reader-no-page-turn]`
      // 内部的目标——而该属性必须放在本对话框上，因为它被 portal 到
      // `document.body`，并非阅读器自身容器的后代。焦点从这里开始，
      // Tab 陷阱将其留在内部，因此在查看器任意处按键都会匹配到本节点。
      data-reader-no-page-turn=""
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-[2px]"
    >
      <div
        // 舞台填满对话框，因此*窗口*才是放大图片被裁剪的盒子。
        // 若改为按图片本身定尺寸（`max-h-full max-w-full`），图片会在其
        // 自然的盒子处被裁：2.5 倍下 300x200 的图片是 750x500，
        // 但只能看到 348x248，平移也无法揭示其余部分。
        className="absolute inset-0 flex items-center justify-center p-6"
        style={{ overflow: "hidden", touchAction: "none" }}
        onClick={(event) => {
          // 舞台如今覆盖了背景层，点击空白区域落在舞台而非背景上。
          // 仍然会关闭，除非是结束平移的那次 click，
          // 或被指针捕获重定向到舞台的图片上的点击。
          if (event.target !== event.currentTarget) return;
          if (dragMovedRef.current) return;
          if (pressOnStageRef.current === false) return;
          onClose();
        }}
        onPointerDown={(event) => {
          pressOnStageRef.current = event.target === event.currentTarget;
          dragMovedRef.current = false;
          if (view.scale <= MIN_IMAGE_ZOOM) return;
          dragRef.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            originX: view.x,
            originY: view.y,
            captured: false,
          };
          // 只在拖动真正开始后（`onPointerMove`）才捕获。在这里捕获会把
          // 单击图片产生的 pointerup 和 click 重定向到舞台，
          // 导致那次单击关闭了查看器。
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current;
          if (!drag || drag.pointerId !== event.pointerId) return;
          const x = drag.originX + event.clientX - drag.startX;
          const y = drag.originY + event.clientY - drag.startY;
          if (!dragMovedRef.current) {
            const travelled =
              Math.abs(event.clientX - drag.startX) +
              Math.abs(event.clientY - drag.startY);
            // A few pixels of jitter still count as a click, not a pan.
            dragMovedRef.current = travelled > 3;
            // The gesture is a pan now, so take the pointer: the picture must
            // keep following it even when it leaves the stage's box.
            if (dragMovedRef.current && !drag.captured) {
              drag.captured = true;
              event.currentTarget.setPointerCapture?.(event.pointerId);
            }
          }
          setView((current) => ({ ...current, x, y }));
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
        onPointerCancel={() => {
          dragRef.current = null;
        }}
        onDoubleClick={() => {
          setView((current) =>
            current.scale > MIN_IMAGE_ZOOM
              ? FIT_VIEW
              : { scale: DOUBLE_TAP_ZOOM, x: 0, y: 0 },
          );
        }}
      >
        <img
          // 使用带 key 的节点，切换图片时替换元素而非复用。React 会保留
          // 同一个 `<img>` 只改写 `src`，浏览器在新图解码完成前会继续绘制
          // 旧图——读者在大幅扫描件上按 Right 时会短暂看到同一张图，
          // 于是再按一次，跳过了一张。
          key={current.src}
          src={current.src}
          alt={current.alt}
          draggable={false}
          className="select-none object-contain shadow-[0_20px_60px_rgba(0,0,0,0.45)]"
          style={{
            // 1 倍时适配窗口，再通过 transform 缩放：`max-w-full` 会不断
            // 覆盖尺寸，图片永远无法放大。
            maxWidth: "92vw",
            maxHeight: "88vh",
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
          }}
        />
      </div>

      {/* 横条横跨整个窗口，但其中只有工具栏是控件：没有
          `pointer-events-none` 时，工具栏两侧的空白条会吞掉舞台其余部分
          支持的点击关闭。工具栏重新启用指针事件，其按钮才仍可工作。 */}
      <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center">
        <div
          role="toolbar"
          aria-label={t("Zoom level")}
          className="pointer-events-auto flex items-center gap-0.5 rounded-xl bg-white/10 px-1.5 py-1 text-white backdrop-blur"
        >
          {hasNeighbours && (
            <>
              <PreferenceButton
                label={t("Previous image")}
                icon={ChevronLeft}
                // 禁用而非循环：读者能看到列表的尽头，而循环会让"左"
                // 依据当前图片的不同而含义不确定。
                disabled={atFirst}
                onClick={() => stepTo(index - 1)}
              />
              <span className="min-w-[44px] text-center text-[12px] tabular-nums text-white/80">
                {`${index + 1} / ${images.length}`}
              </span>
              <PreferenceButton
                label={t("Next image")}
                icon={ChevronRight}
                disabled={atLast}
                onClick={() => stepTo(index + 1)}
              />
              <span className="mx-1 h-4 w-px bg-white/20" aria-hidden />
            </>
          )}
          <PreferenceButton
            label={t("Zoom out")}
            icon={ZoomOut}
            disabled={view.scale <= MIN_IMAGE_ZOOM}
            onClick={() => zoomByFactor(1 / BUTTON_STEP)}
          />
          <span className="min-w-[52px] text-center text-[12px] tabular-nums">
            {`${Math.round(view.scale * 100)}%`}
          </span>
          <PreferenceButton
            label={t("Zoom in")}
            icon={ZoomIn}
            disabled={view.scale >= MAX_IMAGE_ZOOM}
            onClick={() => zoomByFactor(BUTTON_STEP)}
          />
          <PreferenceButton
            label={t("Fit")}
            icon={Maximize}
            onClick={resetView}
          />
          <PreferenceButton label={t("Close")} icon={X} onClick={onClose} />
        </div>
      </div>
    </div>,
    document.body,
  );
}

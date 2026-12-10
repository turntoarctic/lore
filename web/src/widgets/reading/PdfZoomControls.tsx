import { RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  DEFAULT_PDF_ZOOM,
  PDF_ZOOM_OPTIONS,
  type PdfZoomPreference,
} from "@/utils/reading-zoom";
import { PreferenceButton } from "./ReaderDisplayControls";

/**
 * PDF 阅读器的缩放栏。
 *
 * 悬浮在面板底部而非滚动容器内部，因此不会随页面滚走。百分比显示的是
 * 实际落地的宽度：被画布预算钳制的 400% 请求会显示 215%，
 * 菜单则标出产生该结果的档位。
 */
export function PdfZoomControls({
  preference,
  effectivePercent,
  visible,
  canZoomIn,
  canZoomOut,
  percentFor,
  onZoomIn,
  onZoomOut,
  onSelect,
  onReset,
  onActiveChange,
}: {
  preference: PdfZoomPreference;
  /** 实际渲染的百分比，钳制可能使其降低。 */
  effectivePercent: number;
  visible: boolean;
  /** 再进一步也不会改变绘制宽度时为 false。 */
  canZoomIn: boolean;
  canZoomOut: boolean;
  /**
   * 档位在本页实际落地的百分比。
   *
   * 工具栏显示的是落地值，按请求值标注的行会让两者不一致：
   * `MIN_PAGE_WIDTH`（240px）高于 Letter 页的 25%（204px），
   * 选择"25%"实际绘制 29%，工具栏显示 29%，菜单却仍声称 25%。
   * 现在行内打印落地值。
   */
  percentFor: (scale: number) => number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onSelect: (next: PdfZoomPreference) => void;
  onReset: () => void;
  /** 上报指针是否停留，使悬停时缩放栏不隐藏。 */
  onActiveChange: (active: boolean) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  // ref 同时包裹触发器*与*菜单，因此菜单行上的 pointerdown 不会在该行的
  // click 触发前被判定为"外部"。
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const root = rootRef.current;
      if (root && !root.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      // 仅靠 `preventDefault()` 无法拦下引导学习处理器的 Escape：
      // 后者监听 `document` 且只为可见的 `[role=dialog]` 让路，
      // 而本菜单是 `role="menu"`。两个监听器位于同一节点，
      // `preventDefault` 从不能阻止事件送达对方。在这里阻止传播，
      // 才能真正做到一次 Escape 只关闭菜单而不退出学习模式。
      event.stopPropagation();
      // 焦点回到菜单所属的触发器，避免键盘用户关闭后落在 `<body>` 上。
      rootRef.current?.querySelector<HTMLElement>('[aria-haspopup="menu"]')?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    // 捕获阶段：无论谁先注册，都会先于学习模式监听器执行。
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  // 两个上限都来自父组件，它掌握画布预算所依赖的页面几何。在这里用请求
  // 比例判断是错的：预算可能把 4 倍请求钳制到 211%，因此将
  // `preference.scale` 与 MAX_PDF_ZOOM 比较会让放大保持可用，
  // 而每次按压都是空操作。
  const atFloor = !canZoomOut;
  const atCeiling = !canZoomIn;
  const currentZoomLabel =
    preference.mode === "text"
      ? t("Fit text")
      : preference.mode === "fit"
        ? t("Fit page")
        : `${effectivePercent}%`;

  return (
    <div
      // 包裹层横跨面板全宽以便工具栏居中，但它绝不能成为命中目标：
      // 它是滚动容器的绝对定位兄弟节点，一个对指针不透明的包裹层会吞掉
      // 每页底部区域的滚轮/ctrl+滚轮、文本选择与标注点击。
      // 只有工具栏自身重新启用指针事件。`opacity-0` 只是隐藏缩放栏，
      // 并不把它移出 Tab 顺序，键盘用户可能落在看不见的控件上。
      // `focus-within` 在焦点进入时立刻显示它，既保持可用，
      // 又不在隐藏时成为命中目标（上面的 `pointer-events-none`）。
      className={`pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center transition-opacity duration-150 focus-within:opacity-100 ${
        visible ? "opacity-100" : "opacity-0"
      }`}
    >
      <div
        ref={rootRef}
        role="toolbar"
        // 指针处理器放在工具栏而非包裹层上：包裹层对指针透明，
        // 处理器永远不会触发，缩放栏会在使用中隐藏。
        onPointerEnter={() => onActiveChange(true)}
        onPointerLeave={() => onActiveChange(false)}
        // 把缩放栏标记为阅读器的一部分供键盘快捷键识别，
        // 否则快捷键只看滚动根（本元素的兄弟节点）。
        data-pdf-zoom-controls=""
        aria-label={t("Zoom level")}
        // 方向键在这里处理，在工具栏上而非菜单上：菜单打开时焦点仍在
        // 触发器——菜单的*兄弟*节点——菜单上的处理器永远收不到 keydown。
        // 工具栏同时包含两者，因此无论焦点在栏内何处都会触发。
        onKeyDown={(event) => {
          if (!open) return;
          const rows = Array.from(
            menuRef.current?.querySelectorAll<HTMLElement>(
              '[role="menuitemradio"]',
            ) ?? [],
          );
          if (rows.length === 0) return;
          const at = rows.indexOf(document.activeElement as HTMLElement);
          const focusAt = (index: number) =>
            rows[(index + rows.length) % rows.length].focus();
          if (event.key === "ArrowDown") {
            event.preventDefault();
            focusAt(at < 0 ? 0 : at + 1);
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            focusAt(at < 0 ? rows.length - 1 : at - 1);
          } else if (event.key === "Home") {
            event.preventDefault();
            focusAt(0);
          } else if (event.key === "End") {
            event.preventDefault();
            focusAt(rows.length - 1);
          }
        }}
        className="pointer-events-auto relative flex items-center gap-0.5 rounded-xl border border-[var(--border)] bg-[var(--background)] px-1.5 py-1 text-[var(--foreground)] shadow-[0_8px_24px_rgba(0,0,0,0.12)]"
      >
        <PreferenceButton
          label={t("Zoom out")}
          icon={ZoomOut}
          disabled={atFloor}
          onClick={onZoomOut}
        />
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={`${t("Zoom level")}: ${currentZoomLabel}`}
          onClick={() => setOpen((value) => !value)}
          // 对看不到页面尺寸变化的读者，百分比是步进唯一的反馈，
          // 因此在变化时播报。用 `polite` 而非 `assertive`：滚轮手势会产生
          // 大量更新，不得打断正在朗读的内容。
          aria-live="polite"
          aria-atomic="true"
          className="h-7 min-w-[58px] rounded-lg px-2 text-[12px] tabular-nums transition hover:bg-[color-mix(in_srgb,currentColor_10%,transparent)]"
        >
          {preference.mode === "text"
            ? t("Fit text")
            : preference.mode === "fit"
              ? t("Fit page")
              : `${effectivePercent}%`}
        </button>
        <PreferenceButton
          label={t("Zoom in")}
          icon={ZoomIn}
          disabled={atCeiling}
          onClick={onZoomIn}
        />
        <PreferenceButton
          label={t("Reset zoom")}
          icon={RotateCcw}
          onClick={onReset}
        />

        {open && (
          <div
            role="menu"
            aria-label={t("Zoom level")}
            ref={menuRef}
            className="absolute bottom-full left-1/2 mb-2 min-w-[132px] -translate-x-1/2 rounded-xl border border-[var(--border)] bg-[var(--background)] p-1.5 shadow-xl"
          >
            {(
              [
                { mode: "text", label: t("Fit text") },
                { mode: "fit", label: t("Fit page") },
              ] as const
            ).map((row) => (
              <button
                key={row.mode}
                type="button"
                // 这些行是多选一中的选项，属于单选组：
                // `aria-checked` 才是屏幕阅读器播报的内容，
                // `aria-current` 属于导航地标。
                role="menuitemradio"
                aria-checked={preference.mode === row.mode}
                onClick={() => {
                  onSelect({ mode: row.mode });
                  setOpen(false);
                }}
                className="flex h-8 w-full items-center rounded-lg px-2.5 text-left text-[12px] hover:bg-[color-mix(in_srgb,currentColor_10%,transparent)]"
              >
                {row.label}
              </button>
            ))}
            {PDF_ZOOM_OPTIONS.map((scale) => (
              <button
                key={scale}
                type="button"
                role="menuitemradio"
                // 单选行暴露的是 `aria-checked`；`aria-current` 用于导航
                // 地标，在这里纯粹是选错了属性。
                aria-checked={
                  preference.mode === "fixed" &&
                  Math.abs(preference.scale - scale) < 0.001
                }
                onClick={() => {
                  onSelect({ mode: "fixed", scale });
                  setOpen(false);
                }}
                className="flex h-8 w-full items-center rounded-lg px-2.5 text-left text-[12px] tabular-nums hover:bg-[color-mix(in_srgb,currentColor_10%,transparent)]"
              >
                {`${percentFor(scale)}%`}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

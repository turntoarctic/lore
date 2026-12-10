import { useEffect, useState } from "react";
import { usePathname } from "@/router/navigation";
import { ChevronLeft, ChevronRight, Sparkles, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import {
  TOUR_STEPS,
  useSettings,
} from "@/modules/settings/store/SettingsStore";

// 跨路由引导导览。挂载在设置布局中，使同一实例在子页面之间导航时
// 得以存活。每次步骤切换后，控制器通过 router.push 跳转到该步骤的
// 路由；这里要等到路径名匹配且目标 ``data-tour`` 元素存在后才绘制，
// 避免在过渡中途对一块空白区域打光。
//
// 视觉设计：
//   • 柔和的全屏遮罩（不做生硬的镂空）加上围绕目标的半透明高亮环
//     —— 观感更接近"看这里"，而不是"模态阻断"。
//   • 提示卡片带有步骤胶囊（3 / 10）、分区标题 + 简短描述，以及
//     上一步 / 下一步 + 跳过控件。
//   • 方向键 + Esc 作为键盘快捷键，使导览式的引导不依赖鼠标。
const TOOLTIP_W = 340;
const TOOLTIP_H_EST = 200;
const SCROLL_PADDING = 80;
const HIGHLIGHT_PAD = 10;

export function SettingsTourOverlay() {
  const { t } = useTranslation();
  const pathname = usePathname();
  const { tourStepIndex, advanceTour, goBackTour, skipTour } = useSettings();
  const [rect, setRect] = useState<DOMRect | null>(null);

  const guideStep =
    tourStepIndex >= 0 && tourStepIndex < TOUR_STEPS.length
      ? TOUR_STEPS[tourStepIndex]
      : null;
  const totalSteps = TOUR_STEPS.length;
  const isFirst = tourStepIndex <= 0;
  const isLast = tourStepIndex === totalSteps - 1;

  // "想要"的目标身份。它在两次渲染之间变化时，先在渲染期间丢弃
  // 上一次解析的 rect（React 的"保存上一渲染信息"模式），再由下方
  // 的 effect 解析新的。
  const wantKey = guideStep
    ? `${guideStep.target}@${guideStep.route}@${pathname}`
    : null;
  const [resolvedFor, setResolvedFor] = useState<string | null>(null);
  if (resolvedFor !== wantKey) {
    setResolvedFor(wantKey);
    if (rect !== null) setRect(null);
  }

  // 解析目标元素。需要短暂重试，因为步骤切换时新的子页面可能尚未
  // 挂载（Next.js 的路由过渡是异步的）。8 次 × 80ms = 640ms 上限；
  // 对任何正常的客户端路由切换都足够，也远低于可感知的预算。
  useEffect(() => {
    if (!guideStep) return;
    if (!pathname.startsWith(guideStep.route)) return;
    let cancelled = false;
    let attempt = 0;
    const tryResolve = () => {
      if (cancelled) return;
      const el = document.querySelector(`[data-tour="${guideStep.target}"]`);
      if (el) {
        // 在测量之前先把目标滚动进视野，避免像工具栏"应用"按钮这样
        // 位于远处的目标被绘制到屏幕之外。
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        // 推迟一帧再测量，让滚动动画先稳定下来。
        window.requestAnimationFrame(() => {
          if (cancelled) return;
          setRect(el.getBoundingClientRect());
        });
        return;
      }
      attempt += 1;
      if (attempt < 8) {
        window.setTimeout(tryResolve, 80);
      }
    };
    const raf = window.requestAnimationFrame(tryResolve);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
    };
  }, [guideStep, pathname]);

  // 用户调整窗口尺寸时保持高亮同步。
  useEffect(() => {
    if (!guideStep) return;
    const onResize = () => {
      const el = document.querySelector(`[data-tour="${guideStep.target}"]`);
      if (el) setRect(el.getBoundingClientRect());
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [guideStep]);

  // 键盘快捷键。Esc 跳过；←/→ 导航。
  useEffect(() => {
    if (!guideStep) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        skipTour();
      } else if (e.key === "ArrowRight" || e.key === "Enter") {
        e.preventDefault();
        advanceTour();
      } else if (e.key === "ArrowLeft" && !isFirst) {
        e.preventDefault();
        goBackTour();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [guideStep, advanceTour, goBackTour, skipTour, isFirst]);

  if (!guideStep || !rect) return null;

  const holeLeft = rect.left - HIGHLIGHT_PAD;
  const holeTop = rect.top - HIGHLIGHT_PAD;
  const holeW = rect.width + HIGHLIGHT_PAD * 2;
  const holeH = rect.height + HIGHLIGHT_PAD * 2;

  // 提示框位置：优先放在高亮下方；若会溢出则翻转到上方；水平方向
  // 做钳制，让卡片保持在屏幕内。
  const wouldOverflowBelow =
    holeTop + holeH + 16 + TOOLTIP_H_EST > window.innerHeight - SCROLL_PADDING;
  const tooltipTop = wouldOverflowBelow
    ? Math.max(16, holeTop - TOOLTIP_H_EST - 16)
    : Math.min(holeTop + holeH + 16, window.innerHeight - TOOLTIP_H_EST - 16);
  const tooltipLeft = Math.max(
    16,
    Math.min(holeLeft, window.innerWidth - TOOLTIP_W - 16),
  );

  return (
    <div className="fixed inset-0 z-[9999] pointer-events-none">
      {/* 柔和遮罩 —— 禁用了 pointer-events，用户仍可以点击被高亮的
          控件。点击穿透是有意为之：导览负责描述，不进行阻断。 */}
      <div className="absolute inset-0 bg-[var(--overlay)] backdrop-blur-[1px] transition-opacity duration-200" />

      {/* 围绕目标的高亮环。柔和的外发光 + 清晰的内描边，比生硬的
          镂空更像"聚光灯"。 */}
      <div
        className="absolute rounded-2xl ring-2 ring-[var(--primary)] ring-offset-2 ring-offset-transparent transition-all duration-300"
        style={{
          left: holeLeft,
          top: holeTop,
          width: holeW,
          height: holeH,
          boxShadow:
            "0 0 0 9999px rgba(0,0,0,0.35), 0 0 32px rgba(var(--primary-rgb,212,160,90), 0.45)",
        }}
      />

      {/* 提示框 */}
      <div
        className="pointer-events-auto absolute z-10 w-[340px] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)] shadow-[0_24px_60px_-12px_rgba(0,0,0,0.3)] animate-fade-in"
        style={{ top: tooltipTop, left: tooltipLeft }}
        role="dialog"
        aria-labelledby="tour-title"
      >
        {/* 步骤进度条 —— 横贯卡片顶部的细条。 */}
        <div className="h-1 w-full bg-[var(--muted)]/40">
          <div
            className="h-full bg-[var(--foreground)] transition-all duration-500"
            style={{
              width: `${((tourStepIndex + 1) / totalSteps) * 100}%`,
            }}
          />
        </div>

        <div className="px-5 pt-4 pb-3">
          {/* 头部行：步骤胶囊 + 跳过 × */}
          <div className="mb-3 flex items-center justify-between">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--muted)]/50 px-2.5 py-1 text-[11px] font-medium text-[var(--muted-foreground)]">
              <Sparkles className="h-3 w-3" />
              <span>
                {t("Step {{current}} of {{total}}", {
                  current: tourStepIndex + 1,
                  total: totalSteps,
                })}
              </span>
            </div>
            <button
              type="button"
              onClick={skipTour}
              aria-label={t("Skip tour")}
              className="rounded-md p-1 text-[var(--muted-foreground)]/60 transition-colors hover:bg-[var(--muted)]/40 hover:text-[var(--foreground)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <h2
            id="tour-title"
            className="mb-1.5 text-[14px] font-semibold text-[var(--foreground)]"
          >
            {t(guideStep.titleKey)}
          </h2>
          <p className="text-[12.5px] leading-relaxed text-[var(--muted-foreground)]">
            {t(guideStep.descKey)}
          </p>
        </div>

        {/* 底部：上一步 / 下一步 */}
        <div className="flex items-center justify-between gap-2 border-t border-[var(--border)]/60 bg-[var(--background)]/30 px-5 py-3">
          <button
            type="button"
            onClick={goBackTour}
            disabled={isFirst}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-medium text-[var(--muted-foreground)] transition-colors hover:text-[var(--foreground)] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ChevronLeft className="h-3 w-3" />
            {t("Back")}
          </button>
          <button
            type="button"
            onClick={skipTour}
            className="text-[12px] text-[var(--muted-foreground)]/60 transition-colors hover:text-[var(--muted-foreground)]"
          >
            {t("Skip tour")}
          </button>
          <button
            type="button"
            onClick={advanceTour}
            className="inline-flex items-center gap-1 rounded-lg bg-[var(--foreground)] px-3 py-1.5 text-[12px] font-medium text-[var(--background)] transition-opacity hover:opacity-80"
          >
            {isLast ? t("Got it") : t("Next")}
            <ChevronRight className="h-3 w-3" />
          </button>
        </div>
      </div>
    </div>
  );
}

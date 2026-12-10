import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlignLeft,
  BookOpen,
  ChevronRight,
  Code2,
  FileText,
  Film,
  Image as ImageIcon,
  Layers,
  ListChecks,
  Loader2,
  type LucideIcon,
  MessageCircle,
  MousePointerClick,
  Sparkles,
  Sticker,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import type { Block, BlockType, BlockStatus } from "@/utils/book-types";
import Tooltip from "@/core/ui/Tooltip";

const TYPE_ICON: Record<BlockType, LucideIcon> = {
  text: AlignLeft,
  section: BookOpen,
  callout: Sparkles,
  quiz: ListChecks,
  user_note: FileText,
  figure: ImageIcon,
  interactive: MousePointerClick,
  animation: Film,
  code: Code2,
  timeline: Layers,
  flash_cards: Sticker,
  deep_dive: MessageCircle,
  concept_graph: Layers,
};

const TYPE_LABEL_EN: Record<BlockType, string> = {
  text: "Text",
  section: "Section",
  callout: "Callout",
  quiz: "Quiz",
  user_note: "Note",
  figure: "Figure",
  interactive: "Interactive",
  animation: "Animation",
  code: "Code",
  timeline: "Timeline",
  flash_cards: "Flash cards",
  deep_dive: "Deep dive",
  concept_graph: "Concept graph",
};

function shortLabel(block: Block, fallback: string): string {
  const title = (block.title || "").trim();
  if (title) return title;
  const params = (block.params || {}) as Record<string, unknown>;
  const focus = typeof params.focus === "string" ? params.focus.trim() : "";
  if (focus) return focus;
  const role = typeof params.role === "string" ? params.role.trim() : "";
  if (role) return `${fallback} · ${role}`;
  const variant =
    typeof params.variant === "string" ? params.variant.trim() : "";
  if (variant) return `${fallback} · ${variant}`;
  return fallback;
}

function statusDotClass(status: BlockStatus): string {
  switch (status) {
    case "ready":
      return "bg-emerald-500";
    case "generating":
      return "bg-amber-400 animate-pulse";
    case "pending":
      return "bg-[var(--muted-foreground)]/40";
    case "error":
      return "bg-rose-500";
    case "hidden":
      return "bg-[var(--muted-foreground)]/20";
    default:
      return "bg-[var(--muted-foreground)]/40";
  }
}

export interface PageOutlineNavProps {
  blocks: Block[];
  scrollContainer?: HTMLElement | null;
  language?: string;
  /** Parked (a slim handle) or open over the prose. Owned by `PageReader`. */
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
}

export default function PageOutlineNav({
  blocks,
  scrollContainer,
  language: _language,
  collapsed,
  onCollapsedChange,
}: PageOutlineNavProps) {
  const { t } = useTranslation();
  const headerText = t("On this page");
  const collapseTip = t("Hide outline");
  const expandTip = t("Show outline");

  /**
   * 在读者打开之前保持收起，且这一选择在本会话内由读者自己做主。
   *
   * 面板悬浮在正文右缘之上，而正文以 78ch 居中——因此在任何窄于超宽窗口的
   * 环境里，它会在每一章都未经请求地直接打开在正在阅读的段落上。
   * 一个 24px 的把手已是足够的可供性。状态由 `PageReader` 持有而不是这里，
   * 因为本组件在每次章节切换时都会重新挂载，而一个每页都会忘记自己的
   * 偏好不是偏好。
   */
  const setOutlineCollapsed = onCollapsedChange;

  // 跟踪当前位于视野中的块，用于高亮激活项。
  const [activeId, setActiveId] = useState<string | null>(null);
  const visibleBlocks = useMemo(
    () => blocks.filter((b) => b.status !== "hidden"),
    [blocks],
  );

  useEffect(() => {
    if (!scrollContainer || visibleBlocks.length === 0) return;
    const ids = visibleBlocks.map((b) => `block-${b.id}`);
    const elements = ids
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => !!el);
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        // 选择最靠近视口顶部且正在相交的条目。
        const intersecting = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (intersecting.length > 0) {
          const id = intersecting[0].target.id.replace(/^block-/, "");
          setActiveId(id);
        }
      },
      {
        root: scrollContainer,
        rootMargin: "-20% 0px -65% 0px",
        threshold: 0,
      },
    );
    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [scrollContainer, visibleBlocks]);

  const handleJump = (blockId: string) => {
    const el = document.getElementById(`block-${blockId}`);
    if (!el) return;
    setActiveId(blockId);
    el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  if (visibleBlocks.length === 0) return null;

  // 缓动经过调校以感觉自然——与 framer-motion 的 `easeOut` token 相同的曲线，
  // 只是用 CSS bezier 表达。
  const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

  return (
    <div
      className="pointer-events-none absolute right-0 top-1/2 z-20 -translate-y-1/2"
      style={{ transition: `transform 320ms ${EASE}` }}
    >
      {/* 单张可变形态的卡片。宽度 / 圆角 / x 平移在细把手与完整导航之间
          过渡，同时内部导航通过 max-height 自然驱动卡片高度
          （因此绝不会膨胀超过自身内容）。 */}
      <div
        className={[
          "pointer-events-auto relative overflow-hidden bg-[var(--popover)] shadow-[0_0_0_1px_rgb(var(--dt-ink,55_53_47)/0.06),0_12px_32px_-12px_rgb(15_15_15/0.18)]",
          collapsed ? "w-6 rounded-l-md" : "w-56 rounded-2xl",
        ].join(" ")}
        style={{
          transition: [
            `width 320ms ${EASE}`,
            `border-radius 320ms ${EASE}`,
            `transform 320ms ${EASE}`,
            `box-shadow 200ms ease-out`,
          ].join(", "),
          transform: collapsed ? "translateX(0)" : "translateX(-12px)",
        }}
      >
        {/* ── 展开内容：完整大纲列表。保持在文档流中使其高度驱动父卡片；
            隐藏时通过 max-height 折叠到 64px（与把手高度一致）。
            固定的内部宽度使内容在宽度过渡期间保持布局；
            父元素的 overflow:hidden 将其干净地裁剪。 */}
        <nav
          aria-label={headerText}
          aria-hidden={collapsed}
          // 不只是 aria-hidden：折叠后的面板仍然为每个块持有一个按钮，
          // 而没有 `inert` 时 Tab 会落进看不见的东西里。
          // 与 AppShell 中收起抽屉的处理方式一致。
          inert={collapsed ? true : undefined}
          className={[
            "flex w-56 flex-col text-[12.5px]",
            collapsed ? "pointer-events-none" : "pointer-events-auto",
          ].join(" ")}
          style={{
            maxHeight: collapsed ? "64px" : "min(70vh, 520px)",
            opacity: collapsed ? 0 : 1,
            transform: collapsed ? "translateX(8px)" : "translateX(0)",
            transition: collapsed
              ? `max-height 320ms ${EASE}, opacity 140ms ease-out, transform 220ms ${EASE}`
              : `max-height 320ms ${EASE}, opacity 220ms ease-out 100ms, transform 320ms ${EASE} 60ms`,
          }}
        >
          <div className="flex items-center justify-between gap-2 px-3 pb-1 pt-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-[var(--muted-foreground)]">
              <Layers className="h-3 w-3" />
              <span>{headerText}</span>
            </div>
            <Tooltip label={collapseTip}>
              <button
                type="button"
                onClick={() => setOutlineCollapsed(true)}
                aria-label={collapseTip}
                className="rounded p-1 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--background)] hover:text-[var(--foreground)]"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </Tooltip>
          </div>

          <ol className="flex-1 overflow-y-auto px-1.5 py-1.5">
            {visibleBlocks.map((block, idx) => {
              const Icon = TYPE_ICON[block.type] || FileText;
              const fallbackLabel = t(TYPE_LABEL_EN[block.type] || block.type);
              const label = shortLabel(block, fallbackLabel);
              const isActive = block.id === activeId;
              const isError = block.status === "error";
              const isLoading =
                block.status === "pending" || block.status === "generating";

              return (
                <li key={block.id} className="[&>span]:w-full">
                  <Tooltip label={`${fallbackLabel} · ${label}`}>
                    <button
                    type="button"
                    onClick={() => handleJump(block.id)}
                    className={[
                      "group flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors duration-150",
                      isActive
                        ? "bg-[var(--primary)]/10 text-[var(--foreground)]"
                        : "text-[var(--muted-foreground)] hover:bg-[var(--background)] hover:text-[var(--foreground)]",
                    ].join(" ")}
                  >
                    <span
                      className={[
                        "shrink-0 transition-colors",
                        isActive
                          ? "text-[var(--primary)]"
                          : "text-[var(--muted-foreground)] group-hover:text-[var(--foreground)]",
                      ].join(" ")}
                    >
                      {isLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : isError ? (
                        <AlertCircle className="h-3.5 w-3.5 text-rose-500" />
                      ) : (
                        <Icon className="h-3.5 w-3.5" />
                      )}
                    </span>
                    <span className="flex min-w-0 flex-1 items-center gap-1.5">
                      <span className="shrink-0 text-[10.5px] tabular-nums text-[var(--muted-foreground)]/70">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <span className="truncate">{label}</span>
                    </span>
                    <span
                      className={[
                        "shrink-0 h-1.5 w-1.5 rounded-full",
                        statusDotClass(block.status),
                      ].join(" ")}
                    />
                    </button>
                  </Tooltip>
                </li>
              );
            })}
          </ol>
        </nav>

        {/* ── Collapsed handle: chevron-only button overlays the same card  */}
        <div
          className={[
            "absolute inset-0 [&>span]:h-full [&>span]:w-full",
            collapsed ? "pointer-events-auto" : "pointer-events-none",
          ].join(" ")}
        >
          <Tooltip label={expandTip} suppressed={!collapsed}>
            <button
              type="button"
              onClick={() => setOutlineCollapsed(false)}
              aria-label={expandTip}
              aria-hidden={!collapsed}
              tabIndex={collapsed ? 0 : -1}
              className="group flex h-full w-full items-center justify-center text-[var(--muted-foreground)] transition-colors hover:text-[var(--foreground)]"
              style={{
                opacity: collapsed ? 1 : 0,
                transform: collapsed ? "translateX(0)" : "translateX(-6px)",
                transition: collapsed
                  ? `opacity 220ms ease-out 120ms, transform 320ms ${EASE} 80ms`
                  : `opacity 140ms ease-out, transform 220ms ${EASE}`,
              }}
            >
              <ChevronRight className="h-3.5 w-3.5 rotate-180 transition-transform duration-200 group-hover:-translate-x-0.5" />
            </button>
          </Tooltip>
        </div>
      </div>
    </div>
  );
}

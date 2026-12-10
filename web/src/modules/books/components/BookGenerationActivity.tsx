import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Pause, Play, RefreshCcw } from "lucide-react";
import { useTranslation } from "react-i18next";

import {
  ActivityDivider,
  ActivityHeader,
  ActivityRow,
  ActivityStack,
  StatusDot,
} from "@/widgets/activity";
import { buildBookActivity, formatElapsed } from "@/utils/book-activity";
import type { BookProgress } from "@/utils/book-progress";
import type { Book, GenerationSummary, Page, Spine } from "@/utils/book-types";

export interface BookGenerationActivityProps {
  book: Book | null;
  pages: Page[];
  spine?: Spine | null;
  generation?: GenerationSummary | null;
  progress: BookProgress;
  onOpenPage?: (pageId: string) => void;
  onPause?: () => void;
  onResume?: () => void;
  pausing?: boolean;
  resuming?: boolean;
  className?: string;
}

/** 在所有视图和所有阶段，该条都是一行、一个高度。 */
const STRIP_HEIGHT = 46;

/**
 * 图书正在做什么，浓缩为一行，历史记录一次点击可达。
 *
 * 取代 `BookProgressTimeline`，后者把同一次运行显示了两遍：
 * 一张拼接进创建器滚动内容的渐变卡片，和角落里重复其百分比的悬浮 chip。
 * 两者都由六个聚合阶段 chip 和一个凭空捏造的 `stages_done / 6` 数字构成——
 * 而引擎当时正发出按章节、按块的粒度事件，却没有任何东西渲染它们。
 *
 * 四条规则：
 *
 * - **永远恰好一行。** 固定高度，条不会在工作开始或结束时引起页面重排。
 *   那种重排正是其前身的全部问题所在。
 * - **其余是一个层，而非一个区块。** 点击会在内容*之上*打开一个 popover，
 *   容纳已完成的内容。正在运行的条目留在行上，两处永远不会说重复的话。
 * - **行是真实的动作**，以它们所触及的内容命名——读者自己的章节，
 *   而不是内部阶段名。
 * - **一条手动出口始终在行上。** 运行中可以暂停，停止后可以恢复。
 */
export default function BookGenerationActivity({
  book,
  pages,
  spine,
  generation,
  progress,
  onOpenPage,
  onPause,
  onResume,
  pausing = false,
  resuming = false,
  className = "",
}: BookGenerationActivityProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  const activity = useMemo(
    () =>
      buildBookActivity({
        book,
        pages,
        spine,
        generation,
        progress,
        t, 
      }),
    [book, pages, spine, generation, progress, t],
  );

  // 该条共用一个时钟。`now` 用 state 而非裸的重渲染触发器，
  // 使经过时间在*这里*、上方 memo 之外推导：放在 memo 内部计算意味着
  // 只有事件碰巧到达时它才会动，这正是卡住的原因——数字整个阶段一动不动，
  // 然后突然跳变。
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!activity.live) return;
    // 间隔定时器是唯一的写入者。在这里同步地再设置一次 `now` 会形成级联
    // 渲染（React Compiler 规则禁止它），而且毫无收益：第一次 tick
    // 会在一秒内到达，显示精度本来就是整秒。
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [activity.live]);

  // A layer over the page closes the way layers do: click away, or Escape.
  const close = useCallback(() => setOpen(false), []);
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, close]);

  const settled = !activity.live;

  // 层中容纳的内容：已完成的工作。行上已经指明了正在运行的内容，
  // 而仍在队列中的章节还没有可报告的东西。
  const history = useMemo(() => {
    const preparation = activity.preparation.filter(
      (row) => row.state !== "running" && Boolean(row.detail),
    );
    const chapters = activity.chapters.filter(
      (row) => row.state !== "running" && !row.queued,
    );
    return {
      preparation,
      chapters,
      size: preparation.length + chapters.length,
    };
  }, [activity]);

  /**
   * 该条存在的意义是报告工作。没有工作在发生时它就消失。
   *
   * 三种状态配得上它：有东西在运行、生成已暂停、或一次编译丢失需要重启——
   * 后两者因为它们是仅有的回来途径。其他一切（一本已完成的书、一本停在
   * 骨架处等待确认的书）曾得到一个写着"Preparing your book"的条，
   * 带着旋转的球，悬在一个毫无事情发生的页面之上。
   */
  if (activity.empty) return null;
  if (
    !activity.live &&
    activity.phase !== "paused" &&
    activity.phase !== "interrupted"
  ) {
    return null;
  }

  const duration =
    activity.runStartedAt != null
      ? formatElapsed(
          Math.max(0, Math.round((now - activity.runStartedAt) / 1000)),
        )
      : null;

  return (
    <div
      ref={wrapRef}
      // `relative` anchors the layer; `shrink-0` keeps the strip out of the
      // view's height negotiation, so the reader below owns whatever is left.
      className={`relative shrink-0 border-b border-[var(--border)] ${className}`}
    >
      <div
        className="mx-auto flex w-full max-w-[78ch] items-center gap-3 px-6"
        style={{ height: STRIP_HEIGHT }}
      >
        <ActivityHeader
          orb={activity.orb}
          orbSpeed={activity.orbSpeed}
          label={activity.label}
          duration={duration}
          settled={settled}
          expandable={history.size > 0}
          expanded={open}
          onToggle={() => setOpen((current) => !current)}
          className="min-w-0 flex-1"
        />
        {activity.chaptersTotal > 0 && (
          <span className="shrink-0 text-[12px] font-medium tabular-nums text-[var(--muted-foreground)] opacity-60">
            {t("{{done}}/{{total}} chapters", {
              done: activity.chaptersReady,
              total: activity.chaptersTotal,
            })}
          </span>
        )}
        {activity.live && onPause && (
          <ControlButton
            onClick={onPause}
            busy={pausing}
            icon={<Pause className="h-3 w-3" />}
            label={t("Pause generation")}
            busyLabel={t("Pausing…")}
          />
        )}
        {!activity.live &&
          onResume &&
          (activity.phase === "paused" || activity.phase === "interrupted") && (
            <ControlButton
              onClick={onResume}
              busy={resuming}
              icon={
                activity.phase === "interrupted" ? (
                  <RefreshCcw className="h-3 w-3" />
                ) : (
                  <Play className="h-3 w-3" />
                )
              }
              label={
                activity.phase === "interrupted"
                  ? t("Continue generating")
                  : t("Resume generation")
              }
              busyLabel={t("Resuming…")}
            />
          )}
      </div>

      {open && history.size > 0 && (
        // 刻意使用两个元素。用 `-translate-x-1/2` 居中和用 `dt-detail-in`
        // 做动画都想要 `transform`，而关键帧获胜——它们以 `transform: none`
        // 结束，因此层弹出时左边缘停在中线上（明显偏右），并在动画结束时
        // 突然归位。外层盒子拥有定位，用 flex 而非 transform；
        // 内层元素拥有运动。
        <div className="absolute inset-x-0 top-full z-40 flex justify-center px-6">
          <div
            role="dialog"
            aria-label={t("Finished so far")}
            // A layer gets a layer's surface: staying readable over arbitrary
            // 内容是边框、圆角和阴影真正在工作而非装饰的少数情形之一。
            className="dt-detail-in mt-1 max-h-[min(60vh,460px)] w-full max-w-[32rem] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--card)] p-3 shadow-lg"
          >
            <ActivityStack alignUnderOrb={false}>
              {history.preparation.map((row) => (
                <ActivityRow
                  key={row.id}
                  state={row.state}
                  title={row.title}
                  detail={row.detail}
                />
              ))}
              {history.chapters.length > 0 && (
                <ActivityDivider label={t("Chapters")} />
              )}
              {history.chapters.map((row) => (
                <ActivityRow
                  key={row.id}
                  state={row.state}
                  title={
                    onOpenPage && row.pageId ? (
                      <span
                        role="link"
                        tabIndex={0}
                        onClick={(event) => {
                          // 行拥有折叠；标题拥有导航。
                          event.stopPropagation();
                          close();
                          onOpenPage(row.pageId!);
                        }}
                        onKeyDown={(event) => {
                          if (event.key !== "Enter" && event.key !== " ")
                            return;
                          event.stopPropagation();
                          event.preventDefault();
                          close();
                          onOpenPage(row.pageId!);
                        }}
                        className="cursor-pointer decoration-[var(--muted-foreground)] underline-offset-2 hover:underline"
                      >
                        {row.title}
                      </span>
                    ) : (
                      row.title
                    )
                  }
                  detail={row.detail}
                >
                  {row.blocks?.length ? (
                    <ul className="space-y-px py-0.5">
                      {row.blocks.map((block) => (
                        <li
                          key={block.key}
                          className="flex items-center gap-2 text-[13px] text-[var(--muted-foreground)]"
                        >
                          <StatusDot state={block.state} />
                          <span>{block.label}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </ActivityRow>
              ))}
            </ActivityStack>
          </div>
        </div>
      )}
    </div>
  );
}

/** A small text control on the strip — same weight as the status beside it. */
function ControlButton({
  onClick,
  busy,
  icon,
  label,
  busyLabel,
}: {
  onClick: () => void;
  busy: boolean;
  icon: React.ReactNode;
  label: string;
  busyLabel: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-[12px] font-medium text-[var(--muted-foreground)] transition-colors hover:bg-[var(--muted)] hover:text-[var(--foreground)] disabled:cursor-not-allowed disabled:opacity-50"
    >
      {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : icon}
      {busy ? busyLabel : label}
    </button>
  );
}

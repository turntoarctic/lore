export type SequentialReadDirection = "previous" | "next";
export type ChapterScrollPlacement = "start" | "end";

/** 亚像素级别的布局差异不应被误判为未读页面。 */
export const SCROLL_EDGE_TOLERANCE_PX = 2;

interface ScrollMetrics {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

/**
 * 返回章内的下一个阅读位置，已到达该边缘时返回 null。
 *
 * 一屏减去少量重叠，避免行恰好在视口边界处被拆开。该函数是纯函数，
 * 因此无需构造 React 或 DOM 夹具即可测试浏览器行为。
 */
export function sequentialReadTarget(
  metrics: ScrollMetrics,
  direction: SequentialReadDirection,
): number | null {
  // 已分离或隐藏的阅读器可能报告高度为零的 client 盒子。
  // 它没有任何可读的屏幕内容，因此让调用方保持当前位置。
  if (metrics.clientHeight <= SCROLL_EDGE_TOLERANCE_PX) return null;
  const maxScrollTop = Math.max(0, metrics.scrollHeight - metrics.clientHeight);
  if (maxScrollTop <= SCROLL_EDGE_TOLERANCE_PX) return null;

  const step = Math.max(
    metrics.clientHeight * 0.9,
    SCROLL_EDGE_TOLERANCE_PX + 1,
  );
  if (direction === "next") {
    const remaining = maxScrollTop - metrics.scrollTop;
    if (remaining <= SCROLL_EDGE_TOLERANCE_PX) return null;
    return Math.min(metrics.scrollTop + step, maxScrollTop);
  }

  if (metrics.scrollTop <= SCROLL_EDGE_TOLERANCE_PX) return null;
  return Math.max(metrics.scrollTop - step, 0);
}

export function chapterReadingPercent(metrics: ScrollMetrics): number {
  const maxScrollTop = Math.max(0, metrics.scrollHeight - metrics.clientHeight);
  if (maxScrollTop <= SCROLL_EDGE_TOLERANCE_PX) return 0;
  const percent = Math.round((metrics.scrollTop / maxScrollTop) * 100);
  return Math.min(100, Math.max(0, percent));
}

/** 聊天记录列表的纯逻辑(侧栏 HistoryList 与资料域聊天历史页共用):
 *  日历桶(今天/一周内/更早)+ 搜索匹配(标题或精确时间)+ 按创建时间排序。
 *  排序偏好与侧栏共用同一 localStorage 键(lore-record-sort)。 */
import { exactTime } from "@/lib/relative-time";
import type { ConversationInfo } from "../contracts";

export type DayBucket = "today" | "week" | "earlier";

export function bucketOf(createdAt: string): DayBucket {
  const date = new Date(createdAt);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (date >= startOfToday) return "today";
  const weekAgo = new Date(startOfToday);
  weekAgo.setDate(weekAgo.getDate() - 7);
  if (date >= weekAgo) return "week";
  return "earlier";
}

export const BUCKET_ORDER: DayBucket[] = ["today", "week", "earlier"];

export const SORT_KEY = "lore-record-sort";
export type SortMode = "latest" | "earliest";

export function loadSortMode(): SortMode {
  return localStorage.getItem(SORT_KEY) === "earliest" ? "earliest" : "latest";
}

/** 标题或精确时间含关键字的行,按所选方向排序 */
export function filterSortConversations(
  rows: ConversationInfo[],
  query: string,
  sort: SortMode,
): ConversationInfo[] {
  const needle = query.trim().toLowerCase();
  const matched = needle
    ? rows.filter(
        (row) =>
          (row.title ?? "").toLowerCase().includes(needle) ||
          exactTime(row.created_at).toLowerCase().includes(needle),
      )
    : rows;
  return [...matched].sort((a, b) =>
    sort === "latest"
      ? new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      : new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
  );
}

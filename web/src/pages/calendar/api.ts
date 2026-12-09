/** 日历页 API:日程事件 CRUD(挂在 /api/workspaces/{wid}/calendar/events 下)。
 *  Date 入参只在此边界转 ISO(后端存 UTC,检索窗口按 ISO 交集过滤)。 */
import type {
  CalendarEventCreate,
  CalendarEventInfo,
  CalendarEventList,
  CalendarEventUpdate,
} from "../../contracts";
import i18n from "../../i18n";
import { BASE, check } from "../../lib/api-client";
import { authHeaders } from "../../lib/auth";

/** 本地草稿(start/end 为本地 Date;end=null 表示无结束:all-day 单天或未定时) */
export interface EventDraft {
  title: string;
  all_day: boolean;
  start: Date;
  end: Date | null;
  notes: string | null;
  color: string | null;
}

/** 本地日期键 "YYYY-MM-DD"(对比/分组按本地当天) */
export const dayKey = (date: Date) =>
  date.getFullYear() +
  "-" +
  String(date.getMonth() + 1).padStart(2, "0") +
  "-" +
  String(date.getDate()).padStart(2, "0");

export const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate());

/** 后端返回无时区偏移的 UTC 串(Task 3 约定:请求带 Z,pydantic 存 naive UTC
 *  墙钟,响应原样吐回);无偏移标记时补 Z,否则 JS 会按本地时间解析,
 *  显示漂移且编辑回存会累计偏移。所有事件时间的解析都走这里。 */
export const parseDateTime = (value: string): Date =>
  /(?:Z|[+-]\d{2}:?\d{2})$/.test(value) ? new Date(value) : new Date(`${value}Z`);

/** 事件列表(from/to 可选 ISO 窗口,含端点;按 start_at 升序) */
export async function listEvents(
  workspaceId: string,
  from?: Date,
  to?: Date,
): Promise<CalendarEventInfo[]> {
  const params = new URLSearchParams();
  if (from) params.set("from", from.toISOString());
  if (to) params.set("to", to.toISOString());
  const res = await fetch(
    `${BASE}/workspaces/${encodeURIComponent(workspaceId)}/calendar/events?${params}`,
    { headers: authHeaders() },
  );
  return (await check<CalendarEventList>(res)).items;
}

export async function createEvent(
  workspaceId: string,
  draft: EventDraft,
): Promise<CalendarEventInfo> {
  const body: CalendarEventCreate = {
    title: draft.title,
    all_day: draft.all_day,
    start_at: draft.start.toISOString(),
    end_at: draft.end?.toISOString() ?? null,
    notes: draft.notes || null,
    color: draft.color,
  };
  const res = await fetch(
    `${BASE}/workspaces/${encodeURIComponent(workspaceId)}/calendar/events`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify(body),
    },
  );
  return check<CalendarEventInfo>(res);
}

/** 部分更新(只发改动字段;end/notes/color 传 null 清空,title/all_day/start 不传 null) */
export async function updateEvent(
  workspaceId: string,
  eventId: string,
  changed: Partial<EventDraft>,
): Promise<CalendarEventInfo> {
  const body: CalendarEventUpdate = {};
  if (changed.title !== undefined) body.title = changed.title;
  if (changed.all_day !== undefined) body.all_day = changed.all_day;
  if (changed.start !== undefined) body.start_at = changed.start.toISOString();
  if (changed.end !== undefined) body.end_at = changed.end ? changed.end.toISOString() : null;
  if (changed.notes !== undefined) body.notes = changed.notes;
  if (changed.color !== undefined) body.color = changed.color;
  const res = await fetch(
    `${BASE}/workspaces/${encodeURIComponent(workspaceId)}/calendar/events/${encodeURIComponent(eventId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify(body),
    },
  );
  return check<CalendarEventInfo>(res);
}

/** 删除事件(204) */
export async function deleteEvent(workspaceId: string, eventId: string): Promise<void> {
  const res = await fetch(
    `${BASE}/workspaces/${encodeURIComponent(workspaceId)}/calendar/events/${encodeURIComponent(eventId)}`,
    { method: "DELETE", headers: authHeaders() },
  );
  if (!res.ok) throw new Error(i18n.t("lib.request_failed", { status: res.status }));
}

/** 学习日历:真实月网格 + 后端日程事件。月视图格子按日挂事件(all-day
 *  通栏色条 / 定时事件「时间 + 标题」chip,超出折叠 +N 跳日程视图),点
 *  空白建事件、点色条改事件(EventEditor 弹窗);日程视图把当月事件按日
 *  分组。取数窗口盖住整张 42 格网格(尾部格子在月末 +6 天之外),换月/
 *  换工作区重取。 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import type { CalendarEventInfo } from "../../contracts";
import {
  FeaturePage,
  PageHeader,
  pageActionClass,
} from "@/components/layout/feature-page";
import EventEditor from "./EventEditor";
import { createEvent, dayKey, deleteEvent, listEvents, parseDateTime, startOfDay, updateEvent, type EventDraft } from "./api";

const MAX_CHIPS = 3; // 每格最多平铺的事件数,超出折叠 +N
const DEFAULT_COLOR = "#3d8fb8";

export default function CalendarPage({ workspaceId }: { workspaceId: string }) {
  const { t } = useTranslation();
  const today = new Date();
  const [cursor, setCursor] = useState(
    () => new Date(today.getFullYear(), today.getMonth(), 1),
  );
  const [view, setView] = useState<"month" | "agenda">("month");
  const [events, setEvents] = useState<CalendarEventInfo[] | null>(null); // null = 首次加载
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [editor, setEditor] = useState<{ event: CalendarEventInfo | null; draft: EventDraft } | null>(null);
  const [editorError, setEditorError] = useState("");
  const pending = useRef(false);

  // 周一起始的 6 行月网格
  const weeks = useMemo(() => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const firstWeekday = (first.getDay() + 6) % 7; // Mon=0
    const gridStart = new Date(first);
    gridStart.setDate(first.getDate() - firstWeekday);
    const out: Date[][] = [];
    for (let week = 0; week < 6; week += 1) {
      const row: Date[] = [];
      for (let day = 0; day < 7; day += 1) {
        const cell = new Date(gridStart);
        cell.setDate(gridStart.getDate() + week * 7 + day);
        row.push(cell);
      }
      out.push(row);
    }
    return out;
  }, [cursor]);

  // 取数窗口:网格 42 格 = 1 号 − 首周偏移 起、+41 天止;from 再放宽到
  // 1 号 −6 天(网格起点),to 必须盖到网格末格(只按月末 +6 会漏尾部格子)
  const range = useMemo(() => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const firstWeekday = (first.getDay() + 6) % 7; // Mon=0
    const gridStart = new Date(first);
    gridStart.setDate(first.getDate() - firstWeekday);
    const from = startOfDay(first);
    from.setDate(from.getDate() - 6);
    const to = new Date(gridStart);
    to.setDate(to.getDate() + 41);
    to.setHours(23, 59, 59, 999);
    return { from, to };
  }, [cursor]);

  useEffect(() => {
    let alive = true;
    setEvents(null);
    setError("");
    setEditor(null);
    listEvents(workspaceId, range.from, range.to)
      .then((items) => {
        if (alive) setEvents(items);
      })
      .catch((e) => {
        if (alive) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      alive = false;
    };
  }, [workspaceId, range, reload]);

  const run = useCallback(async (op: () => Promise<void>) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setEditorError("");
    try {
      await op();
    } catch (e) {
      setEditorError(e instanceof Error ? e.message : String(e));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }, []);

  // 事件归位到本地日:end_at 对 all-day 是排他边界(末日 +1 的 00:00),
  // 覆盖到其前一天;定时事件只挂开始日(与参考一致)。长跨度铺 366 天封顶。
  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEventInfo[]>();
    const push = (key: string, ev: CalendarEventInfo) => {
      const list = map.get(key);
      if (list) list.push(ev);
      else map.set(key, [ev]);
    };
    for (const ev of events ?? []) {
      const start = startOfDay(parseDateTime(ev.start_at));
      let last = start;
      if (ev.all_day && ev.end_at) {
        last = startOfDay(parseDateTime(ev.end_at));
        last.setDate(last.getDate() - 1);
      }
      for (let day = start, guard = 0; day <= last && guard < 366; guard += 1) {
        push(dayKey(day), ev);
        day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
      }
    }
    // 每日顺序:all-day 色条在前,定时按开始时间
    for (const list of map.values())
      list.sort(
        (a, b) => Number(b.all_day) - Number(a.all_day) || a.start_at.localeCompare(b.start_at),
      );
    return map;
  }, [events]);

  // 事件落回列表(渲染顺序由 byDay 的每日排序决定)
  const replaceEvent = (next: CalendarEventInfo) =>
    setEvents((prev) => [...(prev ?? []).filter((ev) => ev.id !== next.id), next]);

  const openCreate = (day: Date) =>
    setEditor({
      event: null,
      draft: { title: "", all_day: true, start: startOfDay(day), end: null, notes: "", color: null },
    });

  // 编辑草稿:all-day 还原成「起 = 起日 0 点,end = 末日 +1 的 0 点」
  const openEdit = (ev: CalendarEventInfo) => {
    const start = parseDateTime(ev.start_at);
    let draft: EventDraft;
    if (ev.all_day) {
      const startDay = startOfDay(start);
      let end: Date | null = null;
      if (ev.end_at) {
        const exclusive = startOfDay(parseDateTime(ev.end_at));
        if (exclusive > startDay) end = exclusive;
      }
      draft = { title: ev.title, all_day: true, start: startDay, end, notes: ev.notes ?? "", color: ev.color };
    } else {
      draft = {
        title: ev.title,
        all_day: false,
        start,
        end: ev.end_at ? parseDateTime(ev.end_at) : new Date(start.getTime() + 3600000),
        notes: ev.notes ?? "",
        color: ev.color,
      };
    }
    setEditor({ event: ev, draft });
  };

  // 新建 POST 全量;编辑只发改动字段(比较用时间戳,end/notes/color 空值发 null 清空)
  const saveEvent = (draft: EventDraft) =>
    void run(async () => {
      const editing = editor?.event;
      if (!editing) {
        replaceEvent(await createEvent(workspaceId, draft));
      } else {
        const changed: Partial<EventDraft> = {};
        if (draft.title !== editing.title) changed.title = draft.title;
        if (draft.all_day !== editing.all_day) changed.all_day = draft.all_day;
        if (draft.start.getTime() !== parseDateTime(editing.start_at).getTime()) changed.start = draft.start;
        const endTime = draft.end?.getTime() ?? null;
        if (endTime !== (editing.end_at ? parseDateTime(editing.end_at).getTime() : null)) changed.end = draft.end;
        if ((draft.notes || null) !== editing.notes) changed.notes = draft.notes || null;
        if (draft.color !== editing.color) changed.color = draft.color;
        if (Object.keys(changed).length > 0) replaceEvent(await updateEvent(workspaceId, editing.id, changed));
      }
      setEditor(null);
    });

  const destroyEvent = () =>
    void run(async () => {
      const editing = editor?.event;
      if (!editing) return;
      await deleteEvent(workspaceId, editing.id);
      setEvents((prev) => (prev ?? []).filter((ev) => ev.id !== editing.id));
      setEditor(null);
    });

  const move = (delta: number) =>
    setCursor((value) => new Date(value.getFullYear(), value.getMonth() + delta, 1));
  const backToToday = () => setCursor(new Date(today.getFullYear(), today.getMonth(), 1));

  const monthLabel = cursor.toLocaleDateString(undefined, { year: "numeric", month: "long" });
  const weekdayLabel = (date: Date) => date.toLocaleDateString(undefined, { weekday: "narrow" });
  const isSameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const fmtTime = (iso: string) =>
    parseDateTime(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });

  // 日程视图:当月有事件的日期,按日分组
  const monthGroups = useMemo(() => {
    const out: { key: string; day: Date; items: CalendarEventInfo[] }[] = [];
    const days = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
    for (let d = 1; d <= days; d += 1) {
      const day = new Date(cursor.getFullYear(), cursor.getMonth(), d);
      const items = byDay.get(dayKey(day));
      if (items?.length) out.push({ key: dayKey(day), day, items });
    }
    return out;
  }, [byDay, cursor]);

  const timeLabel = (ev: CalendarEventInfo) => {
    if (!ev.all_day) {
      const start = parseDateTime(ev.start_at);
      const end = ev.end_at ? parseDateTime(ev.end_at) : null;
      const from = fmtTime(ev.start_at);
      return ev.end_at && end && dayKey(end) === dayKey(start) ? `${from} – ${fmtTime(ev.end_at)}` : from;
    }
    if (!ev.end_at) return t("calendar.all_day");
    const start = startOfDay(parseDateTime(ev.start_at));
    const last = startOfDay(parseDateTime(ev.end_at));
    last.setDate(last.getDate() - 1);
    if (dayKey(last) === dayKey(start)) return t("calendar.all_day");
    const fmt = (d: Date) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    return `${t("calendar.all_day")} · ${fmt(start)} – ${fmt(last)}`;
  };

  const loaded = events !== null;

  return (
    <FeaturePage>
      <PageHeader
        icon={CalendarDays}
        title={t("calendar.title")}
        description={t("calendar.description")}
        meta={<span>{monthLabel}</span>}
        action={
          <div className="flex items-center gap-1">
            <div role="group" className="flex items-center rounded-lg bg-muted/55 p-0.5">
              {(["month", "agenda"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={view === mode}
                  onClick={() => setView(mode)}
                  className={
                    "rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors " +
                    (view === mode
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground")
                  }
                >
                  {t(mode === "month" ? "calendar.view_month" : "calendar.view_agenda")}
                </button>
              ))}
              {/* 周/日 time-grid 本轮不做,占位 tab 隐藏,后续接续 */}
              {(["week", "day"] as const).map((mode) => (
                <button key={mode} type="button" disabled hidden>
                  {t(mode === "week" ? "calendar.view_week" : "calendar.view_day")}
                </button>
              ))}
            </div>
            <button
              type="button"
              className={pageActionClass("secondary") + " px-2.5"}
              onClick={() => move(-1)}
              aria-label={t("calendar.prev")}
            >
              <ChevronLeft size={15} />
            </button>
            <button
              type="button"
              className={pageActionClass("secondary") + " text-xs"}
              onClick={backToToday}
            >
              {t("calendar.today")}
            </button>
            <button
              type="button"
              className={pageActionClass("secondary") + " px-2.5"}
              onClick={() => move(1)}
              aria-label={t("calendar.next")}
            >
              <ChevronRight size={15} />
            </button>
          </div>
        }
      />

      {error && (
        <p role="alert" className="mb-5 rounded-xl bg-secondary p-3 text-sm text-destructive">
          {error}
          <button
            type="button"
            className="ml-3 underline"
            onClick={() => setReload((n) => n + 1)}
          >
            {t("calendar.retry")}
          </button>
        </p>
      )}

      {!loaded && !error ? (
        <div aria-busy="true" className="rounded-2xl border p-4">
          <div className="h-[560px] animate-pulse rounded-xl bg-muted/40" />
        </div>
      ) : view === "month" ? (
        <div className="rounded-2xl border p-4">
          <div className="grid grid-cols-7 gap-1 text-center text-[10px] uppercase tracking-wider text-muted-foreground">
            {weeks[0].map((cell) => (
              <div key={cell.toISOString()}>{weekdayLabel(cell)}</div>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {weeks.flat().map((cell) => {
              const inMonth = cell.getMonth() === cursor.getMonth();
              const isToday = isSameDay(cell, today);
              const key = dayKey(cell);
              const dayEvents = byDay.get(key) ?? [];
              const overflow = dayEvents.length - MAX_CHIPS;
              return (
                <div
                  key={key}
                  role="button"
                  tabIndex={0}
                  aria-label={t("calendar.new_event")}
                  onClick={() => openCreate(cell)}
                  onKeyDown={(e) => {
                    // 只响应落在格子自身的 Enter/Space,子元素(chip)的按键事件不抢
                    if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                      e.preventDefault();
                      openCreate(cell);
                    }
                  }}
                  className={
                    "flex h-20 cursor-pointer flex-col gap-0.5 rounded-lg border px-1 py-1 text-[11px] transition-colors hover:border-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 " +
                    (inMonth ? "" : "opacity-40 ") +
                    (isToday ? "border-primary/50 bg-primary/5 font-semibold" : "")
                  }
                >
                  <span className={"px-0.5 text-right " + (isToday ? "text-primary" : "")}>
                    {cell.getDate()}
                  </span>
                  {dayEvents.slice(0, MAX_CHIPS).map((ev) => {
                    const color = ev.color ?? DEFAULT_COLOR;
                    return ev.all_day ? (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEdit(ev);
                        }}
                        className="w-full truncate rounded-[4px] px-1 py-px text-left text-[10px] font-medium"
                        style={{ backgroundColor: `${color}26`, color }}
                      >
                        {ev.title}
                      </button>
                    ) : (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEdit(ev);
                        }}
                        className="flex w-full items-center gap-1 rounded-[4px] px-0.5 py-px text-left text-[10px]"
                      >
                        <span
                          aria-hidden
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: color }}
                        />
                        <span className="shrink-0 tabular-nums text-muted-foreground">
                          {fmtTime(ev.start_at)}
                        </span>
                        <span className="truncate text-foreground/85">{ev.title}</span>
                      </button>
                    );
                  })}
                  {overflow > 0 && (
                    <button
                      type="button"
                      aria-label={t("calendar.more_events", { count: overflow })}
                      onClick={(e) => {
                        e.stopPropagation();
                        setView("agenda");
                      }}
                      className="px-1 text-left text-[10px] text-muted-foreground hover:text-foreground"
                    >
                      +{overflow}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : monthGroups.length === 0 ? (
        <div className="flex min-h-64 flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-border/65 px-4 py-10 text-center">
          <CalendarDays aria-hidden size={20} strokeWidth={1.3} className="text-muted-foreground/40" />
          <p className="text-[11px] text-muted-foreground">{t("calendar.empty_month")}</p>
        </div>
      ) : (
        <div className="space-y-5">
          {monthGroups.map((group) => {
            const isToday = isSameDay(group.day, today);
            return (
              <section key={group.key}>
                <header className="flex items-baseline gap-2 border-b border-border/60 pb-1.5">
                  <span
                    className={
                      "text-lg font-semibold tabular-nums " + (isToday ? "text-primary" : "")
                    }
                  >
                    {group.day.getDate()}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {group.day.toLocaleDateString(undefined, { month: "short", weekday: "long" })}
                  </span>
                </header>
                <ul className="mt-2 space-y-1">
                  {group.items.map((ev) => {
                    const color = ev.color ?? DEFAULT_COLOR;
                    return (
                      <li key={ev.id}>
                        <button
                          type="button"
                          onClick={() => openEdit(ev)}
                          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-muted/60"
                        >
                          <span className="w-28 shrink-0 truncate text-xs tabular-nums text-muted-foreground">
                            {timeLabel(ev)}
                          </span>
                          <span
                            aria-hidden
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: color }}
                          />
                          <span className="min-w-0 flex-1 truncate">{ev.title}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      <p className="mt-4 px-1 text-[11px] leading-5 text-muted-foreground">{t("calendar.hint")}</p>

      {editor && (
        <EventEditor
          event={editor.event}
          initial={editor.draft}
          busy={busy}
          error={editorError}
          onSave={saveEvent}
          onDelete={destroyEvent}
          onOpenChange={(open) => {
            if (!open) {
              setEditor(null);
              setEditorError("");
            }
          }}
        />
      )}
    </FeaturePage>
  );
}

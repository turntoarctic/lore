/** 周/日视图时间网格(参照 DeepTutor TimeGrid 结构,Lore 命名):小时线
 *  网格 + 定时事件绝对定位块(同行重叠分 lane)+ all-day/任务通栏行 +
 *  当前时刻红线 + 点空白建事件 + 事件块拖拽改期(保留时长)。 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Circle } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { CalendarEventInfo, TaskInfo } from "../../contracts";
import { dayKey, parseDateTime, startOfDay } from "./api";

const HOUR_HEIGHT = 48; // 每小时 48px
const DAY_START = 0;
const DAY_END = 24;
const DEFAULT_COLOR = "#3d8fb8";
const SNAP_MIN = 30; // 空白点击/拖拽落点半小时粒度

interface Placed {
  ev: CalendarEventInfo;
  startMin: number;
  endMin: number;
  lane: number;
  lanes: number;
}

/** 同列并行事件贪心分 lane(按开始时间排序,首个空闲 lane 占用) */
function layoutDay(dayEvents: CalendarEventInfo[]): Placed[] {
  const timed = dayEvents
    .filter((ev) => !ev.all_day)
    .map((ev) => {
      const start = parseDateTime(ev.start_at);
      const end = ev.end_at ? parseDateTime(ev.end_at) : new Date(start.getTime() + 3600000);
      const startMin = start.getHours() * 60 + start.getMinutes();
      const endMin = Math.max(
        startMin + 20,
        end.getHours() * 60 + end.getMinutes(),
      );
      return { ev, startMin, endMin: Math.min(endMin, DAY_END * 60) };
    })
    .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
  const lanesEnd: number[] = [];
  const placed: Placed[] = [];
  for (const item of timed) {
    let lane = lanesEnd.findIndex((end) => end <= item.startMin);
    if (lane === -1) {
      lane = lanesEnd.length;
      lanesEnd.push(item.endMin);
    } else {
      lanesEnd[lane] = item.endMin;
    }
    placed.push({ ...item, lane, lanes: 1 });
  }
  // 并行组内 lanes = 同期重叠的最大 lane 数(粗粒度:整列统一取 lanes 总数)
  const total = Math.max(1, lanesEnd.length);
  return placed.map((p) => ({ ...p, lanes: total }));
}

/** 任务块:点击弹菜单(标记完成/清除到期/打开看板交给父层跳转) */
export function TaskChip({
  task,
  onAction,
}: {
  task: TaskInfo;
  onAction: (task: TaskInfo, action: "done" | "clear" | "open") => void;
}) {
  const { t } = useTranslation();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex w-full items-center gap-1 truncate rounded-[4px] px-1 py-px text-left text-[10px] font-medium"
          style={{
            backgroundColor: `${task.color ?? DEFAULT_COLOR}1f`,
            color: task.color ?? DEFAULT_COLOR,
          }}
        >
          <Circle size={8} className="shrink-0" strokeWidth={2.2} />
          <span className="truncate">{task.title}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-44 p-1">
        <button
          type="button"
          onClick={() => onAction(task, "done")}
          className="flex w-full items-center rounded-md px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-muted/55"
        >
          {t("calendar.task_done")}
        </button>
        <button
          type="button"
          onClick={() => onAction(task, "clear")}
          className="flex w-full items-center rounded-md px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-muted/55"
        >
          {t("calendar.task_clear_due")}
        </button>
        <button
          type="button"
          onClick={() => onAction(task, "open")}
          className="flex w-full items-center rounded-md px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-muted/55"
        >
          {t("calendar.task_open_board")}
        </button>
      </PopoverContent>
    </Popover>
  );
}

export default function TimeGrid({
  days,
  events,
  tasksByDay,
  onOpenEvent,
  onCreate,
  onMoveEvent,
  onTaskAction,
}: {
  days: Date[];
  events: CalendarEventInfo[];
  tasksByDay: Map<string, TaskInfo[]>;
  onOpenEvent: (ev: CalendarEventInfo) => void;
  /** 点空白建事件:参数为落点半小时对齐的开始时刻 */
  onCreate: (start: Date) => void;
  onMoveEvent: (ev: CalendarEventInfo, newStart: Date) => void;
  onTaskAction: (task: TaskInfo, action: "done" | "clear" | "open") => void;
}) {
  const { t } = useTranslation();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => new Date());
  const dragEvRef = useRef<CalendarEventInfo | null>(null);
  const todayKey = dayKey(now);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  // 挂载滚动到 7 点前一点(早晨视图);深夜间自动滚到当前时刻
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const target = now.getHours() < 8 ? 7 : now.getHours() - 1;
    el.scrollTop = Math.max(0, target * HOUR_HEIGHT - 24);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hours = useMemo(
    () => Array.from({ length: DAY_END - DAY_START }, (_, i) => DAY_START + i),
    [],
  );
  const gridHeight = (DAY_END - DAY_START) * HOUR_HEIGHT;

  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const snapToSlot = (day: Date, offsetY: number) => {
    const minutes = Math.max(
      0,
      Math.min(DAY_END * 60 - SNAP_MIN, Math.floor(offsetY / HOUR_HEIGHT * 60 / SNAP_MIN) * SNAP_MIN),
    );
    return new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(minutes / 60), minutes % 60);
  };

  return (
    <div className="overflow-hidden rounded-2xl border">
      {/* 星期表头 + all-day 通栏 */}
      <div
        className="grid border-b bg-muted/30"
        style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0, 1fr))` }}
      >
        <div className="px-1 py-1.5 text-right text-[10px] uppercase text-muted-foreground">
          {t("calendar.all_day")}
        </div>
        {days.map((day) => {
          const isToday = dayKey(day) === todayKey;
          return (
            <div
              key={day.toISOString()}
              className={
                "border-l px-1.5 py-1.5 text-center text-xs " +
                (isToday ? "bg-primary/5 font-semibold text-primary" : "")
              }
            >
              <span className="text-[10px] uppercase text-muted-foreground">
                {day.toLocaleDateString(undefined, { weekday: "short" })}
              </span>
              <span className="ml-1.5 tabular-nums">{day.getDate()}</span>
            </div>
          );
        })}
      </div>
      <div
        className="grid border-b"
        style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0, 1fr))` }}
      >
        <div />
        {days.map((day) => {
          const key = dayKey(day);
          const allDay = (events ?? []).filter(
            (ev) => ev.all_day && coversDay(ev, day),
          );
          const tasks = tasksByDay.get(key) ?? [];
          return (
            <div key={key} className="min-h-[26px] space-y-0.5 border-l p-1">
              {allDay.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => onOpenEvent(ev)}
                  className="block w-full truncate rounded-[4px] px-1 py-px text-left text-[10px] font-medium"
                  style={{
                    backgroundColor: `${ev.color ?? DEFAULT_COLOR}26`,
                    color: ev.color ?? DEFAULT_COLOR,
                  }}
                >
                  {ev.title}
                </button>
              ))}
              {tasks.map((task) => (
                <TaskChip key={task.id} task={task} onAction={onTaskAction} />
              ))}
            </div>
          );
        })}
      </div>

      {/* 时间网格 */}
      <div ref={scrollRef} className="max-h-[560px] overflow-y-auto">
        <div className="relative" style={{ height: gridHeight }}>
          {hours.map((hour) => (
            <div
              key={hour}
              className="relative border-t border-border/50"
              style={{ height: HOUR_HEIGHT }}
            >
              <span className="absolute -top-1.5 left-0 w-14 pr-2 text-right text-[10px] tabular-nums text-muted-foreground">
                {String(hour).padStart(2, "0")}:00
              </span>
            </div>
          ))}
          {/* 当前时刻红线 */}
          {nowMinutes < DAY_END * 60 && (
            <div
              className="pointer-events-none absolute z-20 flex w-full items-center"
              style={{ top: nowMinutes / 60 * HOUR_HEIGHT }}
            >
              <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-destructive" />
              <span aria-hidden className="h-px flex-1 bg-destructive/70" />
            </div>
          )}
          {/* 各日列:空白点击建事件 + drop 落点 */}
          <div
            className="absolute inset-0 grid"
            style={{
              gridTemplateColumns: `56px repeat(${days.length}, minmax(0, 1fr))`,
            }}
          >
            <div />
            {days.map((day) => {
              const key = dayKey(day);
              const placed = layoutDay(
                (events ?? []).filter(
                  (ev) => !ev.all_day && dayKey(parseDateTime(ev.start_at)) === key,
                ),
              );
              return (
                <div
                  key={key}
                  className="relative border-l"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    onCreate(snapToSlot(day, e.clientY - rect.top));
                  }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const ev = dragEvRef.current;
                    if (!ev || ev.all_day) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    onMoveEvent(ev, snapToSlot(day, e.clientY - rect.top));
                    dragEvRef.current = null;
                  }}
                >
                  {placed.map(({ ev, startMin, endMin, lane, lanes }) => {
                    const top = startMin / 60 * HOUR_HEIGHT;
                    const height = Math.max(20, (endMin - startMin) / 60 * HOUR_HEIGHT);
                    const width = `calc(${100 / lanes}% - 4px)`;
                    const color = ev.color ?? DEFAULT_COLOR;
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        draggable
                        onDragStart={() => {
                          dragEvRef.current = ev;
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenEvent(ev);
                        }}
                        className="absolute z-10 overflow-hidden rounded-md border-l-2 px-1.5 py-0.5 text-left text-[10px] leading-tight shadow-sm"
                        style={{
                          top,
                          height,
                          left: `calc(${lane * (100 / lanes)}% + 2px)`,
                          width,
                          backgroundColor: `${color}1f`,
                          borderLeftColor: color,
                          color,
                        }}
                        title={`${ev.title} · ${t("calendar.drag_to_move")}`}
                      >
                        <span className="block truncate font-medium">{ev.title}</span>
                        {height > 34 && (
                          <span className="block truncate tabular-nums opacity-70">
                            {parseDateTime(ev.start_at).toLocaleTimeString(undefined, {
                              hour: "2-digit",
                              minute: "2-digit",
                              hour12: false,
                            })}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

/** all-day 事件是否覆盖某天(end_at 是排他边界) */
function coversDay(ev: CalendarEventInfo, day: Date): boolean {
  const start = startOfDay(parseDateTime(ev.start_at));
  const target = startOfDay(day);
  if (target < start) return false;
  if (!ev.end_at) return dayKey(start) === dayKey(target);
  const last = startOfDay(parseDateTime(ev.end_at));
  last.setDate(last.getDate() - 1);
  return target <= last;
}

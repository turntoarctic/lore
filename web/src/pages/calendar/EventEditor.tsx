/** 日程编辑弹窗(新建/编辑共用):标题/全天/起止/备注/颜色。
 *  all-day 的 end 是排他边界(末日 +1 的 00:00),单天不带 end;定时事件
 *  结束需晚于开始。删除走行内确认(KnowledgePage 原位确认组模式)。 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Trash2, X } from "lucide-react";
import type { CalendarEventInfo } from "../../contracts";
import { dayKey, startOfDay, type EventDraft } from "./api";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

// 色板与任务看板一致(取自参考 TaskColorPicker)
const SWATCHES = [
  "#2563eb",
  "#4f46e5",
  "#8b5cf6",
  "#db2777",
  "#e11d48",
  "#ea580c",
  "#0284c7",
  "#0d9488",
  "#15803d",
  "#65a30d",
  "#a16207",
  "#64748b",
];

// "YYYY-MM-DD" 按本地当天解析(new Date 只解析日期串会落到 UTC 0 点)
const parseDay = (value: string) => {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, m - 1, d);
};

const dateTimeValue = (d: Date) =>
  `${dayKey(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

export default function EventEditor({
  event,
  initial,
  busy,
  error,
  onSave,
  onDelete,
  onOpenChange,
}: {
  event: CalendarEventInfo | null;
  initial: EventDraft;
  busy: boolean;
  error: string;
  onSave: (draft: EventDraft) => void;
  onDelete: () => void;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(initial);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // 每次打开换 initial(新对象)即重置草稿
  useEffect(() => {
    setDraft(initial);
    setConfirmingDelete(false);
  }, [initial]);

  const change = (patch: Partial<EventDraft>) => setDraft((d) => ({ ...d, ...patch }));

  // 起止输入(all_day=date 其余 datetime-local):本地串解析,改开始时把
  // 落后的结束顺延 1 小时;all-day 单天不挂 end
  const setValue = (value: string, isEnd: boolean) => {
    if (isEnd && !value) {
      change({ end: null });
      return;
    }
    const picked = draft.all_day ? parseDay(value) : new Date(value);
    if (draft.all_day) {
      if (isEnd) {
        const exclusive = startOfDay(picked);
        exclusive.setDate(exclusive.getDate() + 1);
        change({ end: picked > startOfDay(draft.start) ? exclusive : null });
      } else {
        const start = startOfDay(picked);
        change({ start, end: draft.end && draft.end > start ? draft.end : null });
      }
    } else if (isEnd) {
      change({ end: picked });
    } else {
      change({
        start: picked,
        end: draft.end && draft.end > picked ? draft.end : new Date(picked.getTime() + 3600000),
      });
    }
  };

  const toggleAllDay = (allDay: boolean) => {
    if (allDay === draft.all_day) return;
    if (allDay) {
      const end = draft.end && dayKey(draft.end) > dayKey(draft.start) ? startOfDay(draft.end) : null;
      if (end) end.setDate(end.getDate() + 1); // 排他边界 = 末日 +1
      change({ all_day: true, start: startOfDay(draft.start), end });
    } else {
      const start = new Date(draft.start.getFullYear(), draft.start.getMonth(), draft.start.getDate(), 9, 0);
      change({ all_day: false, start, end: new Date(start.getTime() + 3600000) });
    }
  };

  // all-day 的 end 输入显示排他边界的前一天(末尾日)
  const allDayEndValue = () => {
    if (!draft.end) return "";
    const d = new Date(draft.end);
    d.setDate(d.getDate() - 1);
    return dayKey(d);
  };

  const valid = draft.all_day || (draft.end !== null && draft.end > draft.start);

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (valid && draft.title.trim() && !busy) onSave(draft);
          }}
        >
          <DialogTitle>{event ? t("calendar.edit_event") : t("calendar.new_event")}</DialogTitle>
          <input
            autoFocus
            aria-label={t("calendar.event_title")}
            maxLength={200}
            value={draft.title}
            onChange={(e) => change({ title: e.target.value })}
            placeholder={t("calendar.title_placeholder")}
            className="mt-3 w-full rounded-lg border border-border bg-background px-2.5 py-2 text-[13px] font-medium focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/10"
          />
          <label className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={draft.all_day}
              onChange={(e) => toggleAllDay(e.target.checked)}
            />
            {t("calendar.all_day")}
          </label>
          <div className="mt-2 flex items-center gap-2">
            <input
              required
              aria-label={t("calendar.starts")}
              type={draft.all_day ? "date" : "datetime-local"}
              value={draft.all_day ? dayKey(draft.start) : dateTimeValue(draft.start)}
              onChange={(e) => setValue(e.target.value, false)}
              className="min-w-0 flex-1 rounded-lg border border-border bg-background px-2 py-1.5 text-xs focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/10"
            />
            <span aria-hidden className="shrink-0 text-muted-foreground">
              →
            </span>
            <input
              aria-label={t("calendar.ends")}
              type={draft.all_day ? "date" : "datetime-local"}
              value={draft.all_day ? allDayEndValue() : draft.end ? dateTimeValue(draft.end) : ""}
              onChange={(e) => setValue(e.target.value, true)}
              className="min-w-0 flex-1 rounded-lg border border-border bg-background px-2 py-1.5 text-xs focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/10"
            />
          </div>
          <textarea
            aria-label={t("calendar.notes")}
            placeholder={t("calendar.notes_placeholder")}
            rows={2}
            maxLength={2000}
            value={draft.notes ?? ""}
            onChange={(e) => change({ notes: e.target.value })}
            className="mt-3 w-full resize-y rounded-lg border border-border bg-background px-2.5 py-2 text-xs leading-5 focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/10"
          />
          <div role="group" aria-label={t("calendar.color")} className="mt-3 grid grid-cols-7 gap-1.5">
            <button
              type="button"
              aria-label={t("calendar.color_none")}
              aria-pressed={draft.color === null}
              disabled={busy}
              onClick={() => change({ color: null })}
              className={
                "flex h-7 w-7 items-center justify-center rounded-full border border-dashed text-muted-foreground transition-transform hover:scale-110 " +
                (draft.color === null ? "border-foreground/70 bg-muted" : "border-border")
              }
            >
              <X size={12} />
            </button>
            {SWATCHES.map((color) => (
              <button
                key={color}
                type="button"
                aria-label={`${t("calendar.color")}: ${color}`}
                aria-pressed={draft.color === color}
                disabled={busy}
                onClick={() => change({ color })}
                className="flex h-7 w-7 items-center justify-center rounded-full text-white transition-transform hover:scale-110"
                style={{ backgroundColor: color }}
              >
                {draft.color === color && <Check size={13} strokeWidth={2.3} />}
              </button>
            ))}
          </div>
          {!valid && (
            <p role="alert" className="mt-3 text-xs text-destructive">
              {t("calendar.end_invalid")}
            </p>
          )}
          {error && (
            <p role="alert" className="mt-3 text-xs text-destructive">
              {error}
            </p>
          )}
          <div className="mt-4 flex items-center gap-2">
            <button
              type="submit"
              disabled={busy || !valid || !draft.title.trim()}
              className="rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition-colors hover:opacity-90 disabled:opacity-40"
            >
              {t("calendar.save")}
            </button>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="rounded-lg px-2 py-2 text-xs text-muted-foreground"
            >
              {t("calendar.cancel")}
            </button>
            {/* 行内删除确认(仅编辑态) */}
            {event &&
              (confirmingDelete ? (
                <span className="ml-auto flex items-center gap-1 text-xs text-muted-foreground">
                  {t("calendar.delete_confirm")}
                  <button
                    type="button"
                    aria-label={t("calendar.delete")}
                    disabled={busy}
                    onClick={onDelete}
                    className="rounded-md p-1.5 text-destructive transition-colors hover:bg-destructive/10"
                  >
                    <Check size={14} />
                  </button>
                  <button
                    type="button"
                    aria-label={t("calendar.cancel")}
                    onClick={() => setConfirmingDelete(false)}
                    className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted/55"
                  >
                    <X size={14} />
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  aria-label={t("calendar.delete")}
                  onClick={() => setConfirmingDelete(true)}
                  className="ml-auto rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 size={14} />
                </button>
              ))}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

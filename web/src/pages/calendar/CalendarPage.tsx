/** Study calendar: a real client-side month grid (Monday first, today
 *  highlighted, prev/next/today controls). Events are not wired yet -
 *  the grid is honest about that - but layout and navigation are real. */
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { FeaturePage, PageHeader, pageActionClass } from "@/components/layout/feature-page";

export default function CalendarPage() {
  const { t } = useTranslation();
  const today = new Date();
  const [cursor, setCursor] = useState(
    () => new Date(today.getFullYear(), today.getMonth(), 1),
  );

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

  const move = (delta: number) =>
    setCursor((value) => new Date(value.getFullYear(), value.getMonth() + delta, 1));
  const backToToday = () =>
    setCursor(new Date(today.getFullYear(), today.getMonth(), 1));

  const monthLabel = cursor.toLocaleDateString(undefined, { year: "numeric", month: "long" });
  const weekdayLabel = (date: Date) => date.toLocaleDateString(undefined, { weekday: "narrow" });
  const isSameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

  return (
    <FeaturePage>
      <PageHeader
        icon={CalendarDays}
        title={t("calendar.title")}
        description={t("calendar.description")}
        meta={<span>{monthLabel}</span>}
        action={
          <div className="flex items-center gap-1">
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

      <div className="rounded-2xl border p-4">
          <div className="text-sm font-medium">{monthLabel}</div>
          <div className="mt-3 grid grid-cols-7 gap-1 text-center text-[10px] uppercase tracking-wider text-muted-foreground">
            {weeks[0].map((cell) => (
              <div key={cell.toISOString()}>{weekdayLabel(cell)}</div>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {weeks.flat().map((cell) => {
              const inMonth = cell.getMonth() === cursor.getMonth();
              const isToday = isSameDay(cell, today);
              return (
                <div
                  key={cell.toISOString() + "-c"}
                  className={
                    "flex h-14 flex-col items-end rounded-lg border px-1.5 py-1 text-[11px] " +
                    (inMonth ? "" : "opacity-40 ") +
                    (isToday ? "border-primary/50 bg-primary/5 font-semibold" : "")
                  }
                >
                  <span className={isToday ? "text-primary" : ""}>{cell.getDate()}</span>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-[11px] text-muted-foreground">{t("calendar.hint")}</p>
      </div>
    </FeaturePage>
  );
}
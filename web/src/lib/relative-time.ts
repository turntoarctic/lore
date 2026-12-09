/** DeepTutor's RecordTime: relative time with automatic granularity,
 *  exact local time available via the row's title attribute. */
export function relativeTime(iso: string): string {
  const date = new Date(iso);
  const diff = date.getTime() - Date.now();
  const abs = Math.abs(diff);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  const formatter = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  if (abs < hour) return formatter.format(Math.round(diff / minute), "minute");
  if (abs < day) return formatter.format(Math.round(diff / hour), "hour");
  if (abs < 30 * day) return formatter.format(Math.round(diff / day), "day");
  return date.toLocaleDateString();
}

export function exactTime(iso: string): string {
  return new Date(iso).toLocaleString();
}
import { toDay, type Day } from "@/lib/money/eligibility";

export { toDay };
export type { Day };

/**
 * Timestamp to store for "this person joined/left on <day>".
 *
 * The late-joiner rule only compares calendar days, so the time of day doesn't matter.
 * 12:00 UTC falls on the same calendar day in every time zone from UTC−11 to UTC+11,
 * so this is safe whatever time zone the trip uses.
 */
export function dayToTimestamp(day: Day): string {
  return `${day}T12:00:00.000Z`;
}

/** Today's date in a time zone, as "YYYY-MM-DD". */
export function todayIn(timeZone: string): Day {
  return toDay(new Date(), timeZone);
}

/** The browser's time zone (used as the trip's time zone when creating it). */
export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
  } catch {
    return "Asia/Kolkata";
  }
}

/** Add days to a "YYYY-MM-DD" date. */
export function addDays(day: Day, n: number): Day {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Day number within the trip: the start date is Day 1. Can be ≤ 0 (before the trip). */
export function tripDayNumber(day: Day, startDate: Day): number {
  return Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000) + 1;
}

const shortFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const longFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** "4 Dec" */
export function formatDay(day: Day): string {
  return shortFmt.format(new Date(`${day}T00:00:00Z`));
}

/** "1 – 6 Dec 2026", "28 Dec 2026 – 2 Jan 2027" */
export function formatDateRange(start: Day, end: Day): string {
  if (start === end) return longFmt.format(new Date(`${start}T00:00:00Z`));
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  const sameMonth = sameYear && start.slice(5, 7) === end.slice(5, 7);
  const endStr = longFmt.format(new Date(`${end}T00:00:00Z`));
  if (sameMonth) return `${Number(start.slice(8))} – ${endStr}`;
  if (sameYear) return `${formatDay(start)} – ${endStr}`;
  return `${longFmt.format(new Date(`${start}T00:00:00Z`))} – ${endStr}`;
}

// ---------------------------------------------------------------------------
// Wall-clock times in the trip's time zone (for <input type="datetime-local">)
// ---------------------------------------------------------------------------

/** Offset of `timeZone` from UTC at instant `ms`, in milliseconds (e.g. +5:30 → 19800000). */
function zoneOffsetMs(ms: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(ms));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** "2026-12-04T09:30" as wall time in `timeZone` → ISO timestamp. */
export function wallTimeToIso(local: string, timeZone: string): string {
  const [date, time = "00:00"] = local.split("T");
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  // Two passes handle DST transitions.
  let ms = guess - zoneOffsetMs(guess, timeZone);
  ms = guess - zoneOffsetMs(ms, timeZone);
  return new Date(ms).toISOString();
}

/** ISO timestamp → "2026-12-04T09:30" wall time in `timeZone` (for datetime-local inputs). */
export function isoToWallTime(iso: string, timeZone: string): string {
  const ms = Date.parse(iso);
  return new Date(ms + zoneOffsetMs(ms, timeZone)).toISOString().slice(0, 16);
}

/** "Fri 4 Dec, 9:30 am" in the trip's time zone. */
export function formatDateTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

/** 90 → "1 h 30 m", 1440 → "1 day", 3000 → "2 days 2 h". */
export function formatDuration(minutes: number): string {
  if (minutes <= 0) return "0 m";
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  const out: string[] = [];
  if (days) out.push(`${days} ${days === 1 ? "day" : "days"}`);
  if (hours) out.push(`${hours} h`);
  if (mins && !days) out.push(`${mins} m`);
  return out.join(" ") || "0 m";
}

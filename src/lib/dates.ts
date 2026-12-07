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

import { computeBalances, type Balance, type Transfer } from "./balances";
import type { Day } from "./eligibility";
import type { Minor } from "./format";
import { settle } from "./settle";
import type { MemberId, Share } from "./split";

export const CATEGORIES = ["stay", "food", "transport", "activities", "shopping", "other"] as const;
export type Category = (typeof CATEGORIES)[number];

export interface ExpenseForSummary {
  id?: string;
  paidBy: MemberId;
  amount: Minor;
  category: Category;
  day: Day;
  shares: Share[];
}

export interface TripSummary {
  total: Minor;
  /** Per member: paid vs. consumed and net, in the order of `memberIds`. */
  perPerson: Balance[];
  /** Every category, including zeros, in CATEGORIES order (stable for charts). */
  byCategory: { category: Category; amount: Minor }[];
  /** One row per day from the first to the last day, with 0 for days without spending. */
  byDay: { day: Day; amount: Minor }[];
  /** Minimised list of payments that settles everyone, after payments already made. */
  settlement: Transfer[];
}

/** Every calendar day from `start` to `end` inclusive ("YYYY-MM-DD"). */
export function daysBetween(start: Day, end: Day): Day[] {
  const days: Day[] = [];
  const d = new Date(`${start}T00:00:00Z`);
  const last = new Date(`${end}T00:00:00Z`);
  while (d <= last) {
    days.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return days;
}

/**
 * End-of-trip analysis (SPEC §4.5). Pure and deterministic.
 * Pass `range` (trip start/end) so the day-wise chart covers the whole trip.
 */
export function summarizeTrip(
  memberIds: MemberId[],
  expenses: ExpenseForSummary[],
  transfers: Transfer[] = [],
  range?: { start: Day; end: Day },
): TripSummary {
  const total = expenses.reduce((s, e) => s + e.amount, 0);

  const catTotals = new Map<Category, Minor>(CATEGORIES.map((c) => [c, 0]));
  for (const e of expenses) catTotals.set(e.category, (catTotals.get(e.category) ?? 0) + e.amount);

  const dayTotals = new Map<Day, Minor>();
  for (const e of expenses) dayTotals.set(e.day, (dayTotals.get(e.day) ?? 0) + e.amount);
  const expenseDays = [...dayTotals.keys()].sort();
  const start = [range?.start, expenseDays[0]].filter(Boolean).sort()[0];
  const end = [range?.end, expenseDays.at(-1)].filter(Boolean).sort().at(-1);
  const byDay = start && end ? daysBetween(start, end).map((day) => ({ day, amount: dayTotals.get(day) ?? 0 })) : [];

  const perPerson = computeBalances(memberIds, expenses, transfers);

  return {
    total,
    perPerson,
    byCategory: CATEGORIES.map((category) => ({ category, amount: catTotals.get(category) ?? 0 })),
    byDay,
    settlement: settle(perPerson),
  };
}

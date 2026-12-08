import { describe, expect, it } from "vitest";
import { CATEGORIES, daysBetween, summarizeTrip, type ExpenseForSummary } from "./analytics";
import { eligibleMemberIds, type MemberPresence } from "./eligibility";
import { MoneyError } from "./errors";
import { splitByWeights, splitEqual } from "./split";

describe("summarizeTrip", () => {
  it("handles an empty trip with and without date range", () => {
    const emptyNoRange = summarizeTrip(["aman", "riya"], []);
    expect(emptyNoRange.total).toBe(0);
    expect(emptyNoRange.byDay).toEqual([]);
    expect(emptyNoRange.settlement).toEqual([]);
    expect(emptyNoRange.byCategory).toEqual(CATEGORIES.map((category) => ({ category, amount: 0 })));
    expect(emptyNoRange.perPerson).toEqual([
      { memberId: "aman", paid: 0, consumed: 0, net: 0 },
      { memberId: "riya", paid: 0, consumed: 0, net: 0 },
    ]);

    const emptyWithRange = summarizeTrip(["aman", "riya"], [], [], {
      start: "2026-12-01",
      end: "2026-12-03",
    });
    expect(emptyWithRange.byDay).toEqual([
      { day: "2026-12-01", amount: 0 },
      { day: "2026-12-02", amount: 0 },
      { day: "2026-12-03", amount: 0 },
    ]);
  });

  it("fills zero-spend days and keeps deterministic category order", () => {
    expect(daysBetween("2026-12-03", "2026-12-01")).toEqual([]);
    const summary = summarizeTrip(
      ["a", "b"],
      [
        {
          paidBy: "a",
          amount: 10000,
          category: "food",
          day: "2026-12-02",
          shares: splitEqual(10000, ["a", "b"]),
        },
      ],
      [],
      { start: "2026-12-01", end: "2026-12-04" },
    );

    expect(summary.byDay).toEqual([
      { day: "2026-12-01", amount: 0 },
      { day: "2026-12-02", amount: 10000 },
      { day: "2026-12-03", amount: 0 },
      { day: "2026-12-04", amount: 0 },
    ]);
    expect(summary.byCategory.map((c) => c.category)).toEqual([...CATEGORIES]);
    expect(summary.byCategory.find((c) => c.category === "food")?.amount).toBe(10000);
  });

  it("integrates late joiners, early leavers, weighted rounding, and settlement correctness", () => {
    const presence: MemberPresence[] = [
      { id: "aman", joinedDay: "2026-12-01" },
      { id: "riya", joinedDay: "2026-12-01", leftDay: "2026-12-02" },
      { id: "neha", joinedDay: "2026-12-03" },
    ];
    const memberIds = presence.map((p) => p.id);

    const expenses: ExpenseForSummary[] = [
      {
        paidBy: "aman",
        amount: 10001, // uneven paise with weights
        category: "stay",
        day: "2026-12-01",
        shares: splitByWeights(
          10001,
          eligibleMemberIds(presence, "2026-12-01").map((id) => ({
            memberId: id,
            weight: id === "aman" ? 2 : 1,
          })),
        ),
      },
      {
        paidBy: "neha",
        amount: 6000,
        category: "activities",
        day: "2026-12-03", // riya left on Dec 2 -> excluded
        shares: splitEqual(6000, eligibleMemberIds(presence, "2026-12-03")),
      },
    ];

    const summary = summarizeTrip(memberIds, expenses);
    expect(summary.total).toBe(16001);

    // Balance conservation
    const sumPaid = summary.perPerson.reduce((s, p) => s + p.paid, 0);
    const sumConsumed = summary.perPerson.reduce((s, p) => s + p.consumed, 0);
    expect(sumPaid).toBe(16001);
    expect(sumConsumed).toBe(16001);
    expect(summary.perPerson.reduce((s, p) => s + p.net, 0)).toBe(0);

    // Settlement clears all nets with valid positive transfers
    const nets = new Map(summary.perPerson.map((p) => [p.memberId, p.net]));
    for (const t of summary.settlement) {
      expect(t.amount).toBeGreaterThan(0);
      expect(t.from).not.toBe(t.to);
      expect(memberIds).toContain(t.from);
      expect(memberIds).toContain(t.to);
      nets.set(t.from, (nets.get(t.from) ?? 0) + t.amount);
      nets.set(t.to, (nets.get(t.to) ?? 0) - t.amount);
    }
    for (const v of nets.values()) expect(v).toBe(0);
  });

  it("handles large datasets deterministically and rejects invalid expenses", () => {
    const members = Array.from({ length: 10 }, (_, i) => `m${i}`);
    const expenses: ExpenseForSummary[] = Array.from({ length: 400 }, (_, i) => {
      const amount = 501 + i * 19;
      return {
        id: `e${i}`,
        paidBy: members[i % members.length],
        amount,
        category: CATEGORIES[i % CATEGORIES.length],
        day: `2026-12-${String(1 + (i % 15)).padStart(2, "0")}`,
        shares: splitEqual(amount, members.slice(0, 2 + (i % 8))),
      };
    });

    const a = summarizeTrip(members, expenses, [], { start: "2026-12-01", end: "2026-12-15" });
    const b = summarizeTrip(members, expenses, [], { start: "2026-12-01", end: "2026-12-15" });
    expect(a).toEqual(b);
    expect(a.byDay).toHaveLength(15);

    const catSum = a.byCategory.reduce((s, c) => s + c.amount, 0);
    const daySum = a.byDay.reduce((s, d) => s + d.amount, 0);
    expect(catSum).toBe(a.total);
    expect(daySum).toBe(a.total);

    expect(() =>
      summarizeTrip(["a", "b"], [
        { paidBy: "a", amount: 100, category: "food", day: "2026-12-01", shares: [{ memberId: "a", amount: 90 }] },
      ]),
    ).toThrow(MoneyError);
  });
});

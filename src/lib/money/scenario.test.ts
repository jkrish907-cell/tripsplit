/**
 * SPEC.md §9 sample scenario, end to end through the money layer:
 * Rajasthan Trip, Day 1 = 2026-12-01. Neha joins on Day 4.
 */
import { describe, expect, it } from "vitest";
import { summarizeTrip, type ExpenseForSummary } from "./analytics";
import { eligibleMemberIds, type MemberPresence } from "./eligibility";
import { splitEqual } from "./split";

const members: MemberPresence[] = [
  { id: "aman", joinedDay: "2026-12-01" },
  { id: "riya", joinedDay: "2026-12-01" },
  { id: "karan", joinedDay: "2026-12-01" },
  { id: "neha", joinedDay: "2026-12-04" },
];
const ids = members.map((m) => m.id);

// Fixed cost entered up front with an explicit list of payers.
const hotel: ExpenseForSummary = {
  paidBy: "aman",
  amount: 900000,
  category: "stay",
  day: "2026-12-01",
  shares: splitEqual(900000, ["aman", "riya", "karan"]),
};
// Day 2 dinner: the default split is whoever is present that day.
const dinner: ExpenseForSummary = {
  paidBy: "riya",
  amount: 240000,
  category: "food",
  day: "2026-12-02",
  shares: splitEqual(240000, eligibleMemberIds(members, "2026-12-02")),
};
// Day 4 scooter: Neha has joined, so she's included.
const scooter: ExpenseForSummary = {
  paidBy: "karan",
  amount: 120000,
  category: "transport",
  day: "2026-12-04",
  shares: splitEqual(120000, eligibleMemberIds(members, "2026-12-04")),
};

describe("Rajasthan Trip sample scenario", () => {
  const summary = summarizeTrip(ids, [hotel, dinner, scooter], [], {
    start: "2026-12-01",
    end: "2026-12-06",
  });
  const person = (id: string) => summary.perPerson.find((p) => p.memberId === id)!;

  it("does not charge Neha for the Day 2 dinner or the Jaipur hotel", () => {
    expect(dinner.shares.map((s) => s.memberId)).not.toContain("neha");
    expect(hotel.shares.map((s) => s.memberId)).not.toContain("neha");
    expect(person("neha").consumed).toBe(30000); // only her ₹300 scooter share
  });

  it("computes paid vs consumed for everyone", () => {
    expect(person("aman")).toMatchObject({ paid: 900000, consumed: 410000, net: 490000 });
    expect(person("riya")).toMatchObject({ paid: 240000, consumed: 410000, net: -170000 });
    expect(person("karan")).toMatchObject({ paid: 120000, consumed: 410000, net: -290000 });
    expect(person("neha")).toMatchObject({ paid: 0, consumed: 30000, net: -30000 });
  });

  it("totals the trip, categories and every day", () => {
    expect(summary.total).toBe(1260000);
    expect(summary.byCategory).toEqual([
      { category: "stay", amount: 900000 },
      { category: "food", amount: 240000 },
      { category: "transport", amount: 120000 },
      { category: "activities", amount: 0 },
      { category: "shopping", amount: 0 },
      { category: "other", amount: 0 },
    ]);
    expect(summary.byDay.map((d) => d.day)).toEqual([
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ]);
    expect(summary.byDay.map((d) => d.amount)).toEqual([900000, 240000, 0, 120000, 0, 0]);
  });

  it("settles with the fewest payments, all to Aman", () => {
    expect(summary.settlement).toEqual([
      { from: "karan", to: "aman", amount: 290000 },
      { from: "riya", to: "aman", amount: 170000 },
      { from: "neha", to: "aman", amount: 30000 },
    ]);
  });

  it("admin can explicitly include a late joiner in an earlier expense", () => {
    const dinnerWithNeha = { ...dinner, shares: splitEqual(240000, ids) };
    const s = summarizeTrip(ids, [hotel, dinnerWithNeha, scooter]);
    expect(s.perPerson.find((p) => p.memberId === "neha")!.consumed).toBe(90000);
  });
});

describe("early leaver", () => {
  it("is not charged for expenses after they leave", () => {
    const group: MemberPresence[] = [
      { id: "a", joinedDay: "2026-12-01" },
      { id: "b", joinedDay: "2026-12-01", leftDay: "2026-12-02" },
      { id: "c", joinedDay: "2026-12-01" },
    ];
    const lateLunch: ExpenseForSummary = {
      paidBy: "a",
      amount: 90000,
      category: "food",
      day: "2026-12-03",
      shares: splitEqual(90000, eligibleMemberIds(group, "2026-12-03")),
    };
    const s = summarizeTrip(["a", "b", "c"], [lateLunch]);
    expect(s.perPerson.find((p) => p.memberId === "b")!.consumed).toBe(0);
    expect(s.settlement).toEqual([{ from: "c", to: "a", amount: 45000 }]);
  });
});

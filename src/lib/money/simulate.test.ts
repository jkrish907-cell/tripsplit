import { describe, expect, it } from "vitest";
import { summarizeTrip } from "./analytics";
import { defaultParticipants, simulate, type ActualExpense, type HypoExpense } from "./simulate";
import type { Transfer } from "./balances";
import type { MemberPresence } from "./eligibility";

const members = ["aman", "riya", "karan", "neha"];

const baseActual: ActualExpense[] = [
  {
    id: "e1",
    paidBy: "aman",
    amount: 900000, // ₹9,000
    category: "stay",
    day: "2026-12-01",
    shares: [
      { memberId: "aman", amount: 300000 },
      { memberId: "riya", amount: 300000 },
      { memberId: "karan", amount: 300000 },
    ],
  },
  {
    id: "e2",
    paidBy: "riya",
    amount: 240000, // ₹2,400
    category: "food",
    day: "2026-12-02",
    shares: [
      { memberId: "aman", amount: 80000 },
      { memberId: "riya", amount: 80000 },
      { memberId: "karan", amount: 80000 },
    ],
  },
  {
    id: "e3",
    paidBy: "karan",
    amount: 120000, // ₹1,200 (planned future day)
    category: "transport",
    day: "2026-12-05",
    shares: [
      { memberId: "aman", amount: 30000 },
      { memberId: "riya", amount: 30000 },
      { memberId: "karan", amount: 30000 },
      { memberId: "neha", amount: 30000 },
    ],
  },
];

const range = { start: "2026-12-01", end: "2026-12-06" };

describe("simulate", () => {
  it("replacing an expense removes the original without double counting", () => {
    const replacement: HypoExpense = {
      id: "h1",
      title: "Budget homestay instead of Jaipur hotel",
      category: "stay",
      day: "2026-12-01",
      amountMode: "group",
      amount: 600000, // ₹6,000 replaces ₹9,000
      participants: ["aman", "riya", "karan"],
      splitMode: "equal",
      paidBy: "aman",
      replacesExpenseId: "e1",
    };

    const res = simulate({
      memberIds: members,
      actual: baseActual,
      payments: [],
      items: [replacement],
      settings: {},
      tripBudget: 1500000,
      range,
      today: "2026-12-03",
    });

    expect(res.spent).toBe(1140000); // e1 + e2 (<= Dec 3)
    expect(res.planned).toBe(120000); // e3 (> Dec 3)
    expect(res.currentTotal).toBe(1260000);
    expect(res.removed).toBe(900000);
    expect(res.hypothetical).toBe(600000);
    expect(res.projectedTotal).toBe(960000); // 12,600 - 9,000 + 6,000
    expect(res.delta).toBe(-300000);

    const stayCat = res.byCategory.find((c) => c.category === "stay")!;
    expect(stayCat.current).toBe(900000);
    expect(stayCat.projected).toBe(600000);

    const day1 = res.byDay.find((d) => d.day === "2026-12-01")!;
    expect(day1.actual).toBe(0); // e1 was replaced
    expect(day1.hypothetical).toBe(600000);
    expect(day1.current).toBe(900000);
    expect(day1.projected).toBe(600000);

    // Each of Aman, Riya, Karan saves ₹1,000
    expect(res.perPerson.find((p) => p.memberId === "aman")).toEqual({
      memberId: "aman",
      currentShare: 410000,
      projectedShare: 310000,
      extra: -100000,
    });
  });

  it("also respects removedExpenseIds and doesn't double-subtract if also replaced", () => {
    const res = simulate({
      memberIds: members,
      actual: baseActual,
      payments: [],
      items: [
        {
          id: "h1",
          title: "Cheaper stay",
          category: "stay",
          day: "2026-12-01",
          amountMode: "group",
          amount: 500000,
          participants: ["aman", "riya", "karan"],
          splitMode: "equal",
          replacesExpenseId: "e1",
        },
      ],
      settings: { removedExpenseIds: ["e1", "e2"] },
      tripBudget: null,
      range,
      today: "2026-12-03",
    });

    expect(res.removed).toBe(1140000); // e1 + e2 counted once
    expect(res.projectedTotal).toBe(1260000 - 1140000 + 500000);
  });

  it("computes perPerson amountMode totals and shares accurately", () => {
    const res = simulate({
      memberIds: members,
      actual: [],
      payments: [],
      items: [
        {
          id: "h-pp",
          title: "Paragliding",
          category: "activities",
          day: "2026-12-04",
          amountMode: "perPerson",
          amount: 250000, // ₹2,500 per head
          participants: ["aman", "riya", "neha"],
          splitMode: "equal",
        },
      ],
      settings: {},
      tripBudget: null,
      range,
      today: "2026-12-03",
    });

    expect(res.hypothetical).toBe(750000);
    expect(res.projectedTotal).toBe(750000);
    expect(res.perPerson.find((p) => p.memberId === "aman")?.projectedShare).toBe(250000);
    expect(res.perPerson.find((p) => p.memberId === "riya")?.projectedShare).toBe(250000);
    expect(res.perPerson.find((p) => p.memberId === "neha")?.projectedShare).toBe(250000);
    expect(res.perPerson.find((p) => p.memberId === "karan")?.projectedShare).toBe(0);
  });

  it("rounding in hypothetical group splits sums exactly to item and projected totals", () => {
    const res = simulate({
      memberIds: ["aman", "riya", "karan"],
      actual: [],
      payments: [],
      items: [
        {
          id: "h-odd",
          title: "Chai & snacks",
          category: "food",
          day: "2026-12-02",
          amountMode: "group",
          amount: 10000, // ₹100 ÷ 3 = 3334 + 3333 + 3333
          participants: ["aman", "riya", "karan"],
          splitMode: "equal",
          paidBy: "aman",
        },
      ],
      settings: {},
      tripBudget: null,
      range,
      today: "2026-12-02",
    });

    const sumShares = res.perPerson.reduce((s, p) => s + p.projectedShare, 0);
    expect(sumShares).toBe(10000);
    expect(res.perPerson.map((p) => p.projectedShare)).toEqual([3334, 3333, 3333]);
    expect(res.settlement).toEqual([
      { from: "karan", to: "aman", amount: 3333 },
      { from: "riya", to: "aman", amount: 3333 },
    ]);
  });

  it("computes budget override, remaining, utilization %, and overBudget flag", () => {
    const under = simulate({
      memberIds: members,
      actual: baseActual,
      payments: [],
      items: [],
      settings: { budget: 1500000 },
      tripBudget: 1000000,
      range,
      today: "2026-12-03",
    });
    expect(under.budget).toBe(1500000);
    expect(under.remaining).toBe(240000);
    expect(under.utilization).toBe(84);
    expect(under.overBudget).toBe(false);

    const over = simulate({
      memberIds: members,
      actual: baseActual,
      payments: [],
      items: [
        {
          id: "h-big",
          title: "Desert camp",
          category: "activities",
          day: "2026-12-04",
          amountMode: "group",
          amount: 300000,
          participants: members,
          splitMode: "equal",
        },
      ],
      settings: {},
      tripBudget: 1400000,
      range,
      today: "2026-12-03",
    });
    expect(over.budget).toBe(1400000);
    expect(over.projectedTotal).toBe(1560000);
    expect(over.remaining).toBe(-160000);
    expect(over.utilization).toBe(111);
    expect(over.overBudget).toBe(true);
  });

  it("settlement only includes hypothetical items with a payer and reports unpaid items", () => {
    const payments: Transfer[] = [{ from: "riya", to: "aman", amount: 100000 }];
    const res = simulate({
      memberIds: members,
      actual: baseActual,
      payments,
      items: [
        {
          id: "h-paid",
          title: "Boat ride",
          category: "activities",
          day: "2026-12-05",
          amountMode: "group",
          amount: 400000,
          participants: members,
          splitMode: "equal",
          paidBy: "neha",
        },
        {
          id: "h-unpaid",
          title: "Souvenirs",
          category: "shopping",
          day: "2026-12-06",
          amountMode: "perPerson",
          amount: 50000,
          participants: ["aman", "riya"],
          splitMode: "equal",
          paidBy: null,
        },
      ],
      settings: {},
      tripBudget: null,
      range,
      today: "2026-12-03",
    });

    expect(res.unpaidCount).toBe(1);
    expect(res.unpaidTotal).toBe(100000);
    // Projected total & perPerson include unpaid items too
    expect(res.projectedTotal).toBe(1260000 + 400000 + 100000);
    expect(res.perPerson.find((p) => p.memberId === "aman")?.projectedShare).toBe(410000 + 100000 + 50000);

    // Settlement only covers keptReal + h-paid + payments (balances must sum to 0)
    const netSum = res.projectedBalances.reduce((s, b) => s + b.net, 0);
    expect(netSum).toBe(0);
    // Neha paid 400,000, consumed 30,000 (e3) + 100,000 (h-paid) = 130,000 -> net +270,000
    expect(res.projectedBalances.find((b) => b.memberId === "neha")?.net).toBe(270000);
    // Settlement settles everyone to zero
    const settled = new Map(res.projectedBalances.map((b) => [b.memberId, b.net]));
    for (const t of res.settlement) {
      settled.set(t.from, (settled.get(t.from) ?? 0) + t.amount);
      settled.set(t.to, (settled.get(t.to) ?? 0) - t.amount);
    }
    for (const net of settled.values()) expect(net).toBe(0);
  });

  it("excludes invalid items with per-item error messages without throwing", () => {
    const res = simulate({
      memberIds: members,
      actual: baseActual,
      payments: [],
      items: [
        {
          id: "bad-zero",
          title: "Empty",
          category: "food",
          day: "2026-12-03",
          amountMode: "group",
          amount: 0,
          participants: ["aman"],
          splitMode: "equal",
          replacesExpenseId: "e1", // invalid item must NOT remove e1
        },
        {
          id: "bad-exact",
          title: "Bad exact",
          category: "food",
          day: "2026-12-03",
          amountMode: "group",
          amount: 10000,
          participants: ["aman", "riya"],
          splitMode: "exact",
          exact: { aman: "40", riya: "50" },
        },
        {
          id: "bad-pp",
          title: "No people",
          category: "other",
          day: "2026-12-03",
          amountMode: "perPerson",
          amount: 5000,
          participants: [],
          splitMode: "equal",
        },
      ],
      settings: {},
      tripBudget: null,
      range,
      today: "2026-12-03",
    });

    expect(res.itemErrors["bad-zero"]).toMatch(/amount/i);
    expect(res.itemErrors["bad-exact"]).toMatch(/10\.00 short/);
    expect(res.itemErrors["bad-pp"]).toMatch(/at least one person/i);
    expect(res.hypothetical).toBe(0);
    expect(res.removed).toBe(0);
    expect(res.projectedTotal).toBe(res.currentTotal);
  });

  it("does not mutate any inputs", () => {
    const memberIds = ["aman", "riya"];
    const actual: ActualExpense[] = [
      {
        id: "e1",
        paidBy: "aman",
        amount: 20000,
        category: "food",
        day: "2026-12-01",
        shares: [
          { memberId: "aman", amount: 10000 },
          { memberId: "riya", amount: 10000 },
        ],
      },
    ];
    const payments: Transfer[] = [{ from: "riya", to: "aman", amount: 5000 }];
    const items: HypoExpense[] = [
      {
        id: "h1",
        title: "Cab",
        category: "transport",
        day: "2026-12-02",
        amountMode: "group",
        amount: 10000,
        participants: ["aman", "riya"],
        splitMode: "weights",
        weights: { aman: 1, riya: 1 },
        paidBy: "riya",
      },
    ];
    const settings = { budget: 50000, removedExpenseIds: [] as string[] };
    const input = {
      memberIds,
      actual,
      payments,
      items,
      settings,
      tripBudget: 40000,
      range: { start: "2026-12-01", end: "2026-12-03" },
      today: "2026-12-01",
    };

    const snapshot = JSON.stringify(input);
    simulate(input);
    expect(JSON.stringify(input)).toBe(snapshot);
  });

  it("defaultParticipants delegates to late-joiner / early-leaver eligibility", () => {
    const presence: MemberPresence[] = [
      { id: "aman", joinedDay: "2026-12-01" },
      { id: "karan", joinedDay: "2026-12-01", leftDay: "2026-12-03" },
      { id: "neha", joinedDay: "2026-12-04" },
    ];
    expect(defaultParticipants(presence, "2026-12-02")).toEqual(["aman", "karan"]);
    expect(defaultParticipants(presence, "2026-12-04")).toEqual(["aman", "neha"]);
  });

  it("produces identical results when reusing precomputed currentSummary", () => {
    const items: HypoExpense[] = [
      {
        id: "h1",
        title: "Upgrade",
        category: "stay",
        day: "2026-12-01",
        amountMode: "group",
        amount: 1200000,
        participants: ["aman", "riya", "karan"],
        splitMode: "equal",
        paidBy: "aman",
        replacesExpenseId: "e1",
      },
    ];
    const currentSummary = summarizeTrip(members, baseActual, [], range);
    const full = simulate({
      memberIds: members,
      actual: baseActual,
      payments: [],
      items,
      settings: {},
      tripBudget: 1500000,
      range,
      today: "2026-12-03",
    });
    const reused = simulate({
      memberIds: members,
      actual: baseActual,
      payments: [],
      items,
      settings: {},
      tripBudget: 1500000,
      range,
      today: "2026-12-03",
      currentSummary,
    });
    expect(reused).toEqual(full);
  });
});

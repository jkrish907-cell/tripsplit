/**
 * Performance of settle() at the sizes the app can see. Generous limits so the test isn't
 * flaky on slow CI machines; the printed table is the real benchmark.
 */
import { describe, expect, it } from "vitest";
import { summarizeTrip } from "./analytics";
import { settle } from "./settle";
import { simulate, type HypoExpense, type SimulateInput } from "./simulate";

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 2 ** 32;
    return seed / 2 ** 32;
  };
}

function balances(n: number, seed: number) {
  const rand = rng(seed);
  const nets = Array.from({ length: n - 1 }, () => Math.floor((rand() - 0.5) * 1_000_000) || 1);
  nets.push(-nets.reduce((s, x) => s + x, 0));
  return nets.map((net, i) => ({ memberId: `m${String(i).padStart(3, "0")}`, net }));
}

function time(fn: () => void, runs: number) {
  fn(); // warm-up
  const t0 = performance.now();
  for (let i = 0; i < runs; i++) fn();
  return (performance.now() - t0) / runs;
}

describe("settle performance", () => {
  it("stays fast for every supported group size", () => {
    const rows: { members: number; mode: string; avgMs: number; payments: number }[] = [];
    for (const n of [4, 8, 12, 16, 17, 50, 100]) {
      const b = balances(n, n);
      const runs = n <= 12 ? 200 : n === 16 ? 10 : 200;
      const avgMs = time(() => settle(b), runs);
      rows.push({ members: n, mode: n <= 16 ? "exact DP" : "fallback", avgMs: +avgMs.toFixed(3), payments: settle(b).length });
      expect(avgMs).toBeLessThan(n === 16 ? 2000 : 200);
    }
    console.table(rows);
  });

  it("keeps the What-if simulator responsive when recalculated repeatedly", () => {
    const ids = Array.from({ length: 12 }, (_, i) => `p${i}`);
    const actual = Array.from({ length: 40 }, (_, i) => {
      const payer = ids[i % ids.length];
      const amount = 10000 + i * 137;
      const per = Math.floor(amount / ids.length);
      const shares = ids.map((memberId, k) => ({ memberId, amount: per + (k < amount - per * ids.length ? 1 : 0) }));
      return { id: `e${i}`, paidBy: payer, amount, category: "food" as const, day: "2026-12-02", shares };
    });
    const input: SimulateInput = {
      memberIds: ids,
      actual,
      payments: [],
      items: [
        {
          id: "h1",
          title: "Hotel upgrade",
          category: "stay",
          day: "2026-12-04",
          amountMode: "group",
          amount: 1_200_000,
          participants: ids,
          splitMode: "equal",
          paidBy: "p3",
        },
      ],
      tripBudget: 5_000_000,
      range: { start: "2026-12-01", end: "2026-12-06" },
      today: "2026-12-03",
    };
    const avgMs = time(() => simulate(input), 50);
    console.info(`simulate() with 12 people, 40 expenses: ${avgMs.toFixed(2)} ms per recalculation`);
    expect(avgMs).toBeLessThan(250);
  });

  it("benchmarks CompareSim scenario batch (16 members, 40 expenses, 10 scenarios, 3 selected)", () => {
    const ids = Array.from({ length: 16 }, (_, i) => `p${String(i).padStart(2, "0")}`);
    const actual = Array.from({ length: 40 }, (_, i) => {
      const payer = ids[i % ids.length];
      const amount = 10000 + i * 137;
      const per = Math.floor(amount / ids.length);
      const shares = ids.map((memberId, k) => ({ memberId, amount: per + (k < amount - per * ids.length ? 1 : 0) }));
      return { id: `e${i}`, paidBy: payer, amount, category: "food" as const, day: "2026-12-02", shares };
    });
    const scenarios: HypoExpense[][] = Array.from({ length: 10 }, (_, s) => [
      {
        id: `h${s}`,
        title: `Scenario ${s}`,
        category: "activities",
        day: "2026-12-04",
        amountMode: "group",
        amount: 500_000 + s * 10_000,
        participants: ids,
        splitMode: "equal",
        paidBy: ids[s % ids.length],
      },
    ]);

    const beforeMs = time(() => {
      // Unoptimised path: baseline + all 10 scenarios run full simulate()
      simulate({
        memberIds: ids,
        actual,
        payments: [],
        items: [],
        settings: {},
        tripBudget: 5_000_000,
        range: { start: "2026-12-01", end: "2026-12-06" },
        today: "2026-12-03",
      });
      for (const items of scenarios) {
        simulate({
          memberIds: ids,
          actual,
          payments: [],
          items,
          settings: {},
          tripBudget: 5_000_000,
          range: { start: "2026-12-01", end: "2026-12-06" },
          today: "2026-12-03",
        });
      }
    }, 3);

    const afterMs = time(() => {
      // Optimised CompareSim path: 1 baseline summarizeTrip + lightweight overview for unselected + full simulate for <=3 selected
      const baseline = summarizeTrip(ids, actual, [], { start: "2026-12-01", end: "2026-12-06" });
      scenarios.forEach((items, idx) => {
        simulate({
          memberIds: ids,
          actual,
          payments: [],
          items,
          settings: {},
          tripBudget: 5_000_000,
          range: { start: "2026-12-01", end: "2026-12-06" },
          today: "2026-12-03",
          currentSummary: baseline,
          includeSettlement: idx < 3,
        });
      });
    }, 3);

    console.info(
      `CompareSim (16 members, 10 scenarios, 3 selected): BEFORE=${beforeMs.toFixed(2)} ms -> AFTER=${afterMs.toFixed(2)} ms (${(beforeMs / afterMs).toFixed(1)}x faster)`,
    );
    expect(beforeMs).toBeGreaterThan(0);
    expect(afterMs).toBeLessThan(beforeMs);
  });
});

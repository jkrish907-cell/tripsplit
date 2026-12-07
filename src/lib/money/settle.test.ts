import { describe, expect, it } from "vitest";
import { computeBalances, type Transfer } from "./balances";
import { MoneyError } from "./errors";
import { settle } from "./settle";
import { splitEqual } from "./split";

const nets = (b: { memberId: string; net: number }[]) =>
  Object.fromEntries(b.map((x) => [x.memberId, x.net]));

/** Apply transfers to balances; everyone should end at 0. */
function applyTransfers(balances: { memberId: string; net: number }[], transfers: Transfer[]) {
  const m = new Map(balances.map((b) => [b.memberId, b.net]));
  for (const t of transfers) {
    m.set(t.from, (m.get(t.from) ?? 0) + t.amount);
    m.set(t.to, (m.get(t.to) ?? 0) - t.amount);
  }
  return [...m.values()];
}

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 2 ** 32;
    return seed / 2 ** 32;
  };
}

describe("computeBalances", () => {
  it("does not count the payer's own share as owed to themselves", () => {
    // Riya pays ₹2,400 split among 3: she is owed ₹1,600, not ₹2,400.
    const b = computeBalances(["aman", "riya", "karan"], [
      { paidBy: "riya", amount: 240000, shares: splitEqual(240000, ["aman", "riya", "karan"]) },
    ]);
    expect(nets(b)).toEqual({ aman: -80000, riya: 160000, karan: -80000 });
    expect(b.find((x) => x.memberId === "riya")).toMatchObject({ paid: 240000, consumed: 80000 });
  });

  it("only affects the people in a partial split", () => {
    const b = computeBalances(["a", "b", "c", "d"], [
      { paidBy: "a", amount: 1000, shares: splitEqual(1000, ["a", "b"]) },
    ]);
    expect(nets(b)).toEqual({ a: 500, b: -500, c: 0, d: 0 });
  });

  it("lets a payer pay for something they are not part of", () => {
    const b = computeBalances(["a", "b"], [{ paidBy: "a", amount: 700, shares: [{ memberId: "b", amount: 700 }] }]);
    expect(nets(b)).toEqual({ a: 700, b: -700 });
  });

  it("applies settlement payments already made", () => {
    const b = computeBalances(
      ["a", "b"],
      [{ paidBy: "a", amount: 1000, shares: splitEqual(1000, ["a", "b"]) }],
      [{ from: "b", to: "a", amount: 300 }],
    );
    expect(nets(b)).toEqual({ a: 200, b: -200 });
  });

  it("refuses an expense whose shares don't match its amount", () => {
    expect(() =>
      computeBalances(["a"], [{ paidBy: "a", amount: 1000, shares: [{ memberId: "a", amount: 999 }] }]),
    ).toThrow(MoneyError);
  });
});

describe("settle (debt simplification)", () => {
  it("cancels circular debts A→B→C→A completely", () => {
    const b = computeBalances(["a", "b", "c"], [
      { paidBy: "b", amount: 10000, shares: [{ memberId: "a", amount: 10000 }] }, // A owes B
      { paidBy: "c", amount: 10000, shares: [{ memberId: "b", amount: 10000 }] }, // B owes C
      { paidBy: "a", amount: 10000, shares: [{ memberId: "c", amount: 10000 }] }, // C owes A
    ]);
    expect(settle(b)).toEqual([]);
  });

  it("shortens an uneven circle to the minimum", () => {
    // A owes B 100, B owes C 60, C owes A 30 → A −70, B +40, C +30: 2 payments.
    const b = computeBalances(["a", "b", "c"], [
      { paidBy: "b", amount: 100, shares: [{ memberId: "a", amount: 100 }] },
      { paidBy: "c", amount: 60, shares: [{ memberId: "b", amount: 60 }] },
      { paidBy: "a", amount: 30, shares: [{ memberId: "c", amount: 30 }] },
    ]);
    const t = settle(b);
    expect(t).toEqual([
      { from: "a", to: "b", amount: 40 },
      { from: "a", to: "c", amount: 30 },
    ]);
  });

  it("pairs exact matches first", () => {
    const t = settle([
      { memberId: "a", net: 500 },
      { memberId: "b", net: 300 },
      { memberId: "c", net: -300 },
      { memberId: "d", net: -500 },
    ]);
    expect(t).toHaveLength(2);
    expect(t).toContainEqual({ from: "c", to: "b", amount: 300 });
    expect(t).toContainEqual({ from: "d", to: "a", amount: 500 });
  });

  it("returns nothing when everyone is square", () => {
    expect(settle([{ memberId: "a", net: 0 }, { memberId: "b", net: 0 }])).toEqual([]);
  });

  it("refuses balances that don't sum to zero", () => {
    expect(() => settle([{ memberId: "a", net: 1 }])).toThrow(MoneyError);
  });

  it("is deterministic regardless of input order", () => {
    const input = [
      { memberId: "x", net: 100 },
      { memberId: "y", net: 100 },
      { memberId: "z", net: -200 },
    ];
    expect(settle(input)).toEqual(settle([...input].reverse()));
  });

  it("settles everyone with at most n−1 positive payments (500 random trips)", () => {
    const rand = rng(2026);
    for (let i = 0; i < 500; i++) {
      const n = 2 + Math.floor(rand() * 9);
      const ids = Array.from({ length: n }, (_, j) => `p${j}`);
      const expenses = Array.from({ length: 1 + Math.floor(rand() * 15) }, () => {
        const amount = 1 + Math.floor(rand() * 500_000);
        const group = ids.filter(() => rand() < 0.6);
        const among = group.length ? group : [ids[0]];
        return { paidBy: ids[Math.floor(rand() * n)], amount, shares: splitEqual(amount, among) };
      });
      const balances = computeBalances(ids, expenses);
      const transfers = settle(balances);
      expect(transfers.length).toBeLessThanOrEqual(n - 1);
      expect(transfers.every((t) => t.amount > 0 && t.from !== t.to)).toBe(true);
      expect(applyTransfers(balances, transfers).every((x) => x === 0)).toBe(true);
    }
  });
});

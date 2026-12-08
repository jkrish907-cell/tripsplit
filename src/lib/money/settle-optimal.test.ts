/**
 * Exact debt-settlement optimizer: optimality, correctness, validation and determinism.
 * Optimality is checked against an independent exhaustive backtracking solver.
 */
import { describe, expect, it } from "vitest";
import { computeBalances, type Transfer } from "./balances";
import { MoneyError } from "./errors";
import { EXACT_LIMIT, settle, zeroSumGroups } from "./settle";
import { splitEqual } from "./split";

type B = { memberId: string; net: number };
const bal = (entries: Record<string, number>): B[] => Object.entries(entries).map(([memberId, net]) => ({ memberId, net }));

/** Apply transfers; returns the remaining net per member (should all be 0). */
function remaining(balances: B[], transfers: Transfer[]) {
  const m = new Map(balances.map((b) => [b.memberId, b.net]));
  for (const t of transfers) {
    m.set(t.from, (m.get(t.from) ?? 0) + t.amount);
    m.set(t.to, (m.get(t.to) ?? 0) - t.amount);
  }
  return [...m.values()];
}

function expectValid(balances: B[], transfers: Transfer[]) {
  const ids = new Set(balances.map((b) => b.memberId));
  for (const t of transfers) {
    expect(Number.isSafeInteger(t.amount)).toBe(true);
    expect(t.amount).toBeGreaterThan(0);
    expect(t.from).not.toBe(t.to);
    expect(ids.has(t.from) && ids.has(t.to)).toBe(true);
  }
  expect(remaining(balances, transfers).every((x) => x === 0)).toBe(true);
}

/**
 * Independent reference: exhaustive backtracking (not DP). Settle the first unsettled person
 * against every opposite-sign person, recurse, take the minimum. Exponential; small n only.
 */
function referenceMinTransfers(nets: number[]): number {
  const debts = nets.filter((x) => x !== 0);
  const dfs = (start: number): number => {
    while (start < debts.length && debts[start] === 0) start++;
    if (start === debts.length) return 0;
    let best = Infinity;
    for (let i = start + 1; i < debts.length; i++) {
      if (debts[i] * debts[start] < 0) {
        debts[i] += debts[start];
        best = Math.min(best, 1 + dfs(start + 1));
        debts[i] -= debts[start];
      }
    }
    return best;
  };
  return dfs(0);
}

/** The previous algorithm (exact matches, then greedy largest-first), kept only to show the improvement. */
function previousGreedy(balances: B[]): Transfer[] {
  const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1);
  const cr = balances.filter((b) => b.net > 0).map((b) => ({ id: b.memberId, amt: b.net })).sort(byId);
  const db = balances.filter((b) => b.net < 0).map((b) => ({ id: b.memberId, amt: -b.net })).sort(byId);
  const out: Transfer[] = [];
  for (const d of db) {
    const c = cr.find((x) => x.amt > 0 && x.amt === d.amt);
    if (c) {
      out.push({ from: d.id, to: c.id, amount: d.amt });
      c.amt = 0;
      d.amt = 0;
    }
  }
  const big = (l: { id: string; amt: number }[]) => l.reduce<{ id: string; amt: number } | null>((b, x) => (x.amt > 0 && (!b || x.amt > b.amt) ? x : b), null);
  for (;;) {
    const d = big(db);
    const c = big(cr);
    if (!d || !c) break;
    const a = Math.min(d.amt, c.amt);
    out.push({ from: d.id, to: c.id, amount: a });
    d.amt -= a;
    c.amt -= a;
  }
  return out;
}

/** Deterministic PRNG so randomized tests are reproducible. */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 2 ** 32;
    return seed / 2 ** 32;
  };
}

/** Random zero-sum balances; `pairs` > 0 plants sub-groups that cancel so optimality matters. */
function randomBalances(rand: () => number, n: number, scale = 500_000): B[] {
  const nets: number[] = [];
  while (nets.length < n - 1) {
    const roll = rand();
    if (roll < 0.25 && nets.length < n - 3) {
      // a hidden zero-sum triple (x + y − (x + y)): the shape greedy matching misses
      const x = 1 + Math.floor(rand() * scale);
      const y = 1 + Math.floor(rand() * scale);
      nets.push(-x, -y, x + y);
    } else if (roll < 0.45 && nets.length < n - 2) {
      const v = 1 + Math.floor(rand() * scale); // a +v/−v pair: a hidden zero-sum group
      nets.push(v, -v);
    } else {
      nets.push(Math.floor((rand() - 0.5) * 2 * scale));
    }
  }
  nets.push(-nets.reduce((s, x) => s + x, 0));
  for (let i = nets.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [nets[i], nets[j]] = [nets[j], nets[i]];
  }
  return nets.map((net, i) => ({ memberId: `m${String(i).padStart(2, "0")}`, net }));
}

describe("exact optimizer beats the previous greedy", () => {
  // A −300, B −300, C −200, D −200, E +600, F +400 (in rupees)
  const counter = bal({ A: -30000, B: -30000, C: -20000, D: -20000, E: 60000, F: 40000 });

  it("settles the counterexample in exactly 4 payments (greedy needed 5)", () => {
    const t = settle(counter);
    expect(t).toHaveLength(4);
    expectValid(counter, t);
    expect(previousGreedy(counter)).toHaveLength(5);
    expect(referenceMinTransfers(counter.map((b) => b.net))).toBe(4);
  });

  it("finds the two zero-sum groups {A,B,E} and {C,D,F}", () => {
    const groups = zeroSumGroups(counter.map((b) => ({ id: b.memberId, amt: b.net })).sort((a, b) => (a.id < b.id ? -1 : 1)));
    const ids = groups.map((g) => g.map((p) => p.id).sort().join("")).sort();
    expect(ids).toEqual(["ABE", "CDF"]);
  });
});

describe("settle: shapes of debt", () => {
  it("empty input and all-zero balances need no payments", () => {
    expect(settle([])).toEqual([]);
    expect(settle(bal({ a: 0, b: 0, c: 0 }))).toEqual([]);
  });

  it("exact matching balances pay directly", () => {
    const b = bal({ a: 500, b: 300, c: -300, d: -500 });
    const t = settle(b);
    expect(t).toHaveLength(2);
    expect(t).toContainEqual({ from: "c", to: "b", amount: 300 });
    expect(t).toContainEqual({ from: "d", to: "a", amount: 500 });
  });

  it("circular debts cancel; uneven circles shrink to the minimum", () => {
    expect(settle(bal({ a: 0, b: 0, c: 0 }))).toEqual([]);
    const uneven = bal({ a: -70, b: 40, c: 30 });
    expect(settle(uneven)).toEqual([
      { from: "a", to: "b", amount: 40 },
      { from: "a", to: "c", amount: 30 },
    ]);
  });

  it("single debtor → many creditors, and many debtors → single creditor", () => {
    const one = bal({ d: -600, x: 100, y: 200, z: 300 });
    expect(settle(one)).toHaveLength(3);
    expectValid(one, settle(one));
    const many = bal({ c: 900, p: -200, q: -300, r: -400 });
    expect(settle(many).map((t) => t.from)).toEqual(["r", "q", "p"]); // largest first
    expectValid(many, settle(many));
  });

  it("multiple independent zero-sum groups each settle separately", () => {
    const b = bal({ a: -100, b: 100, c: -250, d: 250, e: -1, f: -2, g: 3 });
    const t = settle(b);
    expect(t).toHaveLength(4); // 7 people, 3 groups → 7 − 3
    expectValid(b, t);
  });
});

describe("settle: validation", () => {
  it("rejects duplicate member ids", () => {
    expect(() => settle([{ memberId: "a", net: 5 }, { memberId: "a", net: -5 }])).toThrow(MoneyError);
  });
  it("rejects balances that don't sum to zero", () => {
    expect(() => settle(bal({ a: 1, b: 0 }))).toThrow(/off by 1 paise/);
  });
  it("rejects NaN, Infinity, fractions and unsafe integers", () => {
    for (const bad of [NaN, Infinity, -Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => settle([{ memberId: "a", net: bad }, { memberId: "b", net: 0 }]), String(bad)).toThrow(MoneyError);
    }
  });
  it("rejects missing member ids", () => {
    expect(() => settle([{ memberId: "", net: 0 }])).toThrow(MoneyError);
  });
});

describe("settle: large amounts, immutability, determinism", () => {
  it("handles amounts near the safe-integer limit without rounding (64-bit subset sums)", () => {
    const big = Number.MAX_SAFE_INTEGER - 1; // even, so it halves exactly
    const b = bal({ a: big, b: -big / 2, c: -big / 2, d: 7, e: -7 });
    const t = settle(b);
    expect(t).toHaveLength(3); // groups {a,b,c} and {d,e}
    expectValid(b, t);
  });

  it("never mutates its input", () => {
    const b = bal({ a: -30000, b: -30000, c: -20000, d: -20000, e: 60000, f: 40000 });
    const copy = structuredClone(b);
    settle(b);
    expect(b).toEqual(copy);
  });

  it("gives identical output for any input order", () => {
    const rand = rng(99);
    for (let k = 0; k < 50; k++) {
      const b = randomBalances(rand, 2 + Math.floor(rand() * 10));
      const shuffled = [...b].reverse();
      expect(settle(shuffled)).toEqual(settle(b));
    }
  });
});

describe("settle: group sizes around the exact limit", () => {
  it(`exactly ${EXACT_LIMIT} active members are solved exactly`, () => {
    // 8 hidden +v/−v pairs → 8 groups → 16 − 8 = 8 payments (greedy-style passes can do worse)
    const nets = [11, 23, 37, 41, 53, 67, 79, 97].flatMap((v) => [v * 1000, -v * 1000]);
    const b = nets.map((net, i) => ({ memberId: `p${String(i).padStart(2, "0")}`, net }));
    expect(b.filter((x) => x.net !== 0)).toHaveLength(EXACT_LIMIT);
    const t = settle(b);
    expect(t).toHaveLength(8);
    expectValid(b, t);
  });

  it(`more than ${EXACT_LIMIT} active members fall back and still settle everyone in ≤ n − 1 payments`, () => {
    const rand = rng(17);
    for (const n of [17, 25, 50, 100]) {
      const b = randomBalances(rand, n);
      const active = b.filter((x) => x.net !== 0).length;
      const t = settle(b);
      expect(t.length).toBeLessThanOrEqual(active - 1);
      expectValid(b, t);
    }
  });
});

describe("settle: recorded payments", () => {
  it("only suggests what is still owed after payments already made", () => {
    const ids = ["aman", "riya", "karan"];
    const expenses = [{ paidBy: "aman", amount: 900000, shares: splitEqual(900000, ids) }];
    const before = settle(computeBalances(ids, expenses));
    expect(before).toEqual([
      { from: "karan", to: "aman", amount: 300000 },
      { from: "riya", to: "aman", amount: 300000 },
    ]);
    const after = settle(computeBalances(ids, expenses, [{ from: "riya", to: "aman", amount: 300000 }]));
    expect(after).toEqual([{ from: "karan", to: "aman", amount: 300000 }]);
  });
});

describe("settle: randomized verification (reproducible)", () => {
  it("matches the exhaustive solver's minimum on 500 random small groups", () => {
    const rand = rng(2026);
    let improvedOverGreedy = 0;
    for (let k = 0; k < 500; k++) {
      const b = randomBalances(rand, 2 + Math.floor(rand() * 7)); // 2–8 members
      const t = settle(b);
      expectValid(b, t);
      expect(t.length, JSON.stringify(b)).toBe(referenceMinTransfers(b.map((x) => x.net)));
      if (previousGreedy(b).length > t.length) improvedOverGreedy++;
    }
    console.info(`optimal on 500/500 random groups; fewer payments than the old greedy in ${improvedOverGreedy}`);
    expect(improvedOverGreedy).toBeGreaterThan(0); // the new optimizer actually matters
  });

  it("settles 200 random groups of 9–16 to exactly zero with ≤ the greedy count", () => {
    const rand = rng(7);
    for (let k = 0; k < 200; k++) {
      const b = randomBalances(rand, 9 + Math.floor(rand() * 8));
      const t = settle(b);
      expectValid(b, t);
      expect(t.length).toBeLessThanOrEqual(previousGreedy(b).length);
    }
  });
});

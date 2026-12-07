import { describe, expect, it } from "vitest";
import { MoneyError } from "./errors";
import { remainingToAssign, splitByWeights, splitEqual, splitExact } from "./split";

const sum = (xs: { amount: number }[]) => xs.reduce((s, x) => s + x.amount, 0);

/** Small deterministic PRNG so the property tests are reproducible. */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 2 ** 32;
    return seed / 2 ** 32;
  };
}

describe("splitEqual", () => {
  it("splits evenly when it divides", () => {
    expect(splitEqual(240000, ["a", "r", "k"])).toEqual([
      { memberId: "a", amount: 80000 },
      { memberId: "r", amount: 80000 },
      { memberId: "k", amount: 80000 },
    ]);
  });

  it("gives leftover paise to the first people so the total matches exactly", () => {
    // ₹100 among 3 → 33.34 + 33.33 + 33.33
    expect(splitEqual(10000, ["a", "b", "c"]).map((s) => s.amount)).toEqual([3334, 3333, 3333]);
    // 1 paisa among 3
    expect(splitEqual(1, ["a", "b", "c"]).map((s) => s.amount)).toEqual([1, 0, 0]);
    // ₹10 among 7
    const seven = splitEqual(1000, ["1", "2", "3", "4", "5", "6", "7"]);
    expect(sum(seven)).toBe(1000);
    expect(seven.map((s) => s.amount)).toEqual([143, 143, 143, 143, 143, 143, 142]);
  });

  it("always sums to the total (1,000 random cases)", () => {
    const rand = rng(42);
    for (let i = 0; i < 1000; i++) {
      const total = 1 + Math.floor(rand() * 10_000_000);
      const n = 1 + Math.floor(rand() * 12);
      const ids = Array.from({ length: n }, (_, j) => `m${j}`);
      const shares = splitEqual(total, ids);
      expect(sum(shares)).toBe(total);
      const amounts = shares.map((s) => s.amount);
      expect(Math.max(...amounts) - Math.min(...amounts)).toBeLessThanOrEqual(1);
    }
  });

  it("rejects bad input", () => {
    expect(() => splitEqual(1000, [])).toThrow(MoneyError);
    expect(() => splitEqual(1000, ["a", "a"])).toThrow(MoneyError);
    expect(() => splitEqual(0, ["a"])).toThrow(MoneyError);
    expect(() => splitEqual(10.5, ["a"])).toThrow(MoneyError);
  });
});

describe("splitByWeights", () => {
  it("splits proportionally (e.g. a couple counts as 2)", () => {
    expect(
      splitByWeights(90000, [
        { memberId: "couple", weight: 2 },
        { memberId: "solo", weight: 1 },
      ]),
    ).toEqual([
      { memberId: "couple", amount: 60000 },
      { memberId: "solo", amount: 30000 },
    ]);
  });

  it("hands leftovers to the largest remainders and sums exactly (random cases)", () => {
    const rand = rng(7);
    for (let i = 0; i < 1000; i++) {
      const total = 1 + Math.floor(rand() * 5_000_000);
      const weights = Array.from({ length: 1 + Math.floor(rand() * 8) }, (_, j) => ({
        memberId: `m${j}`,
        weight: Math.floor(rand() * 5),
      }));
      if (weights.every((w) => w.weight === 0)) weights[0].weight = 1;
      expect(sum(splitByWeights(total, weights))).toBe(total);
    }
  });

  it("gives zero-weight people nothing", () => {
    const shares = splitByWeights(1001, [
      { memberId: "a", weight: 1 },
      { memberId: "b", weight: 0 },
    ]);
    expect(shares).toEqual([
      { memberId: "a", amount: 1001 },
      { memberId: "b", amount: 0 },
    ]);
  });
});

describe("splitExact", () => {
  it("accepts amounts that add up and drops zeros", () => {
    expect(
      splitExact(150000, [
        { memberId: "a", amount: 100000 },
        { memberId: "b", amount: 50000 },
        { memberId: "c", amount: 0 },
      ]),
    ).toEqual([
      { memberId: "a", amount: 100000 },
      { memberId: "b", amount: 50000 },
    ]);
  });

  it("explains the gap when amounts don't add up", () => {
    expect(() => splitExact(10000, [{ memberId: "a", amount: 9000 }])).toThrow("10.00 short");
    expect(() => splitExact(10000, [{ memberId: "a", amount: 10050 }])).toThrow("0.50 over");
  });

  it("rejects negative or fractional amounts", () => {
    expect(() =>
      splitExact(100, [
        { memberId: "a", amount: 200 },
        { memberId: "b", amount: -100 },
      ]),
    ).toThrow(MoneyError);
    expect(() => splitExact(100, [{ memberId: "a", amount: 99.5 }])).toThrow(MoneyError);
  });

  it("remainingToAssign powers the live counter", () => {
    expect(remainingToAssign(10000, [3000, 2000])).toBe(5000);
    expect(remainingToAssign(10000, [6000, 6000])).toBe(-2000);
  });
});

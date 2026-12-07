import { describe, expect, it } from "vitest";
import { buildShares, tryBuildShares } from "./build-shares";

const total = (s: { amount: number }[]) => s.reduce((a, b) => a + b.amount, 0);

describe("buildShares", () => {
  it("equal split among the selected people, exact to the paisa", () => {
    const s = buildShares({ amount: 100000, mode: "equal", selected: ["a", "b", "c"] });
    expect(s.map((x) => x.amount)).toEqual([33334, 33333, 33333]);
    expect(total(s)).toBe(100000);
  });

  it("exact amounts typed as text, blanks count as zero and are dropped", () => {
    const s = buildShares({
      amount: 150050,
      mode: "exact",
      selected: ["a", "b", "c"],
      exact: { a: "1000.50", b: "500", c: "" },
    });
    expect(s).toEqual([
      { memberId: "a", amount: 100050 },
      { memberId: "b", amount: 50000 },
    ]);
  });

  it("explains what's wrong with exact amounts", () => {
    expect(tryBuildShares({ amount: 10000, mode: "exact", selected: ["a", "b"], exact: { a: "40", b: "50" } }).error).toMatch(/10.00 short/);
    expect(tryBuildShares({ amount: 10000, mode: "exact", selected: ["a"], exact: { a: "abc" } }).error).toMatch(/isn't a valid amount/);
  });

  it("weights: a couple counts double, zero weight pays nothing", () => {
    const s = buildShares({ amount: 90000, mode: "weights", selected: ["couple", "solo", "kid"], weights: { couple: 2, kid: 0 } });
    expect(s).toEqual([
      { memberId: "couple", amount: 60000 },
      { memberId: "solo", amount: 30000 },
    ]);
  });

  it("needs an amount and at least one person", () => {
    expect(tryBuildShares({ amount: 0, mode: "equal", selected: ["a"] }).error).toMatch(/amount/);
    expect(tryBuildShares({ amount: 100, mode: "equal", selected: [] }).error).toMatch(/at least one/);
  });
});

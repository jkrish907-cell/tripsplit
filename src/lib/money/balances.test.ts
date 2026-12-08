import { describe, expect, it } from "vitest";
import { computeBalances } from "./balances";
import { MoneyError } from "./errors";
import { splitEqual } from "./split";

describe("computeBalances", () => {
  it("returns zero balances for an empty trip", () => {
    expect(computeBalances(["aman", "riya"], [])).toEqual([
      { memberId: "aman", paid: 0, consumed: 0, net: 0 },
      { memberId: "riya", paid: 0, consumed: 0, net: 0 },
    ]);
    expect(computeBalances([], [])).toEqual([]);
  });

  it("cancels payer's own share and preserves balance conservation", () => {
    const balances = computeBalances(
      ["aman", "riya", "karan"],
      [
        { paidBy: "aman", amount: 10000, shares: splitEqual(10000, ["aman", "riya", "karan"]) },
        { paidBy: "riya", amount: 5000, shares: [{ memberId: "aman", amount: 2500 }, { memberId: "riya", amount: 2500 }] },
      ],
      [{ from: "karan", to: "aman", amount: 3333 }],
    );

    const netSum = balances.reduce((s, b) => s + b.net, 0);
    expect(netSum).toBe(0);
    expect(balances.find((b) => b.memberId === "karan")).toEqual({
      memberId: "karan",
      paid: 0,
      consumed: 3333,
      net: 0,
    });
  });

  it("rejects negative, fractional, non-finite, and unsafe integer shares or amounts", () => {
    expect(() =>
      computeBalances(["a", "b"], [
        {
          paidBy: "a",
          amount: 100,
          shares: [
            { memberId: "a", amount: 150 },
            { memberId: "b", amount: -50 },
          ],
        },
      ]),
    ).toThrow(MoneyError);

    expect(() =>
      computeBalances(["a", "b"], [
        {
          paidBy: "a",
          amount: 100,
          shares: [
            { memberId: "a", amount: 50.5 },
            { memberId: "b", amount: 49.5 },
          ],
        },
      ]),
    ).toThrow(MoneyError);

    expect(() =>
      computeBalances(["a"], [{ paidBy: "a", amount: NaN, shares: [{ memberId: "a", amount: 0 }] }]),
    ).toThrow(MoneyError);

    expect(() =>
      computeBalances(["a"], [
        { paidBy: "a", amount: Number.MAX_SAFE_INTEGER + 1, shares: [{ memberId: "a", amount: Number.MAX_SAFE_INTEGER + 1 }] },
      ]),
    ).toThrow(MoneyError);
  });

  it("rejects duplicate member IDs within shares, missing payers, empty shares, and invalid participants", () => {
    expect(() =>
      computeBalances(["a", "b"], [
        {
          paidBy: "a",
          amount: 100,
          shares: [
            { memberId: "a", amount: 50 },
            { memberId: "a", amount: 50 },
          ],
        },
      ]),
    ).toThrow(MoneyError);

    expect(() =>
      computeBalances(["a"], [{ paidBy: "", amount: 100, shares: [{ memberId: "a", amount: 100 }] }]),
    ).toThrow(MoneyError);

    expect(() =>
      computeBalances(["a"], [{ paidBy: "a", amount: 100, shares: [] }]),
    ).toThrow(MoneyError);

    expect(() =>
      computeBalances([""], []),
    ).toThrow(MoneyError);
  });

  it("rejects unsafe integer overflow in accumulated balances and transfers", () => {
    const big = Number.MAX_SAFE_INTEGER - 10;
    expect(() =>
      computeBalances(["a", "b"], [
        { paidBy: "a", amount: big, shares: [{ memberId: "b", amount: big }] },
        { paidBy: "a", amount: 100, shares: [{ memberId: "b", amount: 100 }] },
      ]),
    ).toThrow(MoneyError);

    expect(() =>
      computeBalances(
        ["a", "b"],
        [{ paidBy: "a", amount: big, shares: [{ memberId: "b", amount: big }] }],
        [{ from: "a", to: "b", amount: 100 }],
      ),
    ).toThrow(MoneyError);
  });

  it("handles large datasets deterministically while conserving money", () => {
    const members = Array.from({ length: 12 }, (_, i) => `m${i}`);
    const expenses = Array.from({ length: 500 }, (_, idx) => {
      const amount = 1000 + idx * 37;
      return {
        id: `e${idx}`,
        paidBy: members[idx % members.length],
        amount,
        shares: splitEqual(amount, members),
      };
    });

    const first = computeBalances(members, expenses);
    const second = computeBalances(members, expenses);
    expect(first).toEqual(second);

    const totalPaid = first.reduce((s, b) => s + b.paid, 0);
    const totalConsumed = first.reduce((s, b) => s + b.consumed, 0);
    const totalNet = first.reduce((s, b) => s + b.net, 0);
    expect(totalPaid).toBe(totalConsumed);
    expect(totalNet).toBe(0);
  });
});

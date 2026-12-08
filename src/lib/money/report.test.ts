import { describe, expect, it } from "vitest";
import { pairwiseDebts, toCsv, upiLink } from "./report";
import { settle } from "./settle";
import { computeBalances } from "./balances";
import { splitEqual } from "./split";

describe("pairwiseDebts", () => {
  it("nets debts between the same two people and ignores the payer's own share", () => {
    const debts = pairwiseDebts([
      { paidBy: "a", amount: 900, shares: splitEqual(900, ["a", "b", "c"]) }, // b,c owe a 300
      { paidBy: "b", amount: 200, shares: splitEqual(200, ["a", "b"]) }, // a owes b 100
    ]);
    expect(debts).toEqual([
      { from: "b", to: "a", amount: 200 },
      { from: "c", to: "a", amount: 300 },
    ]);
  });

  it("a circle A→B→C→A is 3 raw debts but 0 payments after simplification", () => {
    const expenses = [
      { paidBy: "b", amount: 100, shares: [{ memberId: "a", amount: 100 }] },
      { paidBy: "c", amount: 100, shares: [{ memberId: "b", amount: 100 }] },
      { paidBy: "a", amount: 100, shares: [{ memberId: "c", amount: 100 }] },
    ];
    expect(pairwiseDebts(expenses)).toHaveLength(3);
    expect(settle(computeBalances(["a", "b", "c"], expenses))).toHaveLength(0);
  });
});

describe("toCsv", () => {
  it("quotes commas/quotes/newlines and defuses OWASP formula payloads", () => {
    expect(toCsv([["Title", "Amount"], ['Dinner, "fancy"', 2400], ["=HYPERLINK()", -5]])).toBe(
      'Title,Amount\r\n"Dinner, ""fancy""",2400\r\n\'=HYPERLINK(),-5',
    );
    expect(toCsv([["\t=CMD()", " =1+1", "\r@SUM(1,2)", "-5+CMD()", "-42.50", "Line1\nLine2"]])).toBe(
      "'\t=CMD(),' =1+1,\"'\r@SUM(1,2)\",'-5+CMD(),-42.50,\"Line1\nLine2\"",
    );
  });
});

describe("upiLink", () => {
  it("builds a UPI intent with a rupee amount", () => {
    expect(upiLink("aman@okaxis", "Aman", 290000, "TripSplit: Rajasthan Trip")).toBe(
      "upi://pay?pa=aman%40okaxis&pn=Aman&am=2900.00&cu=INR&tn=TripSplit%3A+Rajasthan+Trip",
    );
  });
});

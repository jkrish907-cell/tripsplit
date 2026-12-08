import { describe, expect, it } from "vitest";
import { formatMoney, toMinor } from "./format";

describe("toMinor", () => {
  it("parses whole and fractional amounts", () => {
    expect(toMinor("2400")).toBe(240000);
    expect(toMinor("1,234.5")).toBe(123450);
    expect(toMinor("0.01")).toBe(1);
    expect(toMinor("₹ 99.99")).toBe(9999);
  });

  it("rejects invalid input", () => {
    expect(toMinor("")).toBeNull();
    expect(toMinor("abc")).toBeNull();
    expect(toMinor("1.234")).toBeNull();
    expect(toMinor("-5")).toBeNull();
  });

  it("enforces Number.MAX_SAFE_INTEGER boundary exactly", () => {
    // 9007199254740991 === Number.MAX_SAFE_INTEGER
    expect(toMinor("90071992547409.91")).toBe(Number.MAX_SAFE_INTEGER);
    expect(toMinor("90071992547409.92")).toBeNull();
    expect(toMinor("999999999999999")).toBeNull();
  });
});

describe("formatMoney", () => {
  it("formats INR with Indian grouping", () => {
    expect(formatMoney(900000)).toBe("₹9,000");
    expect(formatMoney(80050)).toBe("₹800.50");
  });
});

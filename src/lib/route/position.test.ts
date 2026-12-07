import { describe, expect, it } from "vitest";
import { needsRespace, positionBetween, positionForMove, respacePositions } from "./position";

const route = [
  { id: "delhi", position: 1000 },
  { id: "jaipur", position: 2000 },
  { id: "pushkar", position: 3000 },
  { id: "udaipur", position: 4000 },
];
const order = (stops: { id: string; position: number }[]) =>
  [...stops].sort((a, b) => a.position - b.position).map((s) => s.id);

describe("positionBetween", () => {
  it("inserts Ajmer between Jaipur and Pushkar without touching other stops", () => {
    const ajmer = { id: "ajmer", position: positionBetween(2000, 3000) };
    expect(ajmer.position).toBe(2500);
    expect(order([...route, ajmer])).toEqual(["delhi", "jaipur", "ajmer", "pushkar", "udaipur"]);
  });

  it("handles start, end and empty routes", () => {
    expect(positionBetween(undefined, 1000)).toBe(0);
    expect(positionBetween(4000, undefined)).toBe(5000);
    expect(positionBetween()).toBe(1000);
  });

  it("rejects neighbours in the wrong order", () => {
    expect(() => positionBetween(3000, 2000)).toThrow();
  });

  it("survives many inserts in the same gap before needing a respace", () => {
    let lo = 1000;
    const hi = 2000;
    let inserts = 0;
    while (!needsRespace(lo, hi)) {
      lo = positionBetween(lo, hi);
      inserts++;
    }
    expect(inserts).toBeGreaterThan(30);
    expect(respacePositions(["a", "b", "c"])).toEqual([
      { id: "a", position: 1000 },
      { id: "b", position: 2000 },
      { id: "c", position: 3000 },
    ]);
  });
});

describe("positionForMove (drag and drop)", () => {
  it("moves a stop down", () => {
    const p = positionForMove(route, 0, 2); // Delhi after Pushkar
    expect(order(route.map((s) => (s.id === "delhi" ? { ...s, position: p } : s)))).toEqual([
      "jaipur",
      "pushkar",
      "delhi",
      "udaipur",
    ]);
  });

  it("moves a stop up, to the very start and to the very end", () => {
    const up = positionForMove(route, 3, 1);
    expect(order(route.map((s) => (s.id === "udaipur" ? { ...s, position: up } : s)))).toEqual([
      "delhi",
      "udaipur",
      "jaipur",
      "pushkar",
    ]);
    expect(positionForMove(route, 2, 0)).toBeLessThan(1000);
    expect(positionForMove(route, 0, 3)).toBeGreaterThan(4000);
    expect(positionForMove(route, 1, 1)).toBe(2000);
  });
});

import { describe, expect, it } from "vitest";
import type { Stop } from "@/lib/db/types";
import type { ExpenseWithShares } from "@/lib/expenses/use-expenses";
import {
  buildMapRouteData,
  computeRouteDurationMinutes,
  formatDistanceKm,
  haversineKm,
  summarizeStopExpenses,
} from "./map-utils";

function makeStop(overrides: Partial<Stop> & { id: string; name: string; position: number }): Stop {
  return {
    trip_id: "trip-1",
    lat: null,
    lng: null,
    arrive_at: null,
    depart_at: null,
    stay_minutes: null,
    notes: null,
    travel_mode: null,
    travel_notes: null,
    created_by: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    version: 1,
    ...overrides,
  };
}

function makeExpense(
  overrides: Partial<ExpenseWithShares> & { id: string; amount_paise: number; stop_id: string | null },
): ExpenseWithShares {
  return {
    trip_id: "trip-1",
    title: "Expense",
    category: "food",
    expense_date: "2026-12-02",
    paid_by: "m1",
    split_type: "equal",
    is_fixed_cost: false,
    notes: null,
    created_by: null,
    created_at: "2026-12-02T00:00:00Z",
    updated_at: "2026-12-02T00:00:00Z",
    version: 1,
    shares: [
      { trip_id: "trip-1", expense_id: overrides.id, member_id: "m1", share_paise: overrides.amount_paise },
    ].map((s) => ({ ...s, weight: null })),
    ...overrides,
  };
}

describe("haversineKm & formatDistanceKm", () => {
  it("computes approximate straight-line distance between Delhi and Jaipur", () => {
    const km = haversineKm({ lat: 28.6139, lng: 77.209 }, { lat: 26.9124, lng: 75.7873 });
    expect(km).toBeGreaterThan(220);
    expect(km).toBeLessThan(260);
    expect(formatDistanceKm(km)).toMatch(/^\d+ km$/);
    expect(formatDistanceKm(0.45)).toBe("450 m");
    expect(formatDistanceKm(4.26)).toBe("4.3 km");
  });
});

describe("buildMapRouteData", () => {
  it("connects consecutive located stops and never bridges across unresolved intermediate stops", () => {
    const stops = [
      makeStop({ id: "s1", name: "Delhi", position: 1000, lat: 28.6139, lng: 77.209, travel_mode: "train" }),
      makeStop({ id: "s2", name: "Mystery", position: 1500, lat: null, lng: null, travel_mode: "car" }),
      makeStop({ id: "s3", name: "Jaipur", position: 2000, lat: 26.9124, lng: 75.7873, travel_mode: "bus" }),
      makeStop({ id: "s4", name: "Ajmer", position: 2500, lat: 26.4499, lng: 74.6399 }),
    ];

    const data = buildMapRouteData(stops);
    expect(data.locatedCount).toBe(3);
    expect(data.unresolvedStops.map((s) => s.id)).toEqual(["s2"]);
    // Only s3 -> s4 has both consecutive endpoints located; s1 -> s3 must NOT be bridged!
    expect(data.segments).toHaveLength(1);
    expect(data.segments[0].fromStop.id).toBe("s3");
    expect(data.segments[0].toStop.id).toBe("s4");
    expect(data.segments[0].travelMode).toBe("bus");
    expect(data.modesUsed).toEqual(["train", "car", "bus"]);
  });

  it("handles single stop, duplicate coordinates, and session-resolved coordinates", () => {
    const single = buildMapRouteData([makeStop({ id: "s1", name: "Jaipur", position: 1000, lat: 26.9124, lng: 75.7873 })]);
    expect(single.locatedCount).toBe(1);
    expect(single.segments).toHaveLength(0);
    expect(single.totalDistanceKm).toBe(0);

    const dupStops = [
      makeStop({ id: "a", name: "Stop A", position: 1000, lat: 26.9124, lng: 75.7873, travel_mode: "walk" }),
      makeStop({ id: "b", name: "Stop B", position: 2000 }),
    ];
    const dupData = buildMapRouteData(dupStops, { b: { lat: 26.9124, lng: 75.7873 } });
    expect(dupData.locatedCount).toBe(2);
    expect(dupData.segments).toHaveLength(1);
    expect(dupData.totalDistanceKm).toBe(0);
    // Markers get slightly offset so both remain clickable on the map.
    expect(dupData.points[0].markerCoords).not.toEqual(dupData.points[1].markerCoords);
  });
});

describe("computeRouteDurationMinutes", () => {
  it("computes duration from actual arrival/departure timestamps", () => {
    const stops = [
      makeStop({ id: "s1", name: "A", position: 1000, depart_at: "2026-12-01T06:00:00Z" }),
      makeStop({ id: "s2", name: "B", position: 2000, arrive_at: "2026-12-02T12:00:00Z" }),
    ];
    expect(computeRouteDurationMinutes(stops)).toBe(30 * 60);
  });
});

describe("summarizeStopExpenses", () => {
  it("aggregates category totals, actual vs planned, travellers, and most expensive stop without double counting", () => {
    const stops = [
      makeStop({ id: "s1", name: "Jaipur", position: 1000 }),
      makeStop({ id: "s2", name: "Pushkar", position: 2000 }),
    ];
    const expenses: ExpenseWithShares[] = [
      makeExpense({
        id: "e1",
        amount_paise: 900000,
        category: "stay",
        expense_date: "2026-12-01",
        paid_by: "aman",
        stop_id: "s1",
        shares: [
          { trip_id: "trip-1", expense_id: "e1", member_id: "aman", share_paise: 450000, weight: null },
          { trip_id: "trip-1", expense_id: "e1", member_id: "riya", share_paise: 450000, weight: null },
        ],
      }),
      makeExpense({
        id: "e2",
        amount_paise: 120000,
        category: "activities",
        expense_date: "2026-12-06", // > today -> planned
        paid_by: "karan",
        stop_id: "s2",
      }),
      makeExpense({
        id: "e3",
        amount_paise: 50000,
        category: "food",
        expense_date: "2026-12-02",
        paid_by: "aman",
        stop_id: null,
      }),
    ];

    const out = summarizeStopExpenses(stops, expenses, "2026-12-03");
    expect(out.totalLinkedPaise).toBe(1020000);
    expect(out.unlinkedCount).toBe(1);
    expect(out.unlinkedPaise).toBe(50000);
    expect(out.mostExpensiveStop).toEqual({ stopId: "s1", name: "Jaipur", totalPaise: 900000 });
    expect(out.byStop["s1"].actualPaise).toBe(900000);
    expect(out.byStop["s1"].plannedPaise).toBe(0);
    expect(out.byStop["s1"].byCategory.stay).toBe(900000);
    expect(out.byStop["s1"].travellerIds).toEqual(["aman", "riya"]);
    expect(out.byStop["s2"].actualPaise).toBe(0);
    expect(out.byStop["s2"].plannedPaise).toBe(120000);
  });
});

import { describe, expect, it } from "vitest";
import {
  computeBaseFingerprint,
  createScenarioRecord,
  duplicateScenarioRecord,
  loadScenarios,
  parseScenarios,
  persistScenarios,
  removeScenarioInList,
  renameScenarioInList,
  saveScenarioInList,
  scenarioStorageKey,
} from "./scenarios";

describe("computeBaseFingerprint", () => {
  it("returns 0:0: when there are no expenses", () => {
    expect(computeBaseFingerprint([])).toBe("0:0:");
  });

  it("formats count:totalPaise:latestUpdatedAt deterministically", () => {
    const fp = computeBaseFingerprint([
      { amount_paise: 900000, updated_at: "2026-12-01T10:00:00Z" },
      { amount_paise: 240000, updated_at: "2026-12-03T18:30:00Z" },
      { amount_paise: 120000, updated_at: "2026-12-02T09:15:00Z" },
    ]);
    expect(fp).toBe("3:1260000:2026-12-03T18:30:00Z");
  });
});

describe("duplicateScenarioRecord", () => {
  it("appends ' (copy)', assigns a new id, and deep-clones items and settings", () => {
    const original = createScenarioRecord({
      id: "s1",
      name: "Luxury stay",
      now: "2026-12-01T10:00:00Z",
      baseFingerprint: "2:50000:2026-12-01T09:00:00Z",
      settings: { budget: 1500000, removedExpenseIds: ["e1"] },
      items: [
        {
          id: "i1",
          title: "Palace hotel",
          category: "stay",
          day: "2026-12-02",
          amountMode: "group",
          amount: 800000,
          participants: ["aman", "riya"],
          splitMode: "weights",
          weights: { aman: 2, riya: 1 },
          replacesExpenseId: "e1",
        },
      ],
    });

    const copy = duplicateScenarioRecord(original, {
      id: "s2",
      now: "2026-12-02T12:00:00Z",
    });

    expect(copy.id).toBe("s2");
    expect(copy.name).toBe("Luxury stay (copy)");
    expect(copy.createdAt).toBe("2026-12-02T12:00:00Z");
    expect(copy.updatedAt).toBe("2026-12-02T12:00:00Z");
    expect(copy.baseFingerprint).toBe(original.baseFingerprint);
    expect(copy.items).toEqual(original.items);
    expect(copy.settings).toEqual(original.settings);

    // Mutating the copy does not mutate the original.
    copy.items[0].participants.push("karan");
    copy.items[0].weights!.aman = 5;
    copy.settings.removedExpenseIds!.push("e2");
    expect(original.items[0].participants).toEqual(["aman", "riya"]);
    expect(original.items[0].weights).toEqual({ aman: 2, riya: 1 });
    expect(original.settings.removedExpenseIds).toEqual(["e1"]);
  });
});

describe("parseScenarios & storage helpers", () => {
  it("uses tripsplit:scenarios:<tripId> key", () => {
    expect(scenarioStorageKey("trip-123")).toBe("tripsplit:scenarios:trip-123");
  });

  it("handles null, corrupt JSON, and malformed entries safely", () => {
    expect(parseScenarios(null)).toEqual([]);
    expect(parseScenarios("{not valid json")).toEqual([]);
    expect(parseScenarios(JSON.stringify({ not: "an array" }))).toEqual([]);

    const valid = createScenarioRecord({ id: "ok", name: "Valid", now: "2026-12-01T00:00:00Z" });
    const mixed = JSON.stringify([valid, { id: 42, bad: true }, null, "oops"]);
    expect(parseScenarios(mixed)).toEqual([valid]);
  });

  it("round-trips through a storage interface and handles throwing storage", () => {
    const map = new Map<string, string>();
    const storage: Pick<Storage, "getItem" | "setItem"> = {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => void map.set(k, v),
    };
    const scenario = createScenarioRecord({ id: "s1", name: "Test", now: "2026-12-01T00:00:00Z" });
    persistScenarios("trip-1", [scenario], storage);
    expect(loadScenarios("trip-1", storage)).toEqual([scenario]);

    const broken: Pick<Storage, "getItem" | "setItem"> = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(() => persistScenarios("trip-1", [scenario], broken)).not.toThrow();
    expect(loadScenarios("trip-1", broken)).toEqual([]);
  });

  it("save, rename, and remove helpers update immutably", () => {
    const s1 = createScenarioRecord({ id: "s1", name: "First", now: "2026-12-01T00:00:00Z" });
    const saved = saveScenarioInList([s1], { ...s1, settings: { budget: 99900 } }, "2026-12-02T00:00:00Z");
    expect(saved[0].settings.budget).toBe(99900);
    expect(saved[0].updatedAt).toBe("2026-12-02T00:00:00Z");

    const renamed = renameScenarioInList(saved, "s1", "  Renamed  ", "2026-12-03T00:00:00Z");
    expect(renamed[0].name).toBe("Renamed");
    expect(renamed[0].updatedAt).toBe("2026-12-03T00:00:00Z");

    const removed = removeScenarioInList(renamed, "s1");
    expect(removed).toEqual([]);
  });
});

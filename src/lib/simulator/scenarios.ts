"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Expense } from "@/lib/db/types";
import type { HypoExpense, ScenarioSettings } from "@/lib/money";

export interface Scenario {
  id: string;
  name: string;
  items: HypoExpense[];
  settings: ScenarioSettings;
  createdAt: string;
  updatedAt: string;
  baseFingerprint: string;
}

export interface CreateScenarioInput {
  name?: string;
  items?: HypoExpense[];
  settings?: ScenarioSettings;
  baseFingerprint?: string;
}

export const SCENARIO_STORAGE_PREFIX = "tripsplit:scenarios:";

export function scenarioStorageKey(tripId: string): string {
  return `${SCENARIO_STORAGE_PREFIX}${tripId}`;
}

/**
 * Deterministic fingerprint of the real trip expenses at save time:
 * `${expenseCount}:${totalPaise}:${latest updated_at}`.
 */
export function computeBaseFingerprint(
  expenses: readonly Pick<Expense, "amount_paise" | "updated_at">[],
): string {
  let totalPaise = 0;
  let latestUpdatedAt = "";
  for (const e of expenses) {
    totalPaise += e.amount_paise;
    if (e.updated_at > latestUpdatedAt) {
      latestUpdatedAt = e.updated_at;
    }
  }
  return `${expenses.length}:${totalPaise}:${latestUpdatedAt}`;
}

function makeId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `scn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function cloneItems(items: readonly HypoExpense[]): HypoExpense[] {
  return items.map((item) => ({
    ...item,
    participants: [...item.participants],
    exact: item.exact ? { ...item.exact } : undefined,
    weights: item.weights ? { ...item.weights } : undefined,
  }));
}

function cloneSettings(settings?: ScenarioSettings): ScenarioSettings {
  if (!settings) return {};
  return {
    ...(settings.budget !== undefined ? { budget: settings.budget } : {}),
    ...(settings.removedExpenseIds !== undefined
      ? { removedExpenseIds: [...settings.removedExpenseIds] }
      : {}),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidHypoExpense(value: unknown): value is HypoExpense {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.title === "string" &&
    typeof value.category === "string" &&
    typeof value.day === "string" &&
    (value.amountMode === "group" || value.amountMode === "perPerson") &&
    typeof value.amount === "number" &&
    Number.isFinite(value.amount) &&
    Array.isArray(value.participants) &&
    value.participants.every((p) => typeof p === "string") &&
    (value.splitMode === "equal" || value.splitMode === "exact" || value.splitMode === "weights")
  );
}

function normalizeScenario(value: unknown): Scenario | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.id !== "string" ||
    typeof value.name !== "string" ||
    !Array.isArray(value.items) ||
    typeof value.createdAt !== "string" ||
    typeof value.updatedAt !== "string" ||
    typeof value.baseFingerprint !== "string"
  ) {
    return null;
  }
  const items = value.items.filter(isValidHypoExpense);
  const rawSettings = isRecord(value.settings) ? value.settings : {};
  const settings: ScenarioSettings = {};
  if (typeof rawSettings.budget === "number" && Number.isSafeInteger(rawSettings.budget)) {
    settings.budget = rawSettings.budget;
  } else if (rawSettings.budget === null) {
    settings.budget = null;
  }
  if (
    Array.isArray(rawSettings.removedExpenseIds) &&
    rawSettings.removedExpenseIds.every((id) => typeof id === "string")
  ) {
    settings.removedExpenseIds = [...rawSettings.removedExpenseIds];
  }
  return {
    id: value.id,
    name: value.name,
    items: cloneItems(items),
    settings,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    baseFingerprint: value.baseFingerprint,
  };
}

/** Safely parses stored scenario JSON; returns [] on corrupt or non-array payloads. */
export function parseScenarios(raw: string | null): Scenario[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: Scenario[] = [];
    for (const entry of parsed) {
      const normalized = normalizeScenario(entry);
      if (normalized) out.push(normalized);
    }
    return out;
  } catch {
    return [];
  }
}

export function loadScenarios(
  tripId: string,
  storage: Pick<Storage, "getItem"> | undefined = typeof window !== "undefined" ? window.localStorage : undefined,
): Scenario[] {
  if (!storage || !tripId) return [];
  try {
    return parseScenarios(storage.getItem(scenarioStorageKey(tripId)));
  } catch {
    return [];
  }
}

export function persistScenarios(
  tripId: string,
  scenarios: readonly Scenario[],
  storage: Pick<Storage, "setItem"> | undefined = typeof window !== "undefined" ? window.localStorage : undefined,
): void {
  if (!storage || !tripId) return;
  try {
    storage.setItem(scenarioStorageKey(tripId), JSON.stringify(scenarios));
  } catch {
    // Ignore storage quota or private-mode errors so simulation stays usable.
  }
}

export function createScenarioRecord(
  input: CreateScenarioInput & { id?: string; now?: string } = {},
): Scenario {
  const now = input.now ?? new Date().toISOString();
  const trimmed = input.name?.trim();
  return {
    id: input.id ?? makeId(),
    name: trimmed && trimmed.length > 0 ? trimmed : "Untitled scenario",
    items: cloneItems(input.items ?? []),
    settings: cloneSettings(input.settings),
    createdAt: now,
    updatedAt: now,
    baseFingerprint: input.baseFingerprint ?? "0:0:",
  };
}

export function duplicateScenarioRecord(
  scenario: Scenario,
  options: { id?: string; now?: string } = {},
): Scenario {
  const now = options.now ?? new Date().toISOString();
  return {
    id: options.id ?? makeId(),
    name: `${scenario.name} (copy)`,
    items: cloneItems(scenario.items),
    settings: cloneSettings(scenario.settings),
    createdAt: now,
    updatedAt: now,
    baseFingerprint: scenario.baseFingerprint,
  };
}

export function saveScenarioInList(
  scenarios: readonly Scenario[],
  scenario: Scenario,
  now = new Date().toISOString(),
): Scenario[] {
  const nextItem: Scenario = {
    ...scenario,
    items: cloneItems(scenario.items),
    settings: cloneSettings(scenario.settings),
    updatedAt: now,
  };
  const idx = scenarios.findIndex((s) => s.id === scenario.id);
  if (idx === -1) return [nextItem, ...scenarios];
  return scenarios.map((s, i) => (i === idx ? nextItem : s));
}

export function renameScenarioInList(
  scenarios: readonly Scenario[],
  id: string,
  name: string,
  now = new Date().toISOString(),
): Scenario[] {
  const trimmed = name.trim();
  if (!trimmed) return [...scenarios];
  return scenarios.map((s) => (s.id === id ? { ...s, name: trimmed, updatedAt: now } : s));
}

export function removeScenarioInList(scenarios: readonly Scenario[], id: string): Scenario[] {
  return scenarios.filter((s) => s.id !== id);
}

/**
 * Local-only what-if scenarios stored per trip in localStorage.
 * Never reads or mutates real trip expenses in Supabase.
 */
export function useScenarios(tripId: string) {
  const [list, setList] = useState<Scenario[]>([]);
  const [loaded, setLoaded] = useState(false);
  const listRef = useRef<Scenario[]>([]);

  const commit = useCallback(
    (next: Scenario[]) => {
      listRef.current = next;
      setList(next);
      persistScenarios(tripId, next);
    },
    [tripId],
  );

  useEffect(() => {
    const initial = loadScenarios(tripId);
    listRef.current = initial;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate scenarios from browser localStorage
    setList(initial);
    setLoaded(true);

    const key = scenarioStorageKey(tripId);
    const onStorage = (e: StorageEvent) => {
      if (e.key !== key) return;
      const synced = parseScenarios(e.newValue);
      listRef.current = synced;
      setList(synced);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [tripId]);

  const create = useCallback(
    (input: CreateScenarioInput = {}): Scenario => {
      const fallbackName = `Scenario ${listRef.current.length + 1}`;
      const created = createScenarioRecord({
        ...input,
        name: input.name?.trim() || fallbackName,
      });
      commit([created, ...listRef.current]);
      return created;
    },
    [commit],
  );

  const save = useCallback(
    (scenario: Scenario): Scenario => {
      const next = saveScenarioInList(listRef.current, scenario);
      commit(next);
      return next.find((s) => s.id === scenario.id) ?? scenario;
    },
    [commit],
  );

  const rename = useCallback(
    (id: string, name: string) => {
      commit(renameScenarioInList(listRef.current, id, name));
    },
    [commit],
  );

  const duplicate = useCallback(
    (id: string): Scenario | null => {
      const idx = listRef.current.findIndex((s) => s.id === id);
      if (idx === -1) return null;
      const copy = duplicateScenarioRecord(listRef.current[idx]);
      const next = [...listRef.current];
      next.splice(idx + 1, 0, copy);
      commit(next);
      return copy;
    },
    [commit],
  );

  const remove = useCallback(
    (id: string) => {
      commit(removeScenarioInList(listRef.current, id));
    },
    [commit],
  );

  return {
    list,
    loaded,
    create,
    save,
    rename,
    duplicate,
    remove,
  };
}

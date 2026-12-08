import { CATEGORIES, daysBetween, summarizeTrip, type Category, type ExpenseForSummary, type TripSummary } from "./analytics";
import { computeBalances, type Balance, type Transfer } from "./balances";
import { tryBuildShares, type SplitMode } from "./build-shares";
import { eligibleMemberIds, type Day, type MemberPresence } from "./eligibility";
import { assertPositiveMinor } from "./errors";
import type { Minor } from "./format";
import { settle } from "./settle";
import type { MemberId, Share } from "./split";

export type HypoAmountMode = "group" | "perPerson";

export interface HypoExpense {
  id: string;
  title: string;
  category: Category;
  day: Day;
  stopId?: string | null;
  amountMode: HypoAmountMode;
  /** Integer paise: total for "group", per-person amount for "perPerson". */
  amount: Minor;
  participants: MemberId[];
  splitMode: SplitMode;
  exact?: Record<MemberId, string>;
  weights?: Record<MemberId, number>;
  paidBy?: MemberId | null;
  replacesExpenseId?: string | null;
}

export interface ScenarioSettings {
  budget?: Minor | null;
  removedExpenseIds?: string[];
}

export interface ActualExpense extends ExpenseForSummary {
  id: string;
}

export interface SimulateInput {
  memberIds: MemberId[];
  actual: ActualExpense[];
  payments: Transfer[];
  items: HypoExpense[];
  settings?: ScenarioSettings;
  tripBudget?: Minor | null;
  range?: { start: Day; end: Day };
  today: Day;
  /** Optional precomputed baseline summary to avoid repeated settle() DP runs when batching scenarios. */
  currentSummary?: TripSummary;
  /** Set false when only totals/budget/category breakdowns are needed without projected settlement transfers. */
  includeSettlement?: boolean;
}

export interface SimulatedPerson {
  memberId: MemberId;
  currentShare: Minor;
  projectedShare: Minor;
  extra: Minor;
}

export interface SimulatedCategory {
  category: Category;
  current: Minor;
  projected: Minor;
}

export interface SimulatedDay {
  day: Day;
  /** Kept real expenses on this day (excluding removed/replaced). */
  actual: Minor;
  /** Valid hypothetical expenses on this day. */
  hypothetical: Minor;
  /** All real expenses as-is on this day (before removals). */
  current: Minor;
  /** Projected total on this day (actual + hypothetical). */
  projected: Minor;
}

export interface SimulatedItemResult {
  id: string;
  total: Minor;
  shares: Share[];
  error: string | null;
}

export interface SimulateResult {
  spent: Minor;
  planned: Minor;
  removed: Minor;
  hypothetical: Minor;
  currentTotal: Minor;
  projectedTotal: Minor;
  delta: Minor;
  budget: Minor | null;
  remaining: Minor | null;
  utilization: number | null;
  overBudget: boolean;
  perPerson: SimulatedPerson[];
  byCategory: SimulatedCategory[];
  byDay: SimulatedDay[];
  settlement: Transfer[];
  projectedBalances: Balance[];
  currentSettlement: Transfer[];
  unpaidCount: number;
  unpaidTotal: Minor;
  itemErrors: Record<string, string>;
  resolvedItems: SimulatedItemResult[];
}

/** Default participants for a hypothetical expense on `day` using the late-joiner / early-leaver rule. */
export function defaultParticipants(presence: MemberPresence[], day: Day): MemberId[] {
  return eligibleMemberIds(presence, day);
}

function resolveItemShares(item: HypoExpense): { total: Minor; shares: Share[]; error: string | null } {
  if (item.amountMode === "perPerson") {
    try {
      assertPositiveMinor(item.amount, "Per-person amount");
    } catch (e) {
      return { total: 0, shares: [], error: e instanceof Error ? e.message : String(e) };
    }
    if (item.participants.length === 0) {
      return { total: 0, shares: [], error: "Pick at least one person to split with." };
    }
    if (new Set(item.participants).size !== item.participants.length) {
      return { total: 0, shares: [], error: "Each person can only appear once in a split." };
    }
    const shares: Share[] = item.participants.map((memberId) => ({
      memberId,
      amount: item.amount,
    }));
    const total = item.amount * item.participants.length;
    if (!Number.isSafeInteger(total)) {
      return { total: 0, shares: [], error: "Total amount is too large." };
    }
    return { total, shares, error: null };
  }

  const built = tryBuildShares({
    amount: item.amount,
    mode: item.splitMode,
    selected: item.participants,
    exact: item.exact,
    weights: item.weights,
  });
  if (!built.shares) {
    return { total: 0, shares: [], error: built.error ?? "Invalid split." };
  }
  return { total: item.amount, shares: built.shares, error: null };
}

/**
 * Pure, deterministic what-if projection in integer paise.
 * Never mutates inputs or touches the database.
 */
export function simulate(input: SimulateInput): SimulateResult {
  const {
    memberIds,
    actual,
    payments,
    items,
    settings,
    tripBudget,
    range,
    today,
    currentSummary: precomputedCurrent,
    includeSettlement = true,
  } = input;

  const currentSummary = precomputedCurrent ?? summarizeTrip(memberIds, actual, payments, range);

  const itemErrors: Record<string, string> = {};
  const resolvedItems: SimulatedItemResult[] = [];
  const validItems: { item: HypoExpense; total: Minor; shares: Share[] }[] = [];

  for (const item of items) {
    const resolved = resolveItemShares(item);
    resolvedItems.push({
      id: item.id,
      total: resolved.total,
      shares: resolved.shares,
      error: resolved.error,
    });
    if (resolved.error) {
      itemErrors[item.id] = resolved.error;
    } else {
      validItems.push({ item, total: resolved.total, shares: resolved.shares });
    }
  }

  const removedIds = new Set<string>(settings?.removedExpenseIds ?? []);
  for (const { item } of validItems) {
    if (item.replacesExpenseId) {
      removedIds.add(item.replacesExpenseId);
    }
  }

  let spent = 0;
  let planned = 0;
  let removed = 0;
  const keptReal: ActualExpense[] = [];

  for (const e of actual) {
    if (e.day <= today) spent += e.amount;
    else planned += e.amount;

    if (removedIds.has(e.id)) {
      removed += e.amount;
    } else {
      keptReal.push(e);
    }
  }

  const hypothetical = validItems.reduce((sum, v) => sum + v.total, 0);
  const currentTotal = spent + planned;
  const projectedTotal = currentTotal - removed + hypothetical;
  const delta = projectedTotal - currentTotal;

  const budget = settings?.budget != null ? settings.budget : (tripBudget ?? null);
  const remaining = budget !== null ? budget - projectedTotal : null;
  const utilization = budget !== null && budget > 0 ? Math.round((projectedTotal / budget) * 100) : null;
  const overBudget = budget !== null && projectedTotal > budget;

  // Per-person shares: current vs projected (includes unpaid hypothetical items in projectedShare).
  const currentShareMap = new Map<MemberId, Minor>(currentSummary.perPerson.map((p) => [p.memberId, p.consumed]));
  const projectedShareMap = new Map<MemberId, Minor>(memberIds.map((id) => [id, 0]));
  const addProjectedShare = (id: MemberId, amt: Minor) => {
    projectedShareMap.set(id, (projectedShareMap.get(id) ?? 0) + amt);
  };
  for (const e of keptReal) {
    for (const s of e.shares) addProjectedShare(s.memberId, s.amount);
  }
  for (const v of validItems) {
    for (const s of v.shares) addProjectedShare(s.memberId, s.amount);
  }

  const allPersonIds = [...new Set([...memberIds, ...currentShareMap.keys(), ...projectedShareMap.keys()])];
  const perPerson: SimulatedPerson[] = allPersonIds.map((memberId) => {
    const currentShare = currentShareMap.get(memberId) ?? 0;
    const projectedShare = projectedShareMap.get(memberId) ?? 0;
    return {
      memberId,
      currentShare,
      projectedShare,
      extra: projectedShare - currentShare,
    };
  });

  // Category breakdown: current vs projected.
  const currentCat = new Map<Category, Minor>(currentSummary.byCategory.map((c) => [c.category, c.amount]));
  const projectedCat = new Map<Category, Minor>(CATEGORIES.map((c) => [c, 0]));
  for (const e of keptReal) {
    projectedCat.set(e.category, (projectedCat.get(e.category) ?? 0) + e.amount);
  }
  for (const v of validItems) {
    projectedCat.set(v.item.category, (projectedCat.get(v.item.category) ?? 0) + v.total);
  }
  const byCategory: SimulatedCategory[] = CATEGORIES.map((category) => ({
    category,
    current: currentCat.get(category) ?? 0,
    projected: projectedCat.get(category) ?? 0,
  }));

  // Day-wise breakdown: kept actual vs hypothetical per day.
  const currentDayMap = new Map<Day, Minor>();
  for (const e of actual) currentDayMap.set(e.day, (currentDayMap.get(e.day) ?? 0) + e.amount);

  const keptDayMap = new Map<Day, Minor>();
  for (const e of keptReal) keptDayMap.set(e.day, (keptDayMap.get(e.day) ?? 0) + e.amount);

  const hypoDayMap = new Map<Day, Minor>();
  for (const v of validItems) hypoDayMap.set(v.item.day, (hypoDayMap.get(v.item.day) ?? 0) + v.total);

  const allExpenseDays = [...currentDayMap.keys(), ...hypoDayMap.keys()].sort();
  const start = [range?.start, allExpenseDays[0]].filter(Boolean).sort()[0];
  const end = [range?.end, allExpenseDays.at(-1)].filter(Boolean).sort().at(-1);
  const byDay: SimulatedDay[] =
    start && end
      ? daysBetween(start, end).map((day) => {
          const kept = keptDayMap.get(day) ?? 0;
          const hypo = hypoDayMap.get(day) ?? 0;
          return {
            day,
            actual: kept,
            hypothetical: hypo,
            current: currentDayMap.get(day) ?? 0,
            projected: kept + hypo,
          };
        })
      : [];

  // Projected settlement: kept real + hypothetical items that have a payer, plus existing payments.
  const paidHypoExpenses: ExpenseForSummary[] = [];
  let unpaidCount = 0;
  let unpaidTotal = 0;

  for (const v of validItems) {
    if (v.item.paidBy && v.item.paidBy.trim() !== "") {
      paidHypoExpenses.push({
        id: v.item.id,
        paidBy: v.item.paidBy,
        amount: v.total,
        category: v.item.category,
        day: v.item.day,
        shares: v.shares,
      });
    } else {
      unpaidCount += 1;
      unpaidTotal += v.total;
    }
  }

  const projectedBalances = includeSettlement
    ? computeBalances(memberIds, [...keptReal, ...paidHypoExpenses], payments)
    : [];
  const settlement = includeSettlement ? settle(projectedBalances) : [];

  return {
    spent,
    planned,
    removed,
    hypothetical,
    currentTotal,
    projectedTotal,
    delta,
    budget,
    remaining,
    utilization,
    overBudget,
    perPerson,
    byCategory,
    byDay,
    settlement,
    projectedBalances,
    currentSettlement: currentSummary.settlement,
    unpaidCount,
    unpaidTotal,
    itemErrors,
    resolvedItems,
  };
}

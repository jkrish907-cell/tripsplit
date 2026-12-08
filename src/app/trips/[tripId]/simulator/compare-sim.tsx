"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Award,
  Check,
  Copy,
  FolderOpen,
  GitCompareArrows,
  Info,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/empty-state";
import { MemberAvatar } from "@/components/member-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { todayIn } from "@/lib/dates";
import type { ExpenseWithShares } from "@/lib/expenses/use-expenses";
import {
  formatMoney,
  simulate,
  summarizeTrip,
  type ActualExpense,
  type SimulateResult,
  type Transfer,
} from "@/lib/money";
import { computeBaseFingerprint, type Scenario } from "@/lib/simulator/scenarios";
import { useTrip } from "@/lib/trip-context";
import { cn } from "@/lib/utils";
import { MultiScenarioCategoryChart, type CompareCategorySeries } from "./charts";

const MAX_COMPARE = 3;

export function CompareSim({
  expenses,
  payments,
  scenarios,
  onOpenScenario,
  onRenameScenario,
  onDuplicateScenario,
  onRemoveScenario,
  onGoToQuick,
}: {
  expenses: ExpenseWithShares[];
  payments: Transfer[];
  scenarios: Scenario[];
  onOpenScenario: (id: string) => void;
  onRenameScenario: (id: string, name: string) => void;
  onDuplicateScenario: (id: string) => Scenario | null;
  onRemoveScenario: (id: string) => void;
  onGoToQuick: () => void;
}) {
  const { trip, members, me } = useTrip();
  const fmt = (m: number) => formatMoney(m, trip.base_currency);
  const today = todayIn(trip.time_zone);

  const [selectedIds, setSelectedIds] = useState<string[] | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const currentFingerprint = useMemo(() => computeBaseFingerprint(expenses), [expenses]);

  const actualExpenses: ActualExpense[] = useMemo(
    () =>
      expenses.map((e) => ({
        id: e.id,
        paidBy: e.paid_by,
        amount: e.amount_paise,
        category: e.category,
        day: e.expense_date,
        shares: e.shares.map((s) => ({ memberId: s.member_id, amount: s.share_paise })),
      })),
    [expenses],
  );

  const memberIds = useMemo(() => members.map((m) => m.id), [members]);

  // Summarize actuals once; baseline, scenario list previews, and compared projections reuse it.
  const baselineSummary = useMemo(
    () => summarizeTrip(memberIds, actualExpenses, payments, { start: trip.start_date, end: trip.end_date }),
    [memberIds, actualExpenses, payments, trip.start_date, trip.end_date],
  );

  const baselineSim = useMemo(
    () =>
      simulate({
        memberIds,
        actual: actualExpenses,
        payments,
        items: [],
        settings: {},
        tripBudget: trip.budget_paise,
        range: { start: trip.start_date, end: trip.end_date },
        today,
        currentSummary: baselineSummary,
      }),
    [memberIds, actualExpenses, payments, trip.budget_paise, trip.start_date, trip.end_date, today, baselineSummary],
  );

  const overviewById = useMemo(() => {
    const map = new Map<string, SimulateResult>();
    for (const s of scenarios) {
      map.set(
        s.id,
        simulate({
          memberIds,
          actual: actualExpenses,
          payments,
          items: s.items,
          settings: s.settings,
          tripBudget: trip.budget_paise,
          range: { start: trip.start_date, end: trip.end_date },
          today,
          currentSummary: baselineSummary,
          includeSettlement: false,
        }),
      );
    }
    return map;
  }, [scenarios, memberIds, actualExpenses, payments, trip.budget_paise, trip.start_date, trip.end_date, today, baselineSummary]);

  const activeIds = useMemo(() => {
    if (selectedIds === null) {
      return scenarios.slice(0, MAX_COMPARE).map((s) => s.id);
    }
    const existing = new Set(scenarios.map((s) => s.id));
    return selectedIds.filter((id) => existing.has(id)).slice(0, MAX_COMPARE);
  }, [selectedIds, scenarios]);

  const comparedScenarios = useMemo(
    () => activeIds.map((id) => scenarios.find((s) => s.id === id)!).filter(Boolean),
    [activeIds, scenarios],
  );

  const comparedSimsById = useMemo(() => {
    const map = new Map<string, SimulateResult>();
    for (const s of comparedScenarios) {
      map.set(
        s.id,
        simulate({
          memberIds,
          actual: actualExpenses,
          payments,
          items: s.items,
          settings: s.settings,
          tripBudget: trip.budget_paise,
          range: { start: trip.start_date, end: trip.end_date },
          today,
          currentSummary: baselineSummary,
        }),
      );
    }
    return map;
  }, [comparedScenarios, memberIds, actualExpenses, payments, trip.budget_paise, trip.start_date, trip.end_date, today, baselineSummary]);

  const cheapestId = useMemo(() => {
    if (comparedScenarios.length === 0) return null;
    let bestId = comparedScenarios[0].id;
    let bestTotal = comparedSimsById.get(bestId)?.projectedTotal ?? Number.POSITIVE_INFINITY;
    for (const s of comparedScenarios.slice(1)) {
      const total = comparedSimsById.get(s.id)?.projectedTotal ?? Number.POSITIVE_INFINITY;
      if (total < bestTotal) {
        bestTotal = total;
        bestId = s.id;
      }
    }
    return bestId;
  }, [comparedScenarios, comparedSimsById]);

  const chartSeries: CompareCategorySeries[] = useMemo(
    () => [
      { key: "baseline", label: "Current trip", byCategory: baselineSim.byCategory },
      ...comparedScenarios.map((s) => ({
        key: s.id,
        label: s.name,
        byCategory: comparedSimsById.get(s.id)?.byCategory ?? baselineSim.byCategory,
      })),
    ],
    [baselineSim.byCategory, comparedScenarios, comparedSimsById],
  );

  function toggleCompare(id: string, checked: boolean) {
    const cur = activeIds;
    if (checked) {
      if (cur.includes(id)) return;
      if (cur.length >= MAX_COMPARE) {
        toast.error(`You can compare up to ${MAX_COMPARE} scenarios at once.`);
        return;
      }
      setSelectedIds([...cur, id]);
    } else {
      setSelectedIds(cur.filter((x) => x !== id));
    }
  }

  function startRename(s: Scenario) {
    setRenamingId(s.id);
    setRenameText(s.name);
    setConfirmDeleteId(null);
  }

  function commitRename(id: string) {
    const clean = renameText.trim();
    if (!clean) {
      toast.error("Scenario name cannot be empty.");
      return;
    }
    onRenameScenario(id, clean);
    setRenamingId(null);
    toast.success(`Renamed to "${clean}"`);
  }

  if (scenarios.length === 0) {
    return (
      <EmptyState
        icon={GitCompareArrows}
        title="No saved scenarios yet"
        body="Save a hypothetical scenario from Quick or Builder to compare options side by side."
        action={
          <Button type="button" onClick={onGoToQuick}>
            Try Quick what-if
          </Button>
        }
      />
    );
  }

  const nameOf = (id: string) => (id === me.id ? "You" : (members.find((m) => m.id === id)?.display_name ?? "Someone"));
  const realNameOf = (id: string) => members.find((m) => m.id === id)?.display_name ?? "?";

  return (
    <div className="grid grid-cols-1 gap-5">
      {/* Saved scenarios manager */}
      <section className="grid min-w-0 gap-3 rounded-xl border bg-card p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-medium">Saved scenarios</h2>
            <p className="text-xs text-muted-foreground">
              Pick up to {MAX_COMPARE} to compare side by side ({activeIds.length}/{MAX_COMPARE} selected)
            </p>
          </div>
          <Badge variant="outline" className="border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300">
            HYPOTHETICAL
          </Badge>
        </div>

        <ul className="divide-y rounded-xl border">
          {scenarios.map((s) => {
            const sim = overviewById.get(s.id);
            const checked = activeIds.includes(s.id);
            const disabled = !checked && activeIds.length >= MAX_COMPARE;
            const stale = s.baseFingerprint !== currentFingerprint;
            const isRenaming = renamingId === s.id;
            const isConfirmDelete = confirmDeleteId === s.id;

            return (
              <li key={s.id} className="grid gap-2 px-3 py-3">
                <div className="flex items-start gap-2.5">
                  <Checkbox
                    id={`cmp-${s.id}`}
                    checked={checked}
                    disabled={disabled}
                    onCheckedChange={(v) => toggleCompare(s.id, !!v)}
                    aria-label={`Compare ${s.name}`}
                    className="mt-1"
                  />
                  <div className="min-w-0 flex-1">
                    {isRenaming ? (
                      <div className="flex items-center gap-1.5">
                        <Input
                          aria-label="Scenario name"
                          className="h-8 flex-1 text-sm"
                          value={renameText}
                          onChange={(e) => setRenameText(e.target.value)}
                          maxLength={60}
                        />
                        <Button type="button" size="icon-xs" aria-label="Save name" onClick={() => commitRename(s.id)}>
                          <Check className="size-3.5" />
                        </Button>
                        <Button type="button" variant="ghost" size="icon-xs" aria-label="Cancel rename" onClick={() => setRenamingId(null)}>
                          <X className="size-3.5" />
                        </Button>
                      </div>
                    ) : (
                      <label htmlFor={`cmp-${s.id}`} className="block cursor-pointer">
                        <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                          <span className="truncate">{s.name}</span>
                          {checked && cheapestId === s.id && (
                            <Badge className="bg-owed/15 text-owed hover:bg-owed/15">
                              <Award className="size-3" /> Cheapest
                            </Badge>
                          )}
                          {sim?.overBudget && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-owes">
                              <AlertTriangle className="size-3" /> Over budget
                            </span>
                          )}
                        </span>
                        <span className="block text-xs text-muted-foreground tabular-nums">
                          {s.items.length} {s.items.length === 1 ? "item" : "items"} · Projected{" "}
                          {sim ? fmt(sim.projectedTotal) : "–"}
                        </span>
                      </label>
                    )}

                    {stale && (
                      <p className="mt-1 flex items-start gap-1 text-[11px] text-amber-700 dark:text-amber-300">
                        <Info className="mt-0.5 size-3 shrink-0" />
                        <span>Trip expenses changed since you saved this, projections updated</span>
                      </p>
                    )}
                  </div>
                </div>

                {isConfirmDelete ? (
                  <div className="flex items-center justify-end gap-2 rounded-lg bg-destructive/10 px-2.5 py-1.5">
                    <span className="mr-auto text-xs font-medium text-destructive">Delete &ldquo;{s.name}&rdquo;?</span>
                    <Button type="button" variant="ghost" size="xs" onClick={() => setConfirmDeleteId(null)}>
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      size="xs"
                      onClick={() => {
                        onRemoveScenario(s.id);
                        setConfirmDeleteId(null);
                        toast.success(`Deleted "${s.name}"`);
                      }}
                    >
                      Confirm delete
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-wrap justify-end gap-1">
                    <Button type="button" variant="ghost" size="xs" onClick={() => onOpenScenario(s.id)}>
                      <FolderOpen className="size-3" /> Open
                    </Button>
                    <Button type="button" variant="ghost" size="xs" onClick={() => startRename(s)}>
                      <Pencil className="size-3" /> Rename
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        const copy = onDuplicateScenario(s.id);
                        if (copy) toast.success(`Duplicated as "${copy.name}"`);
                      }}
                    >
                      <Copy className="size-3" /> Duplicate
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="text-destructive"
                      onClick={() => {
                        setConfirmDeleteId(s.id);
                        setRenamingId(null);
                      }}
                    >
                      <Trash2 className="size-3" /> Delete
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {/* Side-by-side comparison table */}
      {comparedScenarios.length === 0 ? (
        <EmptyState
          icon={GitCompareArrows}
          title="Pick scenarios to compare"
          body="Tick 1 to 3 saved scenarios above to compare totals, budgets, and per-person impact."
        />
      ) : (
        <>
          <section className="grid min-w-0 gap-3 rounded-xl border border-dashed border-amber-500/50 bg-card p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-medium">Side-by-side comparison</h2>
              <Badge variant="outline" className="border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300">
                HYPOTHETICAL
              </Badge>
            </div>

            <div className="w-full max-w-full overflow-x-auto">
              <table className="w-full min-w-[460px] border-collapse text-xs">
                <thead>
                  <tr className="border-b align-top">
                    <th className="sticky left-0 z-10 w-32 border-r border-border/60 bg-card py-2 pr-3 text-left font-medium text-muted-foreground">
                      Metric
                    </th>
                    <th className="min-w-[110px] px-2.5 py-2 text-right font-semibold">
                      <span className="block">Current trip</span>
                      <span className="text-[10px] font-normal text-muted-foreground">Baseline</span>
                    </th>
                    {comparedScenarios.map((s) => {
                      const sim = comparedSimsById.get(s.id)!;
                      const isCheapest = cheapestId === s.id;
                      const stale = s.baseFingerprint !== currentFingerprint;
                      return (
                        <th key={s.id} className="min-w-[125px] px-2.5 py-2 text-right font-semibold">
                          <span className="block truncate">{s.name}</span>
                          <span className="mt-1 flex flex-wrap justify-end gap-1">
                            {isCheapest && (
                              <Badge className="h-4 px-1.5 text-[10px] bg-owed/15 text-owed hover:bg-owed/15">
                                <Award className="size-2.5" /> Cheapest
                              </Badge>
                            )}
                            {sim.overBudget && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-owes">
                                <AlertTriangle className="size-2.5" /> Over budget
                              </span>
                            )}
                          </span>
                          {stale && (
                            <span className="mt-0.5 block text-[10px] font-normal text-amber-700 dark:text-amber-300">
                              Updated from new trip data
                            </span>
                          )}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {/* Projected total */}
                  <tr className="border-b">
                    <td className="sticky left-0 z-10 border-r border-border/60 bg-card py-2.5 pr-3 font-medium">Projected total</td>
                    <td className="px-2.5 py-2.5 text-right font-semibold tabular-nums">{fmt(baselineSim.projectedTotal)}</td>
                    {comparedScenarios.map((s) => {
                      const sim = comparedSimsById.get(s.id)!;
                      return (
                        <td key={s.id} className="px-2.5 py-2.5 text-right font-semibold tabular-nums">
                          {fmt(sim.projectedTotal)}
                        </td>
                      );
                    })}
                  </tr>

                  {/* Extra vs current */}
                  <tr className="border-b">
                    <td className="sticky left-0 z-10 border-r border-border/60 bg-card py-2.5 pr-3 font-medium">Extra vs current</td>
                    <td className="px-2.5 py-2.5 text-right text-muted-foreground">–</td>
                    {comparedScenarios.map((s) => {
                      const sim = comparedSimsById.get(s.id)!;
                      return (
                        <td
                          key={s.id}
                          className={cn(
                            "px-2.5 py-2.5 text-right font-medium tabular-nums",
                            sim.delta > 0 ? "text-owes" : sim.delta < 0 ? "text-owed" : "text-muted-foreground",
                          )}
                        >
                          {sim.delta === 0 ? "Same" : `${sim.delta > 0 ? "+" : "−"}${fmt(Math.abs(sim.delta))}`}
                        </td>
                      );
                    })}
                  </tr>

                  {/* Budget surplus / deficit */}
                  <tr className="border-b">
                    <td className="sticky left-0 z-10 border-r border-border/60 bg-card py-2.5 pr-3 font-medium">Budget surplus / deficit</td>
                    <BudgetCell sim={baselineSim} fmt={fmt} />
                    {comparedScenarios.map((s) => (
                      <BudgetCell key={s.id} sim={comparedSimsById.get(s.id)!} fmt={fmt} />
                    ))}
                  </tr>

                  {/* % budget used (mini bar) */}
                  <tr className="border-b">
                    <td className="sticky left-0 z-10 border-r border-border/60 bg-card py-2.5 pr-3 font-medium">% budget used</td>
                    <BudgetBarCell sim={baselineSim} />
                    {comparedScenarios.map((s) => (
                      <BudgetBarCell key={s.id} sim={comparedSimsById.get(s.id)!} />
                    ))}
                  </tr>

                  {/* Per-traveller projected cost + diff */}
                  {members.map((m) => {
                    const basePerson = baselineSim.perPerson.find((p) => p.memberId === m.id);
                    const baseShare = basePerson?.currentShare ?? 0;
                    return (
                      <tr key={m.id} className="border-b">
                        <td className="sticky left-0 z-10 border-r border-border/60 bg-card py-2 pr-3">
                          <span className="flex items-center gap-1.5">
                            <MemberAvatar id={m.id} name={realNameOf(m.id)} className="size-5 text-[9px]" />
                            <span className="truncate font-medium">{nameOf(m.id)}</span>
                          </span>
                        </td>
                        <td className="px-2.5 py-2 text-right tabular-nums">
                          <span className="font-medium">{fmt(baseShare)}</span>
                        </td>
                        {comparedScenarios.map((s) => {
                          const sim = comparedSimsById.get(s.id)!;
                          const p = sim.perPerson.find((x) => x.memberId === m.id);
                          const proj = p?.projectedShare ?? 0;
                          const diff = p?.extra ?? 0;
                          return (
                            <td key={s.id} className="px-2.5 py-2 text-right tabular-nums">
                              <span className="block font-medium">{fmt(proj)}</span>
                              <span
                                className={cn(
                                  "block text-[10px]",
                                  diff > 0 ? "text-owes" : diff < 0 ? "text-owed" : "text-muted-foreground",
                                )}
                              >
                                {diff === 0 ? "±0" : `${diff > 0 ? "+" : "−"}${fmt(Math.abs(diff))}`}
                              </span>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}

                  {/* Number of settlement payments */}
                  <tr>
                    <td className="sticky left-0 z-10 border-r border-border/60 bg-card py-2.5 pr-3 font-medium">Settlement payments</td>
                    <td className="px-2.5 py-2.5 text-right tabular-nums">
                      {baselineSim.settlement.length} {baselineSim.settlement.length === 1 ? "payment" : "payments"}
                    </td>
                    {comparedScenarios.map((s) => {
                      const sim = comparedSimsById.get(s.id)!;
                      return (
                        <td key={s.id} className="px-2.5 py-2.5 text-right tabular-nums">
                          <span className="block">
                            {sim.settlement.length} {sim.settlement.length === 1 ? "payment" : "payments"}
                          </span>
                          {sim.unpaidCount > 0 && (
                            <span className="block text-[10px] text-amber-700 dark:text-amber-300">
                              excl. {sim.unpaidCount} unpaid
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* Grouped bar chart of category totals per scenario */}
          <section className="grid min-w-0 gap-3 rounded-xl border bg-card p-4">
            <div>
              <h2 className="font-medium">Category totals by scenario</h2>
              <p className="text-xs text-muted-foreground">Current trip vs. selected hypothetical scenarios</p>
            </div>
            <MultiScenarioCategoryChart series={chartSeries} fmt={fmt} />
          </section>
        </>
      )}
    </div>
  );
}

function BudgetCell({ sim, fmt }: { sim: SimulateResult; fmt: (m: number) => string }) {
  if (sim.remaining === null) {
    return <td className="px-2.5 py-2.5 text-right text-muted-foreground">No budget</td>;
  }
  return (
    <td className={cn("px-2.5 py-2.5 text-right font-medium tabular-nums", sim.overBudget ? "text-owes" : "text-owed")}>
      {sim.overBudget ? (
        <span className="inline-flex items-center justify-end gap-1">
          <AlertTriangle className="size-3 shrink-0" />
          Over {fmt(Math.abs(sim.remaining))}
        </span>
      ) : (
        `+${fmt(sim.remaining)}`
      )}
    </td>
  );
}

function BudgetBarCell({ sim }: { sim: SimulateResult }) {
  if (sim.utilization === null) {
    return <td className="px-2.5 py-2.5 text-right text-muted-foreground">–</td>;
  }
  const pct = sim.utilization;
  const near = !sim.overBudget && pct >= 85;
  return (
    <td className="px-2.5 py-2.5">
      <div className="ml-auto flex max-w-[96px] flex-col items-end gap-1">
        <span className={cn("tabular-nums font-medium", sim.overBudget ? "text-owes" : "text-foreground")}>{pct}%</span>
        <div
          className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuenow={Math.min(pct, 100)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Budget used percentage"
        >
          <div
            className={cn("h-full rounded-full", sim.overBudget ? "bg-owes" : near ? "bg-amber-500" : "bg-primary")}
            style={{ width: `${Math.min(pct, 100)}%` }}
          />
        </div>
      </div>
    </td>
  );
}

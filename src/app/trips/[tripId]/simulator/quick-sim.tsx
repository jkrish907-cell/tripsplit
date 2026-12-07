"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, FlaskConical, RotateCcw, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Field, inputLg, NativeSelect } from "@/components/form";
import { MemberAvatar } from "@/components/member-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { todayIn } from "@/lib/dates";
import type { ExpenseWithShares } from "@/lib/expenses/use-expenses";
import {
  formatMoney,
  simulate,
  type ActualExpense,
  type HypoExpense,
  type Transfer,
} from "@/lib/money";
import { computeBaseFingerprint, type Scenario } from "@/lib/simulator/scenarios";
import { useTrip } from "@/lib/trip-context";
import { cn } from "@/lib/utils";
import {
  buildHypoDraft,
  createBlankHypoForm,
  HypoExpenseForm,
  makeHypoId,
  type HypoFormState,
} from "./hypo-expense-form";

export function QuickSim({
  expenses,
  payments,
  scenarios,
  onCreateScenario,
  onSaveScenario,
}: {
  expenses: ExpenseWithShares[];
  payments: Transfer[];
  scenarios: Scenario[];
  onCreateScenario: (input: { name?: string; items: HypoExpense[]; baseFingerprint: string }) => Scenario;
  onSaveScenario: (scenario: Scenario) => Scenario;
}) {
  const { trip, members, me } = useTrip();
  const fmt = (m: number) => formatMoney(m, trip.base_currency);

  const today = todayIn(trip.time_zone);
  const defaultDate = today < trip.start_date ? trip.start_date : today > trip.end_date ? trip.end_date : today;

  const [formState, setFormState] = useState<HypoFormState>(() => createBlankHypoForm(defaultDate));
  const [targetScenarioId, setTargetScenarioId] = useState<string>("__new__");
  const [newScenarioName, setNewScenarioName] = useState("");

  const draft = useMemo(() => buildHypoDraft(formState, members, trip), [formState, members, trip]);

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

  const sim = useMemo(
    () =>
      simulate({
        memberIds: members.map((m) => m.id),
        actual: actualExpenses,
        payments,
        items: [draft.item],
        settings: {},
        tripBudget: trip.budget_paise,
        range: { start: trip.start_date, end: trip.end_date },
        today,
      }),
    [members, actualExpenses, payments, draft.item, trip.budget_paise, trip.start_date, trip.end_date, today],
  );

  const draftResolved = sim.resolvedItems[0];
  const draftError = sim.itemErrors[draft.item.id] ?? null;
  const isDraftValid = draft.amountMinor > 0 && !draftError && (draftResolved?.total ?? 0) > 0;
  const shareOf = (id: string) => draftResolved?.shares.find((s) => s.memberId === id)?.amount ?? 0;

  function discard() {
    setFormState(createBlankHypoForm(defaultDate));
    setNewScenarioName("");
    toast.success("Hypothetical draft discarded");
  }

  function addToScenario() {
    if (!isDraftValid) {
      toast.error(draftError ?? "Enter a valid amount and participants first.");
      return;
    }
    const itemToSave: HypoExpense = {
      ...draft.item,
      id: makeHypoId(),
      participants: [...draft.item.participants],
      exact: draft.item.exact ? { ...draft.item.exact } : undefined,
      weights: draft.item.weights ? { ...draft.item.weights } : undefined,
    };
    const fingerprint = computeBaseFingerprint(expenses);

    if (targetScenarioId === "__new__" || !scenarios.some((s) => s.id === targetScenarioId)) {
      const created = onCreateScenario({
        name: newScenarioName.trim() || `${itemToSave.title} what-if`,
        items: [itemToSave],
        baseFingerprint: fingerprint,
      });
      setTargetScenarioId(created.id);
      setNewScenarioName("");
      toast.success(`Saved hypothetical item to "${created.name}"`);
    } else {
      const target = scenarios.find((s) => s.id === targetScenarioId)!;
      onSaveScenario({
        ...target,
        items: [...target.items, itemToSave],
        baseFingerprint: fingerprint,
      });
      toast.success(`Added hypothetical item to "${target.name}"`);
    }
  }

  const budgetPct = sim.utilization ?? 0;
  const nearBudget = sim.budget !== null && !sim.overBudget && budgetPct >= 85;

  return (
    <div className="grid grid-cols-1 gap-5">
      <section className="rounded-xl border bg-card p-4">
        <HypoExpenseForm state={formState} onChange={setFormState} idPrefix="quick" />
      </section>

      <section className="grid gap-4 rounded-xl border border-dashed border-amber-500/50 bg-card p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-medium">Hypothetical impact</h2>
          <Badge variant="outline" className="border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300">
            HYPOTHETICAL
          </Badge>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl border bg-muted/30 px-2 py-2.5">
            <p className="text-[11px] text-muted-foreground">This what-if</p>
            <p className="truncate text-sm font-semibold tabular-nums">{fmt(sim.hypothetical)}</p>
          </div>
          <div className="rounded-xl border bg-muted/30 px-2 py-2.5">
            <p className="text-[11px] text-muted-foreground">Current trip</p>
            <p className="truncate text-sm font-semibold tabular-nums">{fmt(sim.currentTotal)}</p>
          </div>
          <div className="rounded-xl border bg-muted/30 px-2 py-2.5">
            <p className="text-[11px] text-muted-foreground">Projected</p>
            <p className="truncate text-sm font-semibold tabular-nums">{fmt(sim.projectedTotal)}</p>
          </div>
        </div>

        {sim.budget !== null && sim.budget > 0 ? (
          <div className="rounded-xl border bg-muted/20 p-3">
            <div className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-1.5 font-medium">
                <Wallet className="size-4 text-muted-foreground" /> Projected budget
              </span>
              <span className="tabular-nums text-muted-foreground">
                {fmt(sim.projectedTotal)} of {fmt(sim.budget)}
              </span>
            </div>
            <div
              className="mt-2 h-2.5 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-valuenow={Math.min(budgetPct, 100)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Projected budget used"
            >
              <div
                className={cn("h-full rounded-full transition-all", sim.overBudget ? "bg-owes" : nearBudget ? "bg-amber-500" : "bg-primary")}
                style={{ width: `${Math.min(budgetPct, 100)}%` }}
              />
            </div>
            <p className={cn("mt-1.5 flex items-center gap-1.5 text-xs font-medium", sim.overBudget ? "text-owes" : "text-muted-foreground")}>
              {(sim.overBudget || nearBudget) && <AlertTriangle className="size-3.5 shrink-0" />}
              {sim.overBudget
                ? `Over budget by ${fmt(-(sim.remaining ?? 0))} (${budgetPct}% used)`
                : `${budgetPct}% used · ${fmt(sim.remaining ?? 0)} remaining`}
            </p>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            No trip budget set. Set a budget in Trip settings or Scenario Builder to track budget limits.
          </p>
        )}

        {isDraftValid && (
          <div>
            <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">
              Hypothetical share per participant
            </h3>
            <ul className="divide-y rounded-xl border">
              {draft.selectedIds.map((id) => {
                const m = members.find((x) => x.id === id);
                if (!m) return null;
                return (
                  <li key={id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span className="flex min-w-0 items-center gap-2">
                      <MemberAvatar id={m.id} name={m.display_name} className="size-6 text-[10px]" />
                      <span className="truncate font-medium">
                        {m.display_name}
                        {m.id === me.id && <span className="font-normal text-muted-foreground"> (you)</span>}
                      </span>
                    </span>
                    <span className="font-semibold tabular-nums">{fmt(shareOf(id))}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <div className="grid gap-2.5 border-t pt-3">
          <Field label="Add to scenario (saved locally in browser)" htmlFor="quick-target-scenario">
            <NativeSelect
              id="quick-target-scenario"
              value={targetScenarioId}
              onChange={(e) => setTargetScenarioId(e.target.value)}
            >
              <option value="__new__">+ Create new scenario</option>
              {scenarios.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.items.length} {s.items.length === 1 ? "item" : "items"})
                </option>
              ))}
            </NativeSelect>
          </Field>

          {targetScenarioId === "__new__" && (
            <Field label="New scenario name" htmlFor="quick-new-scenario-name">
              <Input
                id="quick-new-scenario-name"
                className={inputLg}
                value={newScenarioName}
                onChange={(e) => setNewScenarioName(e.target.value)}
                maxLength={60}
                placeholder={formState.title.trim() ? `${formState.title.trim()} what-if` : "e.g. Splurge dinner"}
              />
            </Field>
          )}

          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" className="h-11" onClick={discard}>
              <RotateCcw className="size-4" /> Discard
            </Button>
            <Button type="button" className="h-11" disabled={!isDraftValid} onClick={addToScenario}>
              <FlaskConical className="size-4" /> Add to scenario
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}

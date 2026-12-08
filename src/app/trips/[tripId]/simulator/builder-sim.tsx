"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Copy,
  Info,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/empty-state";
import { Field, inputLg, NativeSelect } from "@/components/form";
import { MemberAvatar } from "@/components/member-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { formatDay, todayIn, tripDayNumber } from "@/lib/dates";
import { CATEGORY_ICONS, CATEGORY_LABELS, CATEGORY_STYLES } from "@/lib/expenses/categories";
import type { ExpenseWithShares } from "@/lib/expenses/use-expenses";
import {
  formatMoney,
  simulate,
  toMinor,
  type ActualExpense,
  type HypoExpense,
  type ScenarioSettings,
  type Transfer,
} from "@/lib/money";
import { computeBaseFingerprint, type Scenario } from "@/lib/simulator/scenarios";
import { useTrip } from "@/lib/trip-context";
import { cn } from "@/lib/utils";
import { SimCategoryCompareChart, SimDayStackedChart } from "./charts";
import {
  buildHypoDraft,
  createBlankHypoForm,
  formStateFromHypo,
  hypoFromRealExpense,
  HypoExpenseForm,
  makeHypoId,
  type HypoFormState,
} from "./hypo-expense-form";

function normalizeSettings(budgetInput: string, removedExpenseIds: string[]): ScenarioSettings {
  const parsed = budgetInput.trim() === "" ? null : toMinor(budgetInput);
  const cleanRemoved = [...new Set(removedExpenseIds)].sort();
  return {
    ...(parsed !== null && parsed > 0 ? { budget: parsed } : {}),
    ...(cleanRemoved.length > 0 ? { removedExpenseIds: cleanRemoved } : {}),
  };
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function BuilderSim({
  expenses,
  payments,
  scenarios,
  selectedId,
  onSelectId,
  onCreateScenario,
  onSaveScenario,
  onDuplicateScenario,
  onRemoveScenario,
}: {
  expenses: ExpenseWithShares[];
  payments: Transfer[];
  scenarios: Scenario[];
  selectedId: string | null;
  onSelectId: (id: string | null) => void;
  onCreateScenario: (input: { name?: string; items?: HypoExpense[]; baseFingerprint?: string }) => Scenario;
  onSaveScenario: (scenario: Scenario) => Scenario;
  onDuplicateScenario: (id: string) => Scenario | null;
  onRemoveScenario: (id: string) => void;
}) {
  const { trip } = useTrip();
  const [newName, setNewName] = useState("");
  const [creatingNew, setCreatingNew] = useState(false);

  const active = scenarios.find((s) => s.id === selectedId) ?? scenarios[0] ?? null;

  function createNamed() {
    const created = onCreateScenario({
      name: newName.trim() || `Scenario ${scenarios.length + 1}`,
      items: [],
      baseFingerprint: computeBaseFingerprint(expenses),
    });
    onSelectId(created.id);
    setNewName("");
    setCreatingNew(false);
    toast.success(`Created "${created.name}"`);
  }

  if (!active) {
    return (
      <div className="grid grid-cols-1 gap-4">
        <EmptyState
          icon={Layers}
          title="No hypothetical scenarios yet"
          body="Create a scenario to combine hypothetical items, swap out real expenses, or test a different budget."
          action={
            <div className="grid w-full max-w-xs gap-2">
              <Input
                aria-label="New scenario name"
                className={inputLg}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                maxLength={60}
                placeholder="e.g. Upgrade to heritage stay"
              />
              <Button type="button" onClick={createNamed}>
                <Plus className="size-4" /> Create scenario
              </Button>
            </div>
          }
        />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-5">
      {/* Scenario selector + create */}
      <section className="grid gap-3 rounded-xl border bg-card p-4">
        <div className="flex items-end gap-2">
          <Field label="Scenario" htmlFor="builder-scenario-select" className="flex-1">
            <NativeSelect
              id="builder-scenario-select"
              value={active.id}
              onChange={(e) => onSelectId(e.target.value)}
            >
              {scenarios.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.items.length} {s.items.length === 1 ? "item" : "items"})
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Button type="button" variant="outline" className="h-10 shrink-0" onClick={() => setCreatingNew((v) => !v)}>
            <Plus className="size-4" /> New
          </Button>
        </div>

        {creatingNew && (
          <div className="flex items-center gap-2 rounded-lg border bg-muted/30 p-2">
            <Input
              aria-label="New scenario name"
              className="h-9 flex-1"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              maxLength={60}
              placeholder={`Scenario ${scenarios.length + 1}`}
            />
            <Button type="button" size="sm" onClick={createNamed}>
              Create
            </Button>
          </div>
        )}
      </section>

      <BuilderWorkspace
        key={active.id}
        scenario={active}
        expenses={expenses}
        payments={payments}
        tripStart={trip.start_date}
        tripEnd={trip.end_date}
        onSaveScenario={onSaveScenario}
        onDuplicate={() => {
          const copy = onDuplicateScenario(active.id);
          if (copy) {
            onSelectId(copy.id);
            toast.success(`Duplicated as "${copy.name}"`);
          }
        }}
        onDelete={() => {
          onRemoveScenario(active.id);
          onSelectId(null);
          toast.success(`Deleted "${active.name}"`);
        }}
      />
    </div>
  );
}

function BuilderWorkspace({
  scenario,
  expenses,
  payments,
  tripStart,
  tripEnd,
  onSaveScenario,
  onDuplicate,
  onDelete,
}: {
  scenario: Scenario;
  expenses: ExpenseWithShares[];
  payments: Transfer[];
  tripStart: string;
  tripEnd: string;
  onSaveScenario: (scenario: Scenario) => Scenario;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const { trip, members, me } = useTrip();
  const fmt = (m: number) => formatMoney(m, trip.base_currency);
  const today = todayIn(trip.time_zone);
  const defaultDate = today < tripStart ? tripStart : today > tripEnd ? tripEnd : today;

  const [draftName, setDraftName] = useState(scenario.name);
  const [draftItems, setDraftItems] = useState<HypoExpense[]>(() =>
    scenario.items.map((i) => ({ ...i, participants: [...i.participants] })),
  );
  const [removedIds, setRemovedIds] = useState<string[]>(() => [...(scenario.settings.removedExpenseIds ?? [])]);
  const [budgetInput, setBudgetInput] = useState<string>(() =>
    scenario.settings.budget != null ? String(scenario.settings.budget / 100) : "",
  );

  const [itemSheet, setItemSheet] = useState<{
    mode: "add" | "edit" | "replace";
    state: HypoFormState;
    replacesExpense?: ExpenseWithShares | null;
  } | null>(null);
  const [pickRealOpen, setPickRealOpen] = useState(false);

  const draftSettings = useMemo(() => normalizeSettings(budgetInput, removedIds), [budgetInput, removedIds]);

  const savedNormalizedSettings = useMemo(
    () =>
      normalizeSettings(
        scenario.settings.budget != null ? String(scenario.settings.budget / 100) : "",
        scenario.settings.removedExpenseIds ?? [],
      ),
    [scenario.settings.budget, scenario.settings.removedExpenseIds],
  );

  const isDirty = useMemo(() => {
    const cleanName = draftName.trim() || scenario.name;
    return (
      cleanName !== scenario.name ||
      !sameJson(draftItems, scenario.items) ||
      !sameJson(draftSettings, savedNormalizedSettings)
    );
  }, [draftName, scenario.name, draftItems, scenario.items, draftSettings, savedNormalizedSettings]);

  const currentFingerprint = useMemo(() => computeBaseFingerprint(expenses), [expenses]);
  const staleBaseline = scenario.baseFingerprint !== currentFingerprint;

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
        items: draftItems,
        settings: draftSettings,
        tripBudget: trip.budget_paise,
        range: { start: tripStart, end: tripEnd },
        today,
      }),
    [members, actualExpenses, payments, draftItems, draftSettings, trip.budget_paise, tripStart, tripEnd, today],
  );

  const replacedMap = useMemo(() => {
    const map = new Map<string, HypoExpense>();
    for (const item of draftItems) {
      if (item.replacesExpenseId) map.set(item.replacesExpenseId, item);
    }
    return map;
  }, [draftItems]);

  const nameOf = (id: string) => (id === me.id ? "You" : (members.find((m) => m.id === id)?.display_name ?? "Someone"));
  const realNameOf = (id: string) => members.find((m) => m.id === id)?.display_name ?? "?";

  function saveAll() {
    const cleanName = draftName.trim() || scenario.name;
    setDraftName(cleanName);
    onSaveScenario({
      ...scenario,
      name: cleanName,
      items: draftItems,
      settings: draftSettings,
      baseFingerprint: currentFingerprint,
    });
    toast.success(`Saved "${cleanName}"`);
  }

  function openAdd() {
    setItemSheet({
      mode: "add",
      state: createBlankHypoForm(defaultDate),
      replacesExpense: null,
    });
  }

  function openEdit(item: HypoExpense) {
    const rep = item.replacesExpenseId ? expenses.find((e) => e.id === item.replacesExpenseId) ?? null : null;
    setItemSheet({
      mode: "edit",
      state: formStateFromHypo(item),
      replacesExpense: rep,
    });
  }

  function openReplace(exp: ExpenseWithShares) {
    setPickRealOpen(false);
    const existing = replacedMap.get(exp.id);
    if (existing) {
      openEdit(existing);
      return;
    }
    setItemSheet({
      mode: "replace",
      state: formStateFromHypo(hypoFromRealExpense(exp)),
      replacesExpense: exp,
    });
  }

  function duplicateItem(item: HypoExpense) {
    const idx = draftItems.findIndex((x) => x.id === item.id);
    const copy: HypoExpense = {
      ...item,
      id: makeHypoId(),
      title: `${item.title} (copy)`,
      participants: [...item.participants],
      exact: item.exact ? { ...item.exact } : undefined,
      weights: item.weights ? { ...item.weights } : undefined,
      replacesExpenseId: null, // avoid replacing the same real expense twice
    };
    const next = [...draftItems];
    next.splice(idx + 1, 0, copy);
    setDraftItems(next);
  }

  function removeItem(id: string) {
    setDraftItems((prev) => prev.filter((x) => x.id !== id));
  }

  function toggleSkipReal(expenseId: string, skip: boolean) {
    setRemovedIds((prev) => (skip ? [...new Set([...prev, expenseId])] : prev.filter((id) => id !== expenseId)));
  }

  function commitSheetItem() {
    if (!itemSheet) return;
    const built = buildHypoDraft(itemSheet.state, members, trip);
    if (!built.shares || built.error) {
      toast.error(built.error ?? "Check the hypothetical item details.");
      return;
    }
    const savedItem = built.item;
    if (itemSheet.mode === "edit") {
      setDraftItems((prev) => prev.map((x) => (x.id === savedItem.id ? savedItem : x)));
    } else {
      setDraftItems((prev) => [...prev, savedItem]);
      if (savedItem.replacesExpenseId) {
        setRemovedIds((prev) => prev.filter((id) => id !== savedItem.replacesExpenseId));
      }
    }
    setItemSheet(null);
  }

  const parsedBudgetOverride = budgetInput.trim() === "" ? null : toMinor(budgetInput);
  const budgetInputInvalid = budgetInput.trim() !== "" && (parsedBudgetOverride === null || parsedBudgetOverride <= 0);

  return (
    <div className="grid grid-cols-1 gap-5">
      {/* Scenario name, save status, duplicate/delete */}
      <section className="grid gap-3 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300">
              HYPOTHETICAL
            </Badge>
            {isDirty ? (
              <Badge variant="secondary" className="bg-amber-500/15 text-amber-800 dark:text-amber-200">
                Unsaved changes
              </Badge>
            ) : (
              <span className="text-xs text-muted-foreground">Saved</span>
            )}
          </div>
          <div className="flex items-center gap-1">
            <Button type="button" variant="ghost" size="icon-sm" aria-label="Duplicate scenario" onClick={onDuplicate}>
              <Copy className="size-4" />
            </Button>
            <Button type="button" variant="ghost" size="icon-sm" aria-label="Delete scenario" className="text-destructive" onClick={onDelete}>
              <Trash2 className="size-4" />
            </Button>
          </div>
        </div>

        <Field label="Scenario name" htmlFor="builder-scenario-name">
          <Input
            id="builder-scenario-name"
            className={inputLg}
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            maxLength={60}
          />
        </Field>

        <Field
          label="Scenario budget override (optional)"
          htmlFor="builder-budget-override"
          error={budgetInputInvalid ? "Enter a positive amount, or leave blank for trip default." : null}
          hint={trip.budget_paise ? `Trip default: ${fmt(trip.budget_paise)}` : "Trip has no budget set"}
        >
          <div className="flex items-center gap-2">
            <Input
              id="builder-budget-override"
              inputMode="decimal"
              className={cn(inputLg, "tabular-nums")}
              value={budgetInput}
              onChange={(e) => setBudgetInput(e.target.value)}
              placeholder={trip.budget_paise ? String(trip.budget_paise / 100) : "No budget limit"}
            />
            {budgetInput && (
              <Button type="button" variant="outline" size="sm" onClick={() => setBudgetInput("")}>
                Reset
              </Button>
            )}
          </div>
        </Field>

        {staleBaseline && (
          <p className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300">
            <Info className="size-3.5 shrink-0" /> Real trip expenses changed since this scenario was saved.
          </p>
        )}

        <Button type="button" className="h-11 w-full" disabled={!isDirty} onClick={saveAll}>
          <Save className="size-4" /> {isDirty ? "Save scenario" : "Saved"}
        </Button>
      </section>

      {/* Hypothetical items + Modify / Skip real expenses */}
      <section className="grid gap-3 rounded-xl border bg-card p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-medium">What-if changes</h2>
          <span className="text-xs text-muted-foreground">
            {draftItems.length} {draftItems.length === 1 ? "item" : "items"}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="outline" className="h-10" onClick={openAdd}>
            <Plus className="size-4" /> Add item
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-10"
            disabled={expenses.length === 0}
            onClick={() => setPickRealOpen(true)}
          >
            <RefreshCw className="size-4" /> Modify real
          </Button>
        </div>

        {draftItems.length === 0 ? (
          <p className="rounded-xl border border-dashed px-4 py-6 text-center text-xs text-muted-foreground">
            No hypothetical items yet. Add one above or modify a real expense.
          </p>
        ) : (
          <ul className="divide-y rounded-xl border">
            {draftItems.map((item) => {
              const Icon = CATEGORY_ICONS[item.category];
              const resolved = sim.resolvedItems.find((r) => r.id === item.id);
              const err = sim.itemErrors[item.id];
              const rep = item.replacesExpenseId ? expenses.find((e) => e.id === item.replacesExpenseId) : null;
              return (
                <li key={item.id} className="grid gap-2 px-3 py-3">
                  <div className="flex items-start gap-2.5">
                    <span className={cn("mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg", CATEGORY_STYLES[item.category])}>
                      <Icon className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{item.title}</p>
                      <p className="text-xs text-muted-foreground">
                        Day {tripDayNumber(item.day, tripStart)} · {item.participants.length} {item.participants.length === 1 ? "person" : "people"}
                        {item.paidBy ? ` · paid by ${nameOf(item.paidBy)}` : " · no payer"}
                      </p>
                      {rep && (
                        <p className="mt-0.5 flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-300">
                          <RefreshCw className="size-3 shrink-0" /> Replaces {rep.title} ({fmt(rep.amount_paise)})
                        </p>
                      )}
                      {err && <p className="mt-0.5 text-[11px] text-owes">{err}</p>}
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-semibold tabular-nums">{err ? "–" : fmt(resolved?.total ?? 0)}</p>
                      {item.amountMode === "perPerson" && !err && (
                        <p className="text-[11px] text-muted-foreground tabular-nums">{fmt(item.amount)}/ea</p>
                      )}
                    </div>
                  </div>
                  <div className="flex justify-end gap-1">
                    <Button type="button" variant="ghost" size="xs" onClick={() => openEdit(item)}>
                      <Pencil className="size-3" /> Edit
                    </Button>
                    <Button type="button" variant="ghost" size="xs" onClick={() => duplicateItem(item)}>
                      <Copy className="size-3" /> Duplicate
                    </Button>
                    <Button type="button" variant="ghost" size="xs" className="text-destructive" onClick={() => removeItem(item.id)}>
                      <Trash2 className="size-3" /> Remove
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {expenses.length > 0 && (
          <details className="rounded-xl border bg-muted/20 px-3 py-2 text-sm">
            <summary className="cursor-pointer py-1 font-medium">
              Skip real expenses ({removedIds.length} skipped)
            </summary>
            <ul className="mt-2 divide-y border-t">
              {expenses.map((e) => {
                const replacedBy = replacedMap.get(e.id);
                const skipped = removedIds.includes(e.id);
                return (
                  <li key={e.id} className="flex items-center gap-2.5 py-2">
                    <Checkbox
                      id={`skip-${e.id}`}
                      aria-labelledby={`skip-label-${e.id}`}
                      checked={skipped || !!replacedBy}
                      disabled={!!replacedBy}
                      onCheckedChange={(v) => toggleSkipReal(e.id, !!v)}
                    />
                    <label id={`skip-label-${e.id}`} htmlFor={`skip-${e.id}`} className="min-w-0 flex-1 cursor-pointer">
                      <span className="block truncate text-xs font-medium">{e.title}</span>
                      <span className="block text-[11px] text-muted-foreground">
                        {formatDay(e.expense_date)} · {CATEGORY_LABELS[e.category]}
                        {replacedBy && ` · replaced by ${replacedBy.title}`}
                      </span>
                    </label>
                    <span className="text-xs font-medium tabular-nums">{fmt(e.amount_paise)}</span>
                  </li>
                );
              })}
            </ul>
          </details>
        )}
      </section>

      {/* Dashboard from simulate() */}
      <section className="grid gap-4 rounded-xl border border-dashed border-amber-500/50 bg-card p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-medium">Scenario dashboard</h2>
          <Badge variant="outline" className="border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300">
            HYPOTHETICAL
          </Badge>
        </div>

        {/* Summary tiles */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <DashTile label="Spent (real)" value={fmt(sim.spent)} />
          <DashTile label="Planned (real)" value={fmt(sim.planned)} />
          <DashTile label="Hypothetical" value={fmt(sim.hypothetical)} />
          <DashTile
            label="Projected total"
            value={fmt(sim.projectedTotal)}
            hint={
              sim.delta === 0
                ? "Same as current"
                : `${sim.delta > 0 ? "+" : "−"}${fmt(Math.abs(sim.delta))} vs current`
            }
          />
          <DashTile
            label={sim.overBudget ? "Budget deficit" : "Remaining budget"}
            value={sim.remaining === null ? "No budget" : fmt(Math.abs(sim.remaining))}
            tone={sim.overBudget ? "owes" : sim.remaining !== null ? "owed" : undefined}
            hint={sim.utilization !== null ? `${sim.utilization}% of ${fmt(sim.budget!)}` : undefined}
          />
          {sim.removed > 0 && <DashTile label="Skipped / replaced" value={`−${fmt(sim.removed)}`} />}
        </div>

        {sim.overBudget && (
          <p className="flex items-center gap-2 rounded-lg bg-owes/10 px-3 py-2 text-xs font-medium text-owes">
            <AlertTriangle className="size-4 shrink-0" />
            Over budget by {fmt(-(sim.remaining ?? 0))} ({sim.utilization}% used)
          </p>
        )}

        {/* Per-traveller table */}
        <div>
          <h3 className="mb-2 text-sm font-medium">Per traveller</h3>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="pb-2 font-normal">Person</th>
                <th className="pb-2 text-right font-normal">Current</th>
                <th className="pb-2 text-right font-normal">Projected</th>
                <th className="pb-2 text-right font-normal">Extra</th>
              </tr>
            </thead>
            <tbody>
              {sim.perPerson.map((p) => (
                <tr key={p.memberId} className="border-t">
                  <td className="py-2">
                    <span className="flex items-center gap-2">
                      <MemberAvatar id={p.memberId} name={realNameOf(p.memberId)} className="size-6 text-[10px]" />
                      <span className="truncate font-medium">{nameOf(p.memberId)}</span>
                    </span>
                  </td>
                  <td className="py-2 text-right tabular-nums text-muted-foreground">{fmt(p.currentShare)}</td>
                  <td className="py-2 text-right font-medium tabular-nums">{fmt(p.projectedShare)}</td>
                  <td
                    className={cn(
                      "py-2 text-right font-medium tabular-nums",
                      p.extra > 0 ? "text-owes" : p.extra < 0 ? "text-owed" : "text-muted-foreground",
                    )}
                  >
                    {p.extra === 0 ? "–" : `${p.extra > 0 ? "+" : "−"}${fmt(Math.abs(p.extra))}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Stacked day bar chart */}
        {sim.byDay.length > 0 && (
          <div className="border-t pt-3">
            <h3 className="mb-2 text-sm font-medium">Daily spending (actual vs. hypothetical)</h3>
            <SimDayStackedChart data={sim.byDay} startDate={tripStart} fmt={fmt} />
          </div>
        )}

        {/* Category grouped bars */}
        <div className="border-t pt-3">
          <h3 className="mb-2 text-sm font-medium">By category (current vs. projected)</h3>
          <SimCategoryCompareChart data={sim.byCategory} fmt={fmt} />
        </div>

        {/* Projected settlement list */}
        <div className="grid gap-2.5 border-t pt-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-medium">Projected settlement (hypothetical)</h3>
          </div>
          {sim.unpaidCount > 0 && (
            <p className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              <Info className="mt-0.5 size-3.5 shrink-0" />
              <span>
                {sim.unpaidCount} hypothetical {sim.unpaidCount === 1 ? "item" : "items"} ({fmt(sim.unpaidTotal)}){" "}
                {sim.unpaidCount === 1 ? "has" : "have"} no payer yet, so{" "}
                {sim.unpaidCount === 1 ? "it isn't" : "they aren't"} reflected in who-pays-whom below.
              </span>
            </p>
          )}
          {sim.settlement.length === 0 ? (
            <div className="flex items-center gap-2.5 rounded-xl border border-dashed p-3 text-xs text-muted-foreground">
              <CheckCircle2 className="size-4 text-owed" />
              <span>Everyone is settled up in this projected scenario.</span>
            </div>
          ) : (
            <ul className="divide-y rounded-xl border">
              {sim.settlement.map((t) => (
                <li key={`${t.from}>${t.to}`} className="flex items-center gap-2 px-3 py-2.5 text-sm">
                  <MemberAvatar id={t.from} name={realNameOf(t.from)} className="size-6 text-[10px]" />
                  <span className="truncate font-medium">{nameOf(t.from)}</span>
                  <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" aria-label="pays" />
                  <MemberAvatar id={t.to} name={realNameOf(t.to)} className="size-6 text-[10px]" />
                  <span className="min-w-0 flex-1 truncate font-medium">{nameOf(t.to)}</span>
                  <span className="font-semibold tabular-nums">{fmt(t.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Sheet: Add / Edit / Modify real expense */}
      {itemSheet && (
        <Sheet open onOpenChange={(open) => !open && setItemSheet(null)}>
          <SheetContent side="bottom" className="mx-auto max-h-[94dvh] w-full max-w-md gap-0 overflow-y-auto rounded-t-2xl p-0">
            <SheetHeader className="px-5 pt-5 pb-2">
              <SheetTitle>
                {itemSheet.mode === "edit"
                  ? "Edit hypothetical item"
                  : itemSheet.mode === "replace"
                    ? "Modify real expense (hypothetical)"
                    : "Add hypothetical item"}
              </SheetTitle>
              <SheetDescription className="sr-only">
                Configure a hypothetical expense inside this scenario without changing real trip expenses.
              </SheetDescription>
            </SheetHeader>
            <div className="px-5 pb-24">
              <HypoExpenseForm
                state={itemSheet.state}
                onChange={(next) => setItemSheet((cur) => (cur ? { ...cur, state: next } : null))}
                replacesExpense={itemSheet.replacesExpense}
                idPrefix="builder-sheet"
              />
            </div>
            <div className="sticky bottom-0 flex gap-2 border-t bg-popover/95 px-5 py-3 backdrop-blur">
              <Button type="button" variant="outline" className="h-11 flex-1" onClick={() => setItemSheet(null)}>
                Cancel
              </Button>
              <Button type="button" className="h-11 flex-1" onClick={commitSheetItem}>
                {itemSheet.mode === "edit" ? "Update item" : "Add to scenario"}
              </Button>
            </div>
          </SheetContent>
        </Sheet>
      )}

      {/* Sheet: Pick a real expense to modify */}
      {pickRealOpen && (
        <Sheet open onOpenChange={(open) => !open && setPickRealOpen(false)}>
          <SheetContent side="bottom" className="mx-auto max-h-[85dvh] w-full max-w-md gap-0 overflow-y-auto rounded-t-2xl p-0">
            <SheetHeader className="px-5 pt-5 pb-2">
              <SheetTitle>Modify a real expense</SheetTitle>
              <SheetDescription>
                Creates a hypothetical replacement without touching the original expense.
              </SheetDescription>
            </SheetHeader>
            <ul className="divide-y px-5 pb-8">
              {expenses.map((e) => {
                const Icon = CATEGORY_ICONS[e.category];
                const already = replacedMap.get(e.id);
                return (
                  <li key={e.id}>
                    <button
                      type="button"
                      onClick={() => openReplace(e)}
                      className="flex w-full items-center gap-3 py-3 text-left transition-colors hover:bg-muted/40"
                    >
                      <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", CATEGORY_STYLES[e.category])}>
                        <Icon className="size-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{e.title}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatDay(e.expense_date)} · paid by {nameOf(e.paid_by)}
                          {already && " · already modified"}
                        </p>
                      </div>
                      <span className="text-sm font-semibold tabular-nums">{fmt(e.amount_paise)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}

function DashTile({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "owed" | "owes";
}) {
  return (
    <div className="rounded-xl border bg-muted/20 px-3 py-2.5">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className={cn("truncate text-sm font-semibold tabular-nums", tone === "owed" && "text-owed", tone === "owes" && "text-owes")}>
        {value}
      </p>
      {hint && <p className="truncate text-[11px] text-muted-foreground tabular-nums">{hint}</p>}
    </div>
  );
}

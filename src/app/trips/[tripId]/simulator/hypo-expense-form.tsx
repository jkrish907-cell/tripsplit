"use client";

import { useMemo } from "react";
import { Minus, Plus, RefreshCw } from "lucide-react";
import { Field, inputLg, NativeSelect } from "@/components/form";
import { MemberAvatar } from "@/components/member-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { formatDay, tripDayNumber } from "@/lib/dates";
import type { Trip, TripMember } from "@/lib/db/types";
import { CATEGORY_ICONS, CATEGORY_LABELS, CATEGORY_STYLES } from "@/lib/expenses/categories";
import type { ExpenseWithShares } from "@/lib/expenses/use-expenses";
import {
  CATEGORIES,
  defaultParticipants,
  formatMoney,
  ineligibility,
  toMinor,
  tryBuildShares,
  type Category,
  type HypoAmountMode,
  type HypoExpense,
  type Ineligibility,
  type SplitMode,
} from "@/lib/money";
import { presenceOf } from "@/lib/presence";
import { useStops } from "@/lib/route/use-stops";
import { useTrip } from "@/lib/trip-context";
import { cn } from "@/lib/utils";

const SPLIT_MODES: { value: SplitMode; label: string; hint: string }[] = [
  { value: "equal", label: "Equally", hint: "Split evenly; leftover paise go to the first people so it adds up exactly." },
  { value: "exact", label: "Exact amounts", hint: "Type what each person pays. It must add up to the group total." },
  { value: "weights", label: "By shares", hint: "e.g. a couple counts as 2, a child as 0 or 1." },
];

export interface HypoFormState {
  id: string;
  amount: string;
  amountMode: HypoAmountMode;
  category: Category;
  title: string;
  stopId: string;
  date: string;
  paidBy: string;
  mode: SplitMode;
  picked: Set<string> | null;
  exact: Record<string, string>;
  weights: Record<string, number>;
  replacesExpenseId: string | null;
}

export function makeHypoId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `hypo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createBlankHypoForm(defaultDate: string): HypoFormState {
  return {
    id: makeHypoId(),
    amount: "",
    amountMode: "group",
    category: "food",
    title: "",
    stopId: "",
    date: defaultDate,
    paidBy: "",
    mode: "equal",
    picked: null,
    exact: {},
    weights: {},
    replacesExpenseId: null,
  };
}

export function formStateFromHypo(item: HypoExpense): HypoFormState {
  return {
    id: item.id,
    amount: item.amount > 0 ? String(item.amount / 100) : "",
    amountMode: item.amountMode,
    category: item.category,
    title: item.title,
    stopId: item.stopId ?? "",
    date: item.day,
    paidBy: item.paidBy ?? "",
    mode: item.splitMode,
    picked: new Set(item.participants),
    exact: item.exact ? { ...item.exact } : {},
    weights: item.weights ? { ...item.weights } : {},
    replacesExpenseId: item.replacesExpenseId ?? null,
  };
}

export function hypoFromRealExpense(expense: ExpenseWithShares): HypoExpense {
  return {
    id: makeHypoId(),
    title: expense.title,
    category: expense.category,
    day: expense.expense_date,
    stopId: expense.stop_id,
    amountMode: "group",
    amount: expense.amount_paise,
    participants: expense.shares.map((s) => s.member_id),
    splitMode: expense.split_type,
    exact:
      expense.split_type === "exact"
        ? Object.fromEntries(expense.shares.map((s) => [s.member_id, String(s.share_paise / 100)]))
        : undefined,
    weights:
      expense.split_type === "weights"
        ? Object.fromEntries(expense.shares.filter((s) => s.weight != null).map((s) => [s.member_id, s.weight!]))
        : undefined,
    paidBy: expense.paid_by,
    replacesExpenseId: expense.id,
  };
}

export function buildHypoDraft(
  state: HypoFormState,
  members: TripMember[],
  trip: Pick<Trip, "time_zone">,
): {
  item: HypoExpense;
  selectedIds: string[];
  amountMinor: number;
  shares: { memberId: string; amount: number }[] | null;
  error: string | null;
} {
  const presenceList = members.map((m) => presenceOf(m, trip));
  const eligibleIds = defaultParticipants(presenceList, state.date);
  const selected = state.picked ?? new Set(eligibleIds);
  const selectedIds = members.filter((m) => selected.has(m.id)).map((m) => m.id);
  const amountMinor = toMinor(state.amount) ?? 0;

  const item: HypoExpense = {
    id: state.id,
    title: state.title.trim() || CATEGORY_LABELS[state.category],
    category: state.category,
    day: state.date,
    stopId: state.stopId || null,
    amountMode: state.amountMode,
    amount: amountMinor,
    participants: selectedIds,
    splitMode: state.amountMode === "perPerson" ? "equal" : state.mode,
    exact: state.amountMode === "group" && state.mode === "exact" ? { ...state.exact } : undefined,
    weights: state.amountMode === "group" && state.mode === "weights" ? { ...state.weights } : undefined,
    paidBy: state.paidBy || null,
    replacesExpenseId: state.replacesExpenseId,
  };

  if (state.amountMode === "perPerson") {
    if (!(amountMinor > 0)) {
      return { item, selectedIds, amountMinor, shares: null, error: "Enter the amount first." };
    }
    if (selectedIds.length === 0) {
      return { item, selectedIds, amountMinor, shares: null, error: "Pick at least one person to split with." };
    }
    return {
      item,
      selectedIds,
      amountMinor,
      shares: selectedIds.map((memberId) => ({ memberId, amount: amountMinor })),
      error: null,
    };
  }

  const built = tryBuildShares({
    amount: amountMinor,
    mode: state.mode,
    selected: selectedIds,
    exact: state.exact,
    weights: state.weights,
  });
  return { item, selectedIds, amountMinor, shares: built.shares, error: built.error };
}

export function HypoExpenseForm({
  state,
  onChange,
  replacesExpense,
  idPrefix = "hypo",
}: {
  state: HypoFormState;
  onChange: (next: HypoFormState) => void;
  replacesExpense?: ExpenseWithShares | null;
  idPrefix?: string;
}) {
  const { trip, members, me } = useTrip();
  const { stops } = useStops(trip.id);
  const cur = trip.base_currency;
  const fmt = (m: number) => formatMoney(m, cur);
  const currencySymbol = fmt(0).replace(/[\d.,\s]/g, "") || cur;

  const presenceList = useMemo(() => members.map((m) => presenceOf(m, trip)), [members, trip]);
  const eligibleIds = useMemo(() => defaultParticipants(presenceList, state.date), [presenceList, state.date]);
  const selected = useMemo(() => state.picked ?? new Set(eligibleIds), [state.picked, eligibleIds]);

  const draft = useMemo(() => buildHypoDraft(state, members, trip), [state, members, trip]);
  const shareOf = (id: string) => draft.shares?.find((s) => s.memberId === id)?.amount ?? 0;
  const exactRemaining =
    draft.amountMinor - draft.selectedIds.reduce((s, id) => s + (toMinor(state.exact[id] ?? "") ?? 0), 0);

  const why = (m: TripMember): Ineligibility | null => ineligibility(presenceOf(m, trip), state.date);
  const dayN = tripDayNumber(state.date, trip.start_date);

  function toggle(m: TripMember, on: boolean) {
    const next = new Set(selected);
    if (on) next.add(m.id);
    else next.delete(m.id);
    onChange({ ...state, picked: next });
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge variant="outline" className="border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300">
          HYPOTHETICAL
        </Badge>
        {replacesExpense && (
          <span className="flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-300">
            <RefreshCw className="size-3" /> Replaces {replacesExpense.title} ({fmt(replacesExpense.amount_paise)})
          </span>
        )}
      </div>

      {/* Amount + Group / Per person toggle */}
      <div className="grid gap-2">
        <div className="flex items-center gap-2 border-b pb-2 focus-within:border-primary">
          <span className="text-2xl font-medium text-muted-foreground">{currencySymbol}</span>
          <input
            aria-label="Hypothetical amount"
            inputMode="decimal"
            placeholder="0"
            value={state.amount}
            onChange={(e) => onChange({ ...state, amount: e.target.value })}
            className="w-full bg-transparent text-4xl font-semibold tabular-nums outline-none placeholder:text-muted-foreground/40"
          />
        </div>
        <div className="grid grid-cols-2 rounded-lg bg-muted p-0.5 text-xs font-medium" role="radiogroup" aria-label="Amount mode">
          <button
            type="button"
            role="radio"
            aria-checked={state.amountMode === "group"}
            onClick={() => onChange({ ...state, amountMode: "group" })}
            className={cn("rounded-md py-1.5 transition", state.amountMode === "group" ? "bg-background shadow-sm" : "text-muted-foreground")}
          >
            Group total
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={state.amountMode === "perPerson"}
            onClick={() => onChange({ ...state, amountMode: "perPerson" })}
            className={cn("rounded-md py-1.5 transition", state.amountMode === "perPerson" ? "bg-background shadow-sm" : "text-muted-foreground")}
          >
            Per person
          </button>
        </div>
      </div>

      {/* Category chips */}
      <div className="grid grid-cols-6 gap-1.5" role="radiogroup" aria-label="Hypothetical category">
        {CATEGORIES.map((c) => {
          const Icon = CATEGORY_ICONS[c];
          const on = state.category === c;
          return (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange({ ...state, category: c })}
              className={cn(
                "flex flex-col items-center gap-1 rounded-xl p-1.5 text-[10px] font-medium transition outline-none focus-visible:bg-muted",
                on ? "bg-accent text-accent-foreground ring-2 ring-primary" : "opacity-60 hover:opacity-100",
              )}
            >
              <span className={cn("flex size-9 items-center justify-center rounded-lg", CATEGORY_STYLES[c])}>
                <Icon className="size-4.5" />
              </span>
              {CATEGORY_LABELS[c]}
            </button>
          );
        })}
      </div>

      <Field label="What for (hypothetical)" htmlFor={`${idPrefix}-title`}>
        <Input
          id={`${idPrefix}-title`}
          className={inputLg}
          value={state.title}
          onChange={(e) => onChange({ ...state, title: e.target.value })}
          maxLength={80}
          placeholder={`${CATEGORY_LABELS[state.category]} (optional)`}
        />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Date" htmlFor={`${idPrefix}-date`} hint={dayN >= 1 ? `Day ${dayN}` : "Before the trip"}>
          <Input
            id={`${idPrefix}-date`}
            type="date"
            className={inputLg}
            value={state.date}
            onChange={(e) => e.target.value && onChange({ ...state, date: e.target.value })}
          />
        </Field>
        <Field label="Paid by (optional)" htmlFor={`${idPrefix}-payer`}>
          <NativeSelect
            id={`${idPrefix}-payer`}
            value={state.paidBy}
            onChange={(e) => onChange({ ...state, paidBy: e.target.value })}
          >
            <option value="">Not decided</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id === me.id ? `${m.display_name} (you)` : m.display_name}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>

      {stops && stops.length > 0 && (
        <Field label="Linked stop (optional)" htmlFor={`${idPrefix}-stop`}>
          <NativeSelect
            id={`${idPrefix}-stop`}
            value={state.stopId}
            onChange={(e) => onChange({ ...state, stopId: e.target.value })}
          >
            <option value="">Not linked to a stop</option>
            {stops.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}

      {/* Participants & split */}
      <div className="grid gap-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium">Participants</h3>
          <button
            type="button"
            onClick={() => onChange({ ...state, picked: null })}
            className="text-xs font-medium text-primary hover:underline"
          >
            Everyone on Day {dayN >= 1 ? dayN : "1"}
          </button>
        </div>

        {state.amountMode === "group" ? (
          <>
            <div className="grid grid-cols-3 rounded-lg bg-muted p-0.5 text-xs font-medium" role="radiogroup" aria-label="Split type">
              {SPLIT_MODES.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  role="radio"
                  aria-checked={state.mode === s.value}
                  onClick={() => onChange({ ...state, mode: s.value })}
                  className={cn("rounded-md py-1.5 transition", state.mode === s.value ? "bg-background shadow-sm" : "text-muted-foreground")}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">{SPLIT_MODES.find((s) => s.value === state.mode)?.hint}</p>
          </>
        ) : (
          <p className="text-xs text-muted-foreground">
            Each ticked participant pays {draft.amountMinor ? fmt(draft.amountMinor) : "this amount"}.
          </p>
        )}

        <ul className="divide-y rounded-xl border">
          {members.map((m) => {
            const reason = why(m);
            const on = selected.has(m.id);
            const p = presenceOf(m, trip);
            return (
              <li key={m.id} className={cn("flex items-center gap-3 px-3 py-2.5", !on && "bg-muted/30")}>
                <Checkbox
                  id={`${idPrefix}-split-${m.id}`}
                  checked={on}
                  onCheckedChange={(v) => toggle(m, !!v)}
                  aria-label={`Include ${m.display_name}`}
                />
                <MemberAvatar id={m.id} name={m.display_name} className="size-7 text-[10px]" dim={!on} />
                <label htmlFor={`${idPrefix}-split-${m.id}`} className="min-w-0 flex-1 cursor-pointer">
                  <span className="block truncate text-sm font-medium">
                    {m.display_name}
                    {m.id === me.id && <span className="font-normal text-muted-foreground"> (you)</span>}
                  </span>
                  {reason && (
                    <span className="block text-[11px] text-amber-700 dark:text-amber-300">
                      {reason === "not_joined_yet"
                        ? `Joined ${formatDay(p.joinedDay)}, after this date`
                        : `Left ${formatDay(p.leftDay!)}, before this date`}
                    </span>
                  )}
                </label>
                {on && state.amountMode === "group" && state.mode === "exact" && (
                  <Input
                    aria-label={`${m.display_name}'s hypothetical amount`}
                    inputMode="decimal"
                    className="h-8 w-24 text-right tabular-nums"
                    placeholder="0"
                    value={state.exact[m.id] ?? ""}
                    onChange={(e) =>
                      onChange({ ...state, exact: { ...state.exact, [m.id]: e.target.value } })
                    }
                  />
                )}
                {on && state.amountMode === "group" && state.mode === "weights" && (
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-xs"
                      aria-label={`Fewer shares for ${m.display_name}`}
                      onClick={() =>
                        onChange({
                          ...state,
                          weights: { ...state.weights, [m.id]: Math.max(0, (state.weights[m.id] ?? 1) - 1) },
                        })
                      }
                    >
                      <Minus />
                    </Button>
                    <span className="w-5 text-center text-sm tabular-nums">{state.weights[m.id] ?? 1}</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-xs"
                      aria-label={`More shares for ${m.display_name}`}
                      onClick={() =>
                        onChange({
                          ...state,
                          weights: { ...state.weights, [m.id]: Math.min(20, (state.weights[m.id] ?? 1) + 1) },
                        })
                      }
                    >
                      <Plus />
                    </Button>
                  </div>
                )}
                {on && (state.amountMode === "perPerson" || state.mode !== "exact") && (
                  <span className="w-20 text-right text-sm tabular-nums text-muted-foreground">
                    {draft.shares ? fmt(shareOf(m.id)) : "–"}
                  </span>
                )}
              </li>
            );
          })}
        </ul>

        {state.amountMode === "group" && state.mode === "exact" && draft.amountMinor > 0 && (
          <p className={cn("text-right text-xs font-medium tabular-nums", exactRemaining === 0 ? "text-owed" : "text-owes")}>
            {exactRemaining === 0
              ? "Adds up ✓"
              : exactRemaining > 0
                ? `${fmt(exactRemaining)} left to assign`
                : `${fmt(-exactRemaining)} too much`}
          </p>
        )}
        {draft.error && draft.amountMinor > 0 && !(state.amountMode === "group" && state.mode === "exact") && (
          <p className="text-xs text-owes">{draft.error}</p>
        )}
      </div>
    </div>
  );
}

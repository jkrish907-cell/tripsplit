"use client";

import { useMemo, useState } from "react";
import { Lock, Plus, Receipt } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { ErrorMessage, ListSkeleton } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDay, tripDayNumber } from "@/lib/dates";
import { CATEGORY_ICONS, CATEGORY_LABELS, CATEGORY_STYLES } from "@/lib/expenses/categories";
import { useExpenses, type ExpenseWithShares } from "@/lib/expenses/use-expenses";
import { CATEGORIES, formatMoney, type Category } from "@/lib/money";
import { useTrip } from "@/lib/trip-context";
import { cn } from "@/lib/utils";
import { ExpenseSheet } from "./expense-sheet";

export function ExpensesView() {
  const { trip, me, members, isClosed } = useTrip();
  const data = useExpenses(trip.id);
  const [filter, setFilter] = useState<Category | "all">("all");
  const [open, setOpen] = useState<{ expense?: ExpenseWithShares } | null>(null);
  const money = (m: number) => formatMoney(m, trip.base_currency);

  const groups = useMemo(() => {
    const list = (data.expenses ?? []).filter((e) => filter === "all" || e.category === filter);
    const byDay = new Map<string, ExpenseWithShares[]>();
    for (const e of list) byDay.set(e.expense_date, [...(byDay.get(e.expense_date) ?? []), e]);
    return [...byDay.entries()];
  }, [data.expenses, filter]);

  if (data.error && !data.expenses) return <ErrorMessage message={data.error} onRetry={data.refresh} />;
  if (!data.expenses) return <ListSkeleton rows={5} />;

  const all = data.expenses;
  const total = all.reduce((s, e) => s + e.amount_paise, 0);
  const myShare = all.reduce((s, e) => s + (e.shares.find((x) => x.member_id === me.id)?.share_paise ?? 0), 0);
  const iPaid = all.filter((e) => e.paid_by === me.id).reduce((s, e) => s + e.amount_paise, 0);
  const usedCategories = CATEGORIES.filter((c) => all.some((e) => e.category === c));
  const nameOf = (id: string) => (id === me.id ? "You" : (members.find((m) => m.id === id)?.display_name ?? "Someone"));

  return (
    <div>
      <h1 className="mb-3 text-xl font-semibold tracking-tight">Expenses</h1>
      <section className="mb-4 grid grid-cols-3 divide-x rounded-xl border bg-card py-3 text-center">
        <Stat label="Trip total" value={money(total)} />
        <Stat label="Your share" value={money(myShare)} />
        <Stat label="You paid" value={money(iPaid)} />
      </section>

      {usedCategories.length > 1 && (
        <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]" role="group" aria-label="Filter by category">
          {(["all", ...usedCategories] as const).map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={filter === c}
              onClick={() => setFilter(c)}
              className={cn(
                "shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                filter === c ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted",
              )}
            >
              {c === "all" ? "All" : CATEGORY_LABELS[c]}
            </button>
          ))}
        </div>
      )}

      {all.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title="No expenses yet"
          body={
            isClosed
              ? "This trip was closed without any expenses."
              : "Add the first cost: a hotel booking, dinner, a cab. Pick who shares it and TripSplit does the maths."
          }
          action={
            !isClosed && (
              <Button onClick={() => setOpen({})}>
                <Plus /> Add expense
              </Button>
            )
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-5">
          {groups.map(([day, list]) => {
            const n = tripDayNumber(day, trip.start_date);
            return (
              <section key={day}>
                <h2 className="mb-1.5 flex items-baseline justify-between px-1 text-xs font-medium text-muted-foreground">
                  <span>
                    {n >= 1 ? `Day ${n} · ` : n < 1 ? "Before the trip · " : ""}
                    {formatDay(day)}
                  </span>
                  <span>{money(list.reduce((s, e) => s + e.amount_paise, 0))}</span>
                </h2>
                <ul className="divide-y rounded-xl border bg-card">
                  {list.map((e) => (
                    <ExpenseRow key={e.id} expense={e} meId={me.id} payer={nameOf(e.paid_by)} money={money} onOpen={() => setOpen({ expense: e })} />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      {isClosed ? (
        <p className="mt-6 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
          <Lock className="size-3" /> Trip closed: expenses are read-only.
        </p>
      ) : all.length > 0 ? (
        <Button
          onClick={() => setOpen({})}
          className="fixed right-4 bottom-20 z-40 h-14 rounded-full px-5 text-base shadow-lg sm:right-[calc(50%-14rem+1rem)]"
          aria-label="Add expense"
        >
          <Plus className="size-5" /> Add expense
        </Button>
      ) : null}

      {open && <ExpenseSheet expense={open.expense} onClose={() => setOpen(null)} save={data.save} remove={data.remove} />}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 px-2">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="truncate text-sm font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function ExpenseRow({
  expense: e,
  meId,
  payer,
  money,
  onOpen,
}: {
  expense: ExpenseWithShares;
  meId: string;
  payer: string;
  money: (m: number) => string;
  onOpen: () => void;
}) {
  const Icon = CATEGORY_ICONS[e.category];
  const mine = e.shares.find((s) => s.member_id === meId)?.share_paise ?? 0;
  const iPaid = e.paid_by === meId;
  const lent = iPaid ? e.amount_paise - mine : 0;

  return (
    <li>
      <button type="button" onClick={onOpen} className="flex w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-muted/50">
        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", CATEGORY_STYLES[e.category])}>
          <Icon className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate font-medium">{e.title}</span>
            {e.is_fixed_cost && (
              <Badge variant="outline" className="shrink-0 text-[10px]">
                Fixed
              </Badge>
            )}
          </span>
          <span className="block truncate text-xs text-muted-foreground">
            {payer} paid · {e.shares.length === 1 ? "1 person" : `${e.shares.length} people`}
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className="block font-semibold tabular-nums">{money(e.amount_paise)}</span>
          <span
            className={cn(
              "block text-xs tabular-nums",
              iPaid && lent > 0 ? "text-owed" : mine > 0 && !iPaid ? "text-owes" : "text-muted-foreground",
            )}
          >
            {iPaid ? (lent > 0 ? `you lent ${money(lent)}` : "just you") : mine > 0 ? `you owe ${money(mine)}` : "not involved"}
          </span>
        </span>
      </button>
    </li>
  );
}

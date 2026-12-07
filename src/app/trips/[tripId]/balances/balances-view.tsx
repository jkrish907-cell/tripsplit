"use client";

import { useState } from "react";
import { AlertTriangle, Scale, Wallet } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { NativeSelect } from "@/components/form";
import { MemberAvatar } from "@/components/member-avatar";
import { SettlementList } from "@/components/money/settlement-list";
import { ErrorMessage, ListSkeleton } from "@/components/states";
import { daysBetween, formatMoney } from "@/lib/money";
import { formatDay, todayIn, tripDayNumber } from "@/lib/dates";
import { useTripMoney } from "@/lib/expenses/use-trip-money";
import { useTrip } from "@/lib/trip-context";
import { cn } from "@/lib/utils";

export function BalancesView() {
  const { trip, me, members, isClosed } = useTrip();
  const [asOf, setAsOf] = useState<string>("");
  const money = useTripMoney(asOf || undefined);
  const fmt = (m: number) => formatMoney(m, trip.base_currency);

  if (money.error && !money.expenses) return <ErrorMessage message={money.error} onRetry={money.refresh} />;
  if (!money.computed) return <ListSkeleton rows={5} />;
  if (money.computed.error || !money.computed.summary) return <ErrorMessage message={money.computed.error ?? "Couldn't work out balances."} onRetry={money.refresh} />;

  const { summary, payments, rawDebts, expenseCount } = money.computed;
  const mine = summary.perPerson.find((p) => p.memberId === me.id);
  const today = todayIn(trip.time_zone);
  const lastDay = today < trip.end_date ? (today < trip.start_date ? trip.start_date : today) : trip.end_date;
  const dayOptions = daysBetween(trip.start_date, lastDay);
  const rows = [...summary.perPerson].sort((a, b) => b.net - a.net);

  return (
    <div className="grid grid-cols-1 gap-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">Balances</h1>
        <div className="w-40">
          <NativeSelect aria-label="Show balances as of" value={asOf} onChange={(e) => setAsOf(e.target.value)} className="h-9 text-sm">
            <option value="">Right now</option>
            {dayOptions.map((d) => (
              <option key={d} value={d}>
                End of Day {tripDayNumber(d, trip.start_date)} · {formatDay(d)}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>

      {mine && (
        <section
          className={cn(
            "rounded-2xl p-5",
            mine.net > 0 ? "bg-owed/10" : mine.net < 0 ? "bg-owes/10" : "bg-muted",
          )}
        >
          <p className="text-sm text-muted-foreground">{asOf ? `At the end of Day ${tripDayNumber(asOf, trip.start_date)}` : "Right now"}</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight">
            {mine.net > 0 ? (
              <>
                You get back <span className="text-owed tabular-nums">{fmt(mine.net)}</span>
              </>
            ) : mine.net < 0 ? (
              <>
                You owe <span className="text-owes tabular-nums">{fmt(-mine.net)}</span>
              </>
            ) : (
              "You're all square"
            )}
          </p>
          <p className="mt-1 text-sm text-muted-foreground tabular-nums">
            You paid {fmt(mine.paid)} · your share {fmt(mine.consumed)}
          </p>
        </section>
      )}

      {trip.budget_paise && !asOf && <BudgetBar spent={summary.total} budget={trip.budget_paise} fmt={fmt} />}

      {expenseCount === 0 ? (
        <EmptyState icon={Scale} title="Nothing to balance yet" body="Balances appear as soon as someone adds an expense." />
      ) : (
        <>
          <section>
            <h2 className="mb-2 font-medium">Everyone</h2>
            <ul className="divide-y rounded-xl border bg-card">
              {rows.map((b) => {
                const m = members.find((x) => x.id === b.memberId);
                if (!m) return null;
                return (
                  <li key={b.memberId} className="flex items-center gap-3 px-3 py-3">
                    <MemberAvatar id={m.id} name={m.display_name} dim={!!m.left_at} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        {m.display_name}
                        {m.id === me.id && <span className="font-normal text-muted-foreground"> (you)</span>}
                      </p>
                      <p className="truncate text-xs text-muted-foreground tabular-nums">
                        paid {fmt(b.paid)} · share {fmt(b.consumed)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className={cn("font-semibold tabular-nums", b.net > 0 ? "text-owed" : b.net < 0 ? "text-owes" : "text-muted-foreground")}>
                        {b.net === 0 ? "settled" : fmt(Math.abs(b.net))}
                      </p>
                      {b.net !== 0 && <p className="text-[11px] text-muted-foreground">{b.net > 0 ? "gets back" : "owes"}</p>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          <section>
            <h2 className="mb-2 font-medium">{asOf ? "Settle-up at that point" : "Settle up"}</h2>
            <SettlementList
              transfers={summary.settlement}
              payments={payments}
              rawDebtCount={rawDebts.length}
              onRecord={money.recordPayment}
              onDelete={money.deletePayment}
              readOnly={!!asOf}
            />
            {!isClosed && !asOf && (
              <p className="mt-2 text-xs text-muted-foreground">
                You can settle as you go. When the trip ends, the admin closes it for the final summary.
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function BudgetBar({ spent, budget, fmt }: { spent: number; budget: number; fmt: (m: number) => string }) {
  const pct = Math.round((spent / budget) * 100);
  const over = spent > budget;
  const near = !over && pct >= 85;
  return (
    <section className="rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between text-sm">
        <span className="flex items-center gap-1.5 font-medium">
          <Wallet className="size-4 text-muted-foreground" /> Trip budget
        </span>
        <span className="tabular-nums text-muted-foreground">
          {fmt(spent)} of {fmt(budget)}
        </span>
      </div>
      <div
        className="mt-2 h-2.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuenow={Math.min(pct, 100)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Budget used"
      >
        <div className={cn("h-full rounded-full transition-all", over ? "bg-owes" : near ? "bg-amber-500" : "bg-primary")} style={{ width: `${Math.min(pct, 100)}%` }} />
      </div>
      <p className={cn("mt-1.5 flex items-center gap-1 text-xs", over ? "text-owes" : "text-muted-foreground")}>
        {(over || near) && <AlertTriangle className="size-3.5" />}
        {over ? `Over budget by ${fmt(spent - budget)} (${pct}%)` : `${pct}% used · ${fmt(budget - spent)} left`}
      </p>
    </section>
  );
}

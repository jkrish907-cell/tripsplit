"use client";

import Link from "next/link";
import { BarChart3, Download, Lock, Printer, Share2 } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/empty-state";
import { SettlementList } from "@/components/money/settlement-list";
import { ErrorMessage, ListSkeleton } from "@/components/states";
import { Button, buttonVariants } from "@/components/ui/button";
import { formatDateRange, formatDay, tripDayNumber } from "@/lib/dates";
import { CATEGORY_LABELS } from "@/lib/expenses/categories";
import { useTripMoney } from "@/lib/expenses/use-trip-money";
import { formatMoney, toCsv } from "@/lib/money";
import { useTrip } from "@/lib/trip-context";
import { cn } from "@/lib/utils";
import { CategoryChart, DayChart, PaidVsShareChart } from "./charts";

export function SummaryView() {
  const { trip, members, me, isAdmin, isClosed } = useTrip();
  const money = useTripMoney();
  const fmt = (m: number) => formatMoney(m, trip.base_currency);

  if (money.error && !money.expenses) return <ErrorMessage message={money.error} onRetry={money.refresh} />;
  if (!money.computed || !money.expenses) return <ListSkeleton rows={6} />;
  if (money.computed.error || !money.computed.summary) return <ErrorMessage message={money.computed.error ?? "Couldn't build the summary."} onRetry={money.refresh} />;

  const { summary, payments, rawDebts, expenseCount } = money.computed;
  const nameOf = (id: string) => members.find((m) => m.id === id)?.display_name ?? "Someone";
  const people = summary.perPerson.filter((p) => p.paid > 0 || p.consumed > 0);
  const days = summary.byDay.length || 1;
  const busiest = summary.byDay.reduce((a, b) => (b.amount > a.amount ? b : a), summary.byDay[0]);

  function shareText() {
    const lines = [
      `${trip.name} (${formatDateRange(trip.start_date, trip.end_date)})`,
      `Total: ${fmt(summary.total)} across ${expenseCount} expenses`,
      "",
      "Who spent what:",
      ...people.map((p) => `• ${nameOf(p.memberId)}: share ${fmt(p.consumed)}, paid ${fmt(p.paid)}`),
      "",
      summary.settlement.length ? "To settle up:" : "Everyone is settled up!",
      ...summary.settlement.map((t) => `• ${nameOf(t.from)} pays ${nameOf(t.to)} ${fmt(t.amount)}`),
      "",
      "Made with TripSplit",
    ];
    return lines.join("\n");
  }

  async function share() {
    const text = shareText();
    if (navigator.share) {
      try {
        await navigator.share({ title: `${trip.name} summary`, text });
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    }
    await navigator.clipboard.writeText(text).then(
      () => toast.success("Summary copied. Paste it in your group chat."),
      () => toast.error("Couldn't copy the summary."),
    );
  }

  function downloadCsv() {
    const header = ["Date", "Day", "Title", "Category", "Amount", "Paid by", ...members.map((m) => `${m.display_name} share`), "Notes"];
    const rows = money.expenses!
      .slice()
      .sort((a, b) => (a.expense_date < b.expense_date ? -1 : 1))
      .map((e) => [
        e.expense_date,
        tripDayNumber(e.expense_date, trip.start_date),
        e.title,
        CATEGORY_LABELS[e.category],
        (e.amount_paise / 100).toFixed(2),
        nameOf(e.paid_by),
        ...members.map((m) => {
          const s = e.shares.find((x) => x.member_id === m.id);
          return s ? (s.share_paise / 100).toFixed(2) : "";
        }),
        e.notes ?? "",
      ]);
    const blob = new Blob(["﻿" + toCsv([header, ...rows])], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${trip.name.replace(/[^\w-]+/g, "_")}_expenses.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="grid grid-cols-1 gap-6">
      <h1 className="text-xl font-semibold tracking-tight">Summary</h1>
      {!isClosed && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-300/60 bg-amber-50 p-3 text-sm dark:border-amber-500/30 dark:bg-amber-950/30">
          <BarChart3 className="mt-0.5 size-4 shrink-0 text-amber-600" />
          <div className="flex-1">
            <p className="font-medium">Live preview</p>
            <p className="text-xs text-muted-foreground">The trip is still open, so numbers can change. When it&apos;s over, the admin closes it to lock the final summary.</p>
            {isAdmin && (
              <Link href={`/trips/${trip.id}/members#settings`} className={buttonVariants({ size: "sm", className: "mt-2" })}>
                <Lock /> Close trip &amp; settle up
              </Link>
            )}
          </div>
        </div>
      )}

      {expenseCount === 0 ? (
        <EmptyState icon={BarChart3} title="No spending to summarise" body="Charts and the settlement plan appear once expenses are added." />
      ) : (
        <>
          <section>
            <p className="text-sm text-muted-foreground">{isClosed ? "Final total" : "Total so far"}</p>
            <p className="text-4xl font-semibold tracking-tight tabular-nums">{fmt(summary.total)}</p>
            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              <Tile label="Expenses" value={String(expenseCount)} />
              <Tile label="Per day" value={fmt(Math.round(summary.total / days))} />
              <Tile label="Busiest day" value={busiest && busiest.amount > 0 ? `Day ${tripDayNumber(busiest.day, trip.start_date)}` : "–"} />
            </div>
          </section>

          <Card title="Per person" subtitle="Share = what each person actually consumed. Net includes payments already made.">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="pb-2 font-normal">Person</th>
                  <th className="pb-2 text-right font-normal">Paid</th>
                  <th className="pb-2 text-right font-normal">Share</th>
                  <th className="pb-2 text-right font-normal">Net</th>
                </tr>
              </thead>
              <tbody>
                {summary.perPerson.map((p) => (
                  <tr key={p.memberId} className="border-t">
                    <td className="py-2 font-medium">
                      {nameOf(p.memberId)}
                      {p.memberId === me.id && <span className="font-normal text-muted-foreground"> (you)</span>}
                    </td>
                    <td className="py-2 text-right tabular-nums">{fmt(p.paid)}</td>
                    <td className="py-2 text-right tabular-nums">{fmt(p.consumed)}</td>
                    <td className={cn("py-2 text-right font-medium tabular-nums", p.net > 0 ? "text-owed" : p.net < 0 ? "text-owes" : "text-muted-foreground")}>
                      {p.net === 0 ? "–" : `${p.net > 0 ? "+" : "−"}${fmt(Math.abs(p.net))}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <Card title="Paid vs. share" subtitle="Who put money in vs. how much of the trip they used.">
            <PaidVsShareChart data={people.map((p) => ({ name: nameOf(p.memberId), paid: p.paid, share: p.consumed }))} fmt={fmt} />
          </Card>

          <Card title="By category">
            <CategoryChart data={summary.byCategory} total={summary.total} fmt={fmt} />
          </Card>

          <Card title="Spending per day" subtitle={`${formatDay(summary.byDay[0]?.day ?? trip.start_date)} – ${formatDay(summary.byDay.at(-1)?.day ?? trip.end_date)}`}>
            <DayChart data={summary.byDay} startDate={trip.start_date} fmt={fmt} />
          </Card>

          <section>
            <h2 className="mb-1 font-medium">Settlement plan</h2>
            <p className="mb-3 text-xs text-muted-foreground">The fewest payments that square everyone up. Circular debts cancel out.</p>
            <SettlementList transfers={summary.settlement} payments={payments} rawDebtCount={rawDebts.length} onRecord={money.recordPayment} onDelete={money.deletePayment} />
          </section>

          <section className="grid grid-cols-3 gap-2 print:hidden">
            <Button variant="outline" className="h-11" onClick={share}>
              <Share2 /> Share
            </Button>
            <Button variant="outline" className="h-11" onClick={downloadCsv}>
              <Download /> CSV
            </Button>
            <Button variant="outline" className="h-11" onClick={() => window.print()}>
              <Printer /> PDF
            </Button>
          </section>
        </>
      )}
    </div>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border bg-card px-2 py-2.5">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="truncate text-sm font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function Card({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-4">
      <h2 className="font-medium">{title}</h2>
      {subtitle && <p className="mb-3 text-xs text-muted-foreground">{subtitle}</p>}
      {!subtitle && <div className="mb-3" />}
      {children}
    </section>
  );
}

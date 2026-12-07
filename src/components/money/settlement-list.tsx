"use client";

import { useState } from "react";
import { ArrowRight, Check, CheckCircle2, Smartphone, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { MemberAvatar } from "@/components/member-avatar";
import { Spinner } from "@/components/states";
import { Button } from "@/components/ui/button";
import type { Settlement } from "@/lib/db/types";
import { friendlyError } from "@/lib/errors";
import { formatMoney, upiLink, type Transfer } from "@/lib/money";
import { useTrip } from "@/lib/trip-context";

/** "Who pays whom" with one-tap UPI and "mark as paid", plus the payment history. */
export function SettlementList({
  transfers,
  payments,
  rawDebtCount,
  onRecord,
  onDelete,
  readOnly = false,
}: {
  transfers: Transfer[];
  payments: Settlement[];
  rawDebtCount: number;
  onRecord: (from: string, to: string, amount: number) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  readOnly?: boolean;
}) {
  const { trip, me, isAdmin, memberById } = useTrip();
  const [busy, setBusy] = useState<string | null>(null);
  const money = (m: number) => formatMoney(m, trip.base_currency);
  const name = (id: string) => (id === me.id ? "You" : (memberById(id)?.display_name ?? "Someone"));
  const realName = (id: string) => memberById(id)?.display_name ?? "?";

  async function record(t: Transfer) {
    const key = `${t.from}>${t.to}`;
    setBusy(key);
    try {
      await onRecord(t.from, t.to, t.amount);
      toast.success(`Recorded: ${name(t.from)} paid ${name(t.to)} ${money(t.amount)}`);
    } catch (e) {
      toast.error(friendlyError(e));
    }
    setBusy(null);
  }

  async function undo(p: Settlement) {
    setBusy(p.id);
    try {
      await onDelete(p.id);
      toast.success("Payment removed");
    } catch (e) {
      toast.error(friendlyError(e));
    }
    setBusy(null);
  }

  return (
    <div className="grid gap-3">
      {transfers.length === 0 ? (
        <div className="flex items-center gap-3 rounded-xl border border-dashed p-4 text-sm">
          <CheckCircle2 className="size-5 text-owed" />
          <span>Everyone is settled up. Nobody owes anything.</span>
        </div>
      ) : (
        <>
          {payments.length === 0 && rawDebtCount > transfers.length && (
            <p className="text-xs text-muted-foreground">
              Simplified from {rawDebtCount} individual debts to {transfers.length} {transfers.length === 1 ? "payment" : "payments"}.
            </p>
          )}
          <ul className="divide-y rounded-xl border bg-card">
            {transfers.map((t) => {
              const to = memberById(t.to);
              const iPay = t.from === me.id;
              const key = `${t.from}>${t.to}`;
              const canMark = !readOnly && (isAdmin || t.from === me.id || t.to === me.id);
              return (
                <li key={key} className="grid gap-2 px-3 py-3">
                  <div className="flex items-center gap-2">
                    <MemberAvatar id={t.from} name={realName(t.from)} className="size-7 text-[10px]" />
                    <span className="truncate text-sm font-medium">{name(t.from)}</span>
                    <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-label="pays" />
                    <MemberAvatar id={t.to} name={realName(t.to)} className="size-7 text-[10px]" />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{name(t.to)}</span>
                    <span className="font-semibold tabular-nums">{money(t.amount)}</span>
                  </div>
                  {!readOnly && (canMark || (iPay && to?.upi_id)) && (
                    <div className="flex justify-end gap-2">
                      {iPay && to?.upi_id && trip.base_currency === "INR" && (
                        <a
                          href={upiLink(to.upi_id, to.display_name, t.amount, `TripSplit: ${trip.name}`)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium hover:bg-muted"
                        >
                          <Smartphone className="size-3.5" /> Pay via UPI
                        </a>
                      )}
                      {canMark && (
                        <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => record(t)}>
                          {busy === key ? <Spinner /> : <Check />} Mark as paid
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {payments.length > 0 && (
        <details className="rounded-xl border bg-card px-3 py-2 text-sm">
          <summary className="cursor-pointer py-1 font-medium">Payments made ({payments.length})</summary>
          <ul className="mt-1 divide-y">
            {payments.map((p) => (
              <li key={p.id} className="flex items-center gap-2 py-2">
                <span className="min-w-0 flex-1 truncate">
                  {name(p.from_member)} paid {name(p.to_member)}
                </span>
                <span className="tabular-nums">{money(p.amount_paise)}</span>
                {!readOnly && (isAdmin || p.created_by === me.user_id) && (
                  <Button variant="ghost" size="icon-sm" aria-label="Remove this payment" disabled={busy !== null} onClick={() => undo(p)}>
                    {busy === p.id ? <Spinner /> : <Undo2 />}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

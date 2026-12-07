"use client";

import { useCallback, useMemo } from "react";
import { toDay } from "@/lib/dates";
import { friendlyError } from "@/lib/errors";
import { pairwiseDebts, summarizeTrip, type ExpenseForSummary, type TripSummary } from "@/lib/money";
import { getSupabase } from "@/lib/supabase/client";
import { useTrip } from "@/lib/trip-context";
import { useExpenses } from "./use-expenses";

/**
 * Live money picture for the trip: balances, summary and settlement plan, all from
 * the deterministic functions in src/lib/money. `asOfDay` limits it to expenses and
 * payments up to that day ("balances at any point in the trip").
 */
export function useTripMoney(asOfDay?: string) {
  const { trip, members, me } = useTrip();
  const data = useExpenses(trip.id);

  const computed = useMemo(() => {
    if (!data.expenses) return null;
    const expenses: ExpenseForSummary[] = data.expenses
      .filter((e) => !asOfDay || e.expense_date <= asOfDay)
      .map((e) => ({
        id: e.id,
        paidBy: e.paid_by,
        amount: e.amount_paise,
        category: e.category,
        day: e.expense_date,
        shares: e.shares.map((s) => ({ memberId: s.member_id, amount: s.share_paise })),
      }));
    const payments = data.settlements.filter((s) => !asOfDay || toDay(s.created_at, trip.time_zone) <= asOfDay);
    try {
      const summary: TripSummary = summarizeTrip(
        members.map((m) => m.id),
        expenses,
        payments.map((p) => ({ from: p.from_member, to: p.to_member, amount: p.amount_paise })),
        { start: trip.start_date, end: asOfDay && asOfDay < trip.end_date ? asOfDay : trip.end_date },
      );
      return { summary, payments, rawDebts: pairwiseDebts(expenses), expenseCount: expenses.length, error: null };
    } catch (e) {
      return { summary: null, payments, rawDebts: [], expenseCount: expenses.length, error: friendlyError(e) };
    }
  }, [data.expenses, data.settlements, members, trip, asOfDay]);

  const recordPayment = useCallback(
    async (from: string, to: string, amount: number) => {
      const { error } = await getSupabase()
        .from("settlements")
        .insert({ trip_id: trip.id, from_member: from, to_member: to, amount_paise: amount, created_by: me.user_id });
      await data.refresh();
      if (error) throw error;
    },
    [trip.id, me.user_id, data],
  );

  const deletePayment = useCallback(
    async (id: string) => {
      const { data: rows, error } = await getSupabase().from("settlements").delete().eq("id", id).select("id");
      await data.refresh();
      if (error) throw error;
      if (!rows?.length) throw new Error("Only the person who recorded this payment or an admin can remove it.");
    },
    [data],
  );

  return { ...data, computed, recordPayment, deletePayment };
}

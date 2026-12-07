"use client";

import { useCallback, useEffect, useState } from "react";
import type { Expense, ExpenseShare, SaveExpenseArgs, Settlement } from "@/lib/db/types";
import { friendlyError } from "@/lib/errors";
import { useTripChanges } from "@/lib/realtime";
import { getSupabase } from "@/lib/supabase/client";

export interface ExpenseWithShares extends Expense {
  shares: ExpenseShare[];
}

/**
 * All expenses (with their shares) and settlement payments for a trip, kept live.
 * Used by the Expenses, Balances and Summary tabs.
 */
export function useExpenses(tripId: string) {
  const [expenses, setExpenses] = useState<ExpenseWithShares[] | null>(null);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const supabase = getSupabase();
    const [e, s, p] = await Promise.all([
      supabase.from("expenses").select("*").eq("trip_id", tripId).order("expense_date", { ascending: false }).order("created_at", { ascending: false }),
      supabase.from("expense_shares").select("*").eq("trip_id", tripId),
      supabase.from("settlements").select("*").eq("trip_id", tripId).order("created_at"),
    ]);
    const err = e.error ?? s.error ?? p.error;
    if (err) {
      setError(friendlyError(err));
      return;
    }
    const byExpense = new Map<string, ExpenseShare[]>();
    for (const share of (s.data ?? []) as ExpenseShare[]) {
      const list = byExpense.get(share.expense_id) ?? [];
      list.push(share);
      byExpense.set(share.expense_id, list);
    }
    setError(null);
    setExpenses(((e.data ?? []) as Expense[]).map((x) => ({ ...x, shares: byExpense.get(x.id) ?? [] })));
    setSettlements((p.data ?? []) as Settlement[]);
  }, [tripId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch from Supabase (external system)
    void refresh();
  }, [refresh]);

  useTripChanges(tripId, ["expenses", "expense_shares", "settlements"], refresh);

  const save = useCallback(
    async (args: SaveExpenseArgs) => {
      const { data, error } = await getSupabase().rpc("save_expense", args);
      await refresh();
      if (error) throw error;
      return data as Expense;
    },
    [refresh],
  );

  const remove = useCallback(
    async (expense: Expense) => {
      const { data, error } = await getSupabase().from("expenses").delete().eq("id", expense.id).select("id");
      await refresh();
      if (error) throw error;
      if (!data?.length) throw new Error("Only the person who added this expense or an admin can delete it.");
    },
    [refresh],
  );

  return { expenses, settlements, error, refresh, save, remove };
}

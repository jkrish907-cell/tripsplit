import { MoneyError } from "./errors";
import type { Balance, Transfer } from "./balances";

/**
 * Debt simplification: turn net balances into a short list of payments.
 *
 * Only each person's *net* matters, so chains and circles (A→B→C→A) collapse
 * automatically: if everyone's net is 0, no payments are needed.
 *
 * Algorithm (deterministic):
 *  1. Exact matches first: a debtor who owes exactly what a creditor is owed pays them
 *     directly, settling two people with one payment.
 *  2. Greedy: repeatedly the biggest debtor pays the biggest creditor
 *     min(debt, credit). Each step settles at least one person, so there are at most
 *     n − 1 payments. Ties are broken by member id so the output never changes between runs.
 */
export function settle(balances: Pick<Balance, "memberId" | "net">[]): Transfer[] {
  const total = balances.reduce((s, b) => s + b.net, 0);
  if (total !== 0) {
    throw new MoneyError(`Balances don't add up to zero (off by ${total} paise).`);
  }

  const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const creditors = balances
    .filter((b) => b.net > 0)
    .map((b) => ({ id: b.memberId, amt: b.net }))
    .sort(byId);
  const debtors = balances
    .filter((b) => b.net < 0)
    .map((b) => ({ id: b.memberId, amt: -b.net }))
    .sort(byId);

  const transfers: Transfer[] = [];

  // 1. Exact matches.
  for (const d of debtors) {
    const c = creditors.find((c) => c.amt > 0 && c.amt === d.amt);
    if (c) {
      transfers.push({ from: d.id, to: c.id, amount: d.amt });
      c.amt = 0;
      d.amt = 0;
    }
  }

  // 2. Greedy largest-first.
  const biggest = (list: { id: string; amt: number }[]) =>
    list.reduce<{ id: string; amt: number } | null>(
      (best, x) => (x.amt > 0 && (!best || x.amt > best.amt) ? x : best),
      null,
    );
  for (;;) {
    const d = biggest(debtors);
    const c = biggest(creditors);
    if (!d || !c) break;
    const amount = Math.min(d.amt, c.amt);
    transfers.push({ from: d.id, to: c.id, amount });
    d.amt -= amount;
    c.amt -= amount;
  }

  return transfers;
}

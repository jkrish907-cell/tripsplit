import { assertPositiveMinor, MoneyError } from "./errors";
import type { Minor } from "./format";
import type { MemberId, Share } from "./split";

export interface ExpenseForBalance {
  id?: string;
  paidBy: MemberId;
  amount: Minor;
  shares: Share[];
}

/** A settlement payment already made ("Riya paid Aman ₹500"). */
export interface Transfer {
  from: MemberId;
  to: MemberId;
  amount: Minor;
}

export interface Balance {
  memberId: MemberId;
  /** Total this person paid for group expenses. */
  paid: Minor;
  /** Total of this person's shares, i.e. what they actually consumed. */
  consumed: Minor;
  /** paid − consumed, adjusted for settlement payments. > 0: gets money back. < 0: owes. */
  net: Minor;
}

/**
 * Running balance for every member.
 *
 * net = paid − consumed. When the payer is also in the split, their own share is in both
 * `paid` and `consumed`, so it cancels out and is never "owed to themselves".
 * Settlement transfers move money directly: the sender's net goes up, the receiver's down.
 *
 * `memberIds` lists everyone to report (so people with no expenses show as 0). Ids that
 * appear only in expenses are added at the end. Output order is deterministic.
 */
export function computeBalances(
  memberIds: MemberId[],
  expenses: ExpenseForBalance[],
  transfers: Transfer[] = [],
): Balance[] {
  const map = new Map<MemberId, Balance>();
  const row = (id: MemberId) => {
    let b = map.get(id);
    if (!b) {
      b = { memberId: id, paid: 0, consumed: 0, net: 0 };
      map.set(id, b);
    }
    return b;
  };
  memberIds.forEach(row);

  for (const e of expenses) {
    assertPositiveMinor(e.amount, "Expense amount");
    const shareSum = e.shares.reduce((s, x) => s + x.amount, 0);
    if (shareSum !== e.amount) {
      const label = e.id ? `Expense ${e.id}` : "An expense";
      throw new MoneyError(`${label} has shares adding up to ${shareSum}, not ${e.amount}.`);
    }
    row(e.paidBy).paid += e.amount;
    for (const s of e.shares) row(s.memberId).consumed += s.amount;
  }

  for (const b of map.values()) b.net = b.paid - b.consumed;

  for (const t of transfers) {
    assertPositiveMinor(t.amount, "Payment amount");
    if (t.from === t.to) throw new MoneyError("A payment needs two different people.");
    row(t.from).net += t.amount;
    row(t.to).net -= t.amount;
  }

  return [...map.values()];
}

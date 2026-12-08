import { assertMinor, assertPositiveMinor, MoneyError } from "./errors";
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

function addSafeMinor(current: Minor, delta: Minor, context: string): Minor {
  const next = current + delta;
  if (!Number.isSafeInteger(next)) {
    throw new MoneyError(`${context} exceeds the maximum supported precision.`);
  }
  return next;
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
    if (typeof id !== "string" || id === "") {
      throw new MoneyError("Every participant needs a valid member id.");
    }
    let b = map.get(id);
    if (!b) {
      b = { memberId: id, paid: 0, consumed: 0, net: 0 };
      map.set(id, b);
    }
    return b;
  };
  memberIds.forEach(row);

  for (const e of expenses) {
    if (typeof e.paidBy !== "string" || e.paidBy === "") {
      throw new MoneyError("Every expense needs a valid payer.");
    }
    assertPositiveMinor(e.amount, "Expense amount");
    if (!Array.isArray(e.shares) || e.shares.length === 0) {
      throw new MoneyError("Every expense needs at least one share.");
    }

    const seenMembers = new Set<MemberId>();
    let shareSum = 0;
    for (const s of e.shares) {
      if (typeof s.memberId !== "string" || s.memberId === "") {
        throw new MoneyError("Every share needs a valid member id.");
      }
      if (seenMembers.has(s.memberId)) {
        throw new MoneyError("Each person can only appear once in a split.");
      }
      seenMembers.add(s.memberId);
      assertMinor(s.amount, "Share amount");
      if (s.amount < 0) {
        throw new MoneyError("Share amounts can't be negative.");
      }
      shareSum = addSafeMinor(shareSum, s.amount, "Expense share total");
    }

    if (shareSum !== e.amount) {
      const label = e.id ? `Expense ${e.id}` : "An expense";
      throw new MoneyError(`${label} has shares adding up to ${shareSum}, not ${e.amount}.`);
    }

    const payer = row(e.paidBy);
    payer.paid = addSafeMinor(payer.paid, e.amount, "Paid total");
    for (const s of e.shares) {
      const sharer = row(s.memberId);
      sharer.consumed = addSafeMinor(sharer.consumed, s.amount, "Consumed total");
    }
  }

  for (const b of map.values()) {
    const net = b.paid - b.consumed;
    if (!Number.isSafeInteger(net)) {
      throw new MoneyError("Balance exceeds the maximum supported precision.");
    }
    b.net = net;
  }

  for (const t of transfers) {
    if (typeof t.from !== "string" || t.from === "" || typeof t.to !== "string" || t.to === "") {
      throw new MoneyError("Every payment needs two valid members.");
    }
    assertPositiveMinor(t.amount, "Payment amount");
    if (t.from === t.to) throw new MoneyError("A payment needs two different people.");
    const fromRow = row(t.from);
    const toRow = row(t.to);
    fromRow.net = addSafeMinor(fromRow.net, t.amount, "Adjusted balance");
    toRow.net = addSafeMinor(toRow.net, -t.amount, "Adjusted balance");
  }

  return [...map.values()];
}

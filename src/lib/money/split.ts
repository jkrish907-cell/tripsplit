import { assertMinor, assertPositiveMinor, MoneyError } from "./errors";
import type { Minor } from "./format";

export type MemberId = string;

/** One person's part of an expense, in integer paise. */
export interface Share {
  memberId: MemberId;
  amount: Minor;
}

function assertMembers(memberIds: MemberId[]): void {
  if (memberIds.length === 0) throw new MoneyError("Pick at least one person to split with.");
  if (new Set(memberIds).size !== memberIds.length) {
    throw new MoneyError("Each person can only appear once in a split.");
  }
}

/**
 * Split `total` in proportion to `weights` using the largest-remainder method.
 *
 * Every share is floor(total * w / sumW); the paise left over are handed out one at a
 * time to the largest fractional remainders (ties broken by input order). The result
 * always sums to exactly `total` and is deterministic for the same input.
 */
export function splitByWeights(total: Minor, weights: { memberId: MemberId; weight: number }[]): Share[] {
  assertPositiveMinor(total);
  assertMembers(weights.map((w) => w.memberId));
  for (const { weight } of weights) {
    if (!Number.isSafeInteger(weight) || weight < 0) {
      throw new MoneyError("Weights must be whole numbers of zero or more.");
    }
  }
  const sumW = weights.reduce((s, w) => s + w.weight, 0);
  if (sumW === 0) throw new MoneyError("At least one person needs a weight above zero.");

  // BigInt keeps total * weight exact even for very large amounts.
  const T = BigInt(total);
  const S = BigInt(sumW);
  const rows = weights.map(({ memberId, weight }, index) => {
    const numerator = T * BigInt(weight);
    return { memberId, index, base: numerator / S, remainder: numerator % S };
  });

  let leftover = T - rows.reduce((s, r) => s + r.base, BigInt(0));
  const order = [...rows].sort((a, b) =>
    a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1,
  );
  const extra = new Set<number>();
  for (const row of order) {
    if (leftover === BigInt(0)) break;
    extra.add(row.index);
    leftover -= BigInt(1);
  }

  return rows.map((r) => ({
    memberId: r.memberId,
    amount: Number(r.base) + (extra.has(r.index) ? 1 : 0),
  }));
}

/**
 * Split `total` equally. Leftover paise go to the first people in the list, so
 * ₹100 among 3 → ₹33.34, ₹33.33, ₹33.33. Always sums exactly to `total`.
 */
export function splitEqual(total: Minor, memberIds: MemberId[]): Share[] {
  return splitByWeights(
    total,
    memberIds.map((memberId) => ({ memberId, weight: 1 })),
  );
}

/**
 * Validate an exact-amounts split. People with 0 are dropped. Throws a MoneyError
 * describing the gap if the amounts don't add up to `total`.
 */
export function splitExact(total: Minor, amounts: Share[]): Share[] {
  assertPositiveMinor(total);
  assertMembers(amounts.map((a) => a.memberId));
  for (const a of amounts) {
    assertMinor(a.amount, "Each person's amount");
    if (a.amount < 0) throw new MoneyError("Amounts can't be negative.");
  }
  const sum = amounts.reduce((s, a) => s + a.amount, 0);
  if (sum !== total) {
    const gap = total - sum;
    throw new MoneyError(
      gap > 0
        ? `Amounts are ${(gap / 100).toFixed(2)} short of the total.`
        : `Amounts are ${(-gap / 100).toFixed(2)} over the total.`,
    );
  }
  const shares = amounts.filter((a) => a.amount > 0);
  if (shares.length === 0) throw new MoneyError("Pick at least one person to split with.");
  return shares;
}

/** How much of the exact split is still unassigned (negative = over). For live UI counters. */
export function remainingToAssign(total: Minor, amounts: Minor[]): Minor {
  return total - amounts.reduce((s, a) => s + a, 0);
}

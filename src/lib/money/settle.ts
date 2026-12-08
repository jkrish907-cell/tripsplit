import { MoneyError } from "./errors";
import type { Balance, Transfer } from "./balances";

/**
 * Debt simplification: turn net balances into the fewest payments that settle everyone.
 *
 * Only each person's *net* balance matters, so chains and circles (A→B→C→A) cancel
 * automatically.
 *
 * Why zero-sum groups: any set of people whose balances sum to zero can be settled
 * among themselves with (group size − 1) payments, and no fewer (each payment can fully
 * settle at most one more person, except the last which settles two). So if the active
 * (non-zero) members are split into k disjoint zero-sum groups,
 *
 *     payments = active − k,
 *
 * and the minimum number of payments comes from the MAXIMUM number of disjoint zero-sum
 * groups. (This is the well-known "optimal account balancing" problem, e.g. LeetCode 465.)
 *
 * Exact optimizer (≤ EXACT_LIMIT active members), bitmask dynamic programming:
 *   sums[mask] = sum of balances of the members in mask
 *   best[mask] = max over i in mask of best[mask without i]  +  (sums[mask] == 0 ? 1 : 0)
 *   best[0]    = 0
 * best[mask] is the largest number of zero-sum prefixes over all orderings of mask; for the
 * full set that equals the maximum number of disjoint zero-sum groups. last[mask] stores the
 * member appended last, which rebuilds an optimal ordering; cutting it wherever the running
 * total hits zero yields the groups. O(n·2ⁿ) time, O(2ⁿ) memory.
 *
 * Fallback (> EXACT_LIMIT active members): one sorted two-pointer pass over everyone.
 * O(n log n), always settles everyone exactly, at most n − 1 payments, but not guaranteed
 * minimal.
 *
 * Within a group, payments come from a deterministic two-pointer match of debtors and
 * creditors, each sorted largest-first (ties by member id). Output never depends on input order.
 */

/** Largest number of active (non-zero) members solved exactly. 2¹⁶ = 65,536 states. */
export const EXACT_LIMIT = 16;

export interface Party {
  id: string;
  amt: number; // signed net in paise: > 0 is owed money, < 0 owes money
}

export function settle(balances: Pick<Balance, "memberId" | "net">[]): Transfer[] {
  const active = validate(balances);
  if (active.length === 0) return [];
  const groups = active.length <= EXACT_LIMIT ? zeroSumGroups(active) : [active];
  return groups.flatMap(settleGroup);
}

/** Phase A: validation. Returns the non-zero members sorted by id (a copy; input untouched). */
function validate(balances: Pick<Balance, "memberId" | "net">[]): Party[] {
  if (!Array.isArray(balances)) throw new MoneyError("Balances must be a list.");
  const seen = new Set<string>();
  let total = BigInt(0); // BigInt so the zero-sum check is exact even for huge amounts
  for (const b of balances) {
    if (typeof b?.memberId !== "string" || b.memberId === "") {
      throw new MoneyError("Every balance needs a member id.");
    }
    if (seen.has(b.memberId)) {
      throw new MoneyError(`Member ${b.memberId} appears more than once in the balances.`);
    }
    seen.add(b.memberId);
    if (!Number.isSafeInteger(b.net)) {
      throw new MoneyError(`Balance for ${b.memberId} must be a whole number of paise.`);
    }
    total += BigInt(b.net);
  }
  if (total !== BigInt(0)) {
    throw new MoneyError(`Balances don't add up to zero (off by ${total} paise).`);
  }
  return balances
    .filter((b) => b.net !== 0)
    .map((b) => ({ id: b.memberId, amt: b.net }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Phase B: split members into the maximum number of disjoint zero-sum groups.
 * Requires 1 ≤ parties.length ≤ EXACT_LIMIT and a zero total.
 */
export function zeroSumGroups(parties: Party[]): Party[][] {
  const n = parties.length;
  const size = 1 << n;

  // Subset sums. Float64 holds integers exactly up to 2⁵³; if the sum of all absolute
  // amounts could exceed that, switch to 64-bit integers so no subset sum ever rounds.
  const absTotal = parties.reduce((s, p) => s + Math.abs(p.amt), 0);
  const exactInFloat = absTotal <= Number.MAX_SAFE_INTEGER;
  const sumsF = exactInFloat ? new Float64Array(size) : null;
  const sumsB = exactInFloat ? null : new BigInt64Array(size);
  const amtB = exactInFloat ? null : parties.map((p) => BigInt(p.amt));
  const isZero = (mask: number) => (sumsF ? sumsF[mask] === 0 : sumsB![mask] === BigInt(0));

  const best = new Int8Array(size); // ≤ 16 groups fits in a byte
  const last = new Int8Array(size); // member index appended last in an optimal ordering

  for (let mask = 1; mask < size; mask++) {
    const low = mask & -mask;
    const lowIdx = 31 - Math.clz32(low);
    if (sumsF) sumsF[mask] = sumsF[mask ^ low] + parties[lowIdx].amt;
    else sumsB![mask] = sumsB![mask ^ low] + amtB![lowIdx];

    let bestPrev = -1;
    let arg = -1;
    for (let i = 0; i < n; i++) {
      const bit = 1 << i;
      if (mask & bit && best[mask ^ bit] > bestPrev) {
        bestPrev = best[mask ^ bit]; // strict ">" keeps the lowest index on ties: deterministic
        arg = i;
      }
    }
    best[mask] = bestPrev + (isZero(mask) ? 1 : 0);
    last[mask] = arg;
  }

  // Rebuild the optimal ordering (last[] gives it back to front)…
  const order: number[] = [];
  for (let mask = size - 1; mask; mask ^= 1 << last[mask]) order.push(last[mask]);
  order.reverse();

  // …and cut it wherever the running total returns to zero.
  const groups: Party[][] = [];
  let current: Party[] = [];
  let running = BigInt(0);
  for (const i of order) {
    current.push(parties[i]);
    running += BigInt(parties[i].amt);
    if (running === BigInt(0)) {
      groups.push(current);
      current = [];
    }
  }
  return groups;
}

/**
 * Settle one zero-sum group (or everyone, in the fallback) with a two-pointer pass:
 * debtors and creditors each sorted largest-first, ties by id. Every payment fully settles
 * at least one side, so a group of size m needs at most m − 1 payments.
 */
function settleGroup(group: Party[]): Transfer[] {
  const order = (a: Party, b: Party) => b.amt - a.amt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const creditors = group.filter((p) => p.amt > 0).map((p) => ({ ...p })).sort(order);
  const debtors = group
    .filter((p) => p.amt < 0)
    .map((p) => ({ id: p.id, amt: -p.amt }))
    .sort(order);

  const transfers: Transfer[] = [];
  let d = 0;
  let c = 0;
  while (d < debtors.length && c < creditors.length) {
    const amount = Math.min(debtors[d].amt, creditors[c].amt);
    transfers.push({ from: debtors[d].id, to: creditors[c].id, amount });
    debtors[d].amt -= amount;
    creditors[c].amt -= amount;
    if (debtors[d].amt === 0) d++;
    if (creditors[c].amt === 0) c++;
  }
  return transfers;
}

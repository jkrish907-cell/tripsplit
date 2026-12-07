import { MoneyError } from "./errors";
import type { Minor } from "./format";
import { toMinor } from "./format";
import { splitByWeights, splitEqual, splitExact, type MemberId, type Share } from "./split";

export type SplitMode = "equal" | "exact" | "weights";

export interface SplitForm {
  amount: Minor;
  mode: SplitMode;
  /** Members included, in display order (order decides who gets leftover paise). */
  selected: MemberId[];
  /** Exact mode: typed amounts per member, e.g. "1250.50". */
  exact?: Record<MemberId, string>;
  /** Weights mode: whole-number weights per member (default 1). */
  weights?: Record<MemberId, number>;
}

/**
 * Turn the expense form into shares that sum exactly to the amount.
 * Throws MoneyError with a user-facing message if the form isn't valid yet.
 */
export function buildShares(form: SplitForm): Share[] {
  if (!(form.amount > 0)) throw new MoneyError("Enter the amount first.");
  if (form.selected.length === 0) throw new MoneyError("Pick at least one person to split with.");

  switch (form.mode) {
    case "equal":
      return splitEqual(form.amount, form.selected);

    case "exact": {
      const amounts = form.selected.map((memberId) => {
        const raw = form.exact?.[memberId]?.trim() ?? "";
        const amount = raw === "" ? 0 : toMinor(raw);
        if (amount === null) throw new MoneyError(`"${raw}" isn't a valid amount.`);
        return { memberId, amount };
      });
      return splitExact(form.amount, amounts);
    }

    case "weights":
      return splitByWeights(
        form.amount,
        form.selected.map((memberId) => ({ memberId, weight: form.weights?.[memberId] ?? 1 })),
      ).filter((s) => s.amount > 0);
  }
}

/** Like buildShares but returns null instead of throwing (for live previews). */
export function tryBuildShares(form: SplitForm): { shares: Share[] | null; error: string | null } {
  try {
    return { shares: buildShares(form), error: null };
  } catch (e) {
    return { shares: null, error: e instanceof Error ? e.message : String(e) };
  }
}

import type { ExpenseForBalance } from "./balances";
import type { Minor } from "./format";
import type { MemberId } from "./split";

/**
 * Debts as they'd be settled WITHOUT simplification: for every expense, each person
 * in the split owes the payer their share; amounts between the same two people net
 * out. Returns the non-zero pairwise debts. Used to show "N debts → M payments".
 */
export function pairwiseDebts(expenses: ExpenseForBalance[]): { from: MemberId; to: MemberId; amount: Minor }[] {
  const pair = new Map<string, number>(); // key "a|b" with a < b; positive = a owes b
  for (const e of expenses) {
    for (const s of e.shares) {
      if (s.memberId === e.paidBy || s.amount === 0) continue;
      const [a, b] = s.memberId < e.paidBy ? [s.memberId, e.paidBy] : [e.paidBy, s.memberId];
      const sign = s.memberId === a ? 1 : -1; // a owes b when a is the sharer
      pair.set(`${a}|${b}`, (pair.get(`${a}|${b}`) ?? 0) + sign * s.amount);
    }
  }
  const out: { from: MemberId; to: MemberId; amount: Minor }[] = [];
  for (const [key, amt] of [...pair.entries()].sort(([x], [y]) => (x < y ? -1 : 1))) {
    if (amt === 0) continue;
    const [a, b] = key.split("|");
    out.push(amt > 0 ? { from: a, to: b, amount: amt } : { from: b, to: a, amount: -amt });
  }
  return out;
}

/** RFC 4180 CSV with OWASP formula-injection mitigation. */
export function toCsv(rows: (string | number | null | undefined)[][]): string {
  const isPureNumeric = (v: string | number, s: string) =>
    (typeof v === "number" && Number.isFinite(v)) || /^-?\d+(\.\d+)?$/.test(s);

  const startsWithFormulaTrigger = (s: string) => {
    if (s.startsWith("\t") || s.startsWith("\r")) return true;
    let i = 0;
    while (i < s.length && s.charCodeAt(i) <= 32) i++;
    const ch = s[i];
    return ch === "=" || ch === "+" || ch === "-" || ch === "@";
  };

  const cell = (v: string | number | null | undefined) => {
    const s = v == null ? "" : String(v);
    // Neutralise spreadsheet formula injection (=, +, -, @, tab, CR, or leading control/whitespace before them).
    const needsPrefix = !isPureNumeric(v ?? "", s) && startsWithFormulaTrigger(s);
    const safe = needsPrefix ? `'${s}` : s;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return rows.map((r) => r.map(cell).join(",")).join("\r\n");
}

/** UPI deep link (opens GPay/PhonePe/Paytm on phones). Amount in minor units. */
export function upiLink(upiId: string, payeeName: string, amount: Minor, note: string): string {
  const params = new URLSearchParams({
    pa: upiId,
    pn: payeeName,
    am: (amount / 100).toFixed(2),
    cu: "INR",
    tn: note.slice(0, 50),
  });
  return `upi://pay?${params}`;
}

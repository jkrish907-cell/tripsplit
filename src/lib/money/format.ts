/**
 * All amounts in TripSplit are integer minor units ("paise" for INR).
 * Convert only at the edges: user input → toMinor, display → formatMoney.
 */

export type Minor = number;

/** Parse a user-typed amount like "1,234.5" into integer minor units. Returns null if invalid or unsafe. */
export function toMinor(input: string): Minor | null {
  const clean = input.replace(/[,\s₹]/g, "");
  if (!/^\d+(\.\d{0,2})?$/.test(clean)) return null;
  const [whole, frac = ""] = clean.split(".");
  const minorBig = BigInt(whole) * BigInt(100) + BigInt(frac.padEnd(2, "0"));
  if (minorBig > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(minorBig);
}

/** Format integer minor units for display, e.g. 240000 → "₹2,400". */
export function formatMoney(minor: Minor, currency = "INR"): string {
  const hasFraction = minor % 100 !== 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(minor / 100);
}

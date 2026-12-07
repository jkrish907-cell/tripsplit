/** Thrown when money inputs are invalid. `message` is safe to show to users. */
export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MoneyError";
  }
}

export function assertMinor(amount: number, label = "Amount"): void {
  if (!Number.isSafeInteger(amount)) {
    throw new MoneyError(`${label} must be a whole number of paise.`);
  }
}

export function assertPositiveMinor(amount: number, label = "Amount"): void {
  assertMinor(amount, label);
  if (amount <= 0) throw new MoneyError(`${label} must be greater than zero.`);
}

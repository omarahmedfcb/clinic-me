// The printed receipt number, the one place it is formed (BRANCHES-DESIGN.md §3): `{prefix}-{number}` for a branch with a prefix,
// `{number}` without one; the default branch's prefix stays null, so a single-branch clinic prints as before.
export function printedReceiptNumber(prefix: string | null, receiptNumber: number): string {
  return prefix === null ? String(receiptNumber) : `${prefix}-${receiptNumber}`;
}

/** The select that brings the prefix along with a payment, so every view forms the number the same way. */
export const RECEIPT_PREFIX_SELECT = { branch: { select: { receiptPrefix: true } } } as const;

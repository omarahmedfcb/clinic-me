// BRANCHES-DESIGN.md §3: `{prefix}-{number}` when the branch has a prefix, the bare number when it has none.
import { printedReceiptNumber } from "./receipt-number.ts";

describe("printedReceiptNumber", () => {
  test("a branch with a prefix prints {prefix}-{number}", () => {
    expect(printedReceiptNumber("Z", 41)).toBe("Z-41");
  });

  test("the default branch, with no prefix, prints the number exactly as before branches", () => {
    expect(printedReceiptNumber(null, 41)).toBe("41");
  });
});

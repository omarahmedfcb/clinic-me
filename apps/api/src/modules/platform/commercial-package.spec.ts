import { packageFor } from "./commercial-package.ts";

describe("the package follows the allowed doctor count (PRICING.md §1: 1–3, 4–8, 9+)", () => {
  test.each([
    [1, 1], [3, 1],
    [4, 2], [8, 2],
    [9, 3], [40, 3],
  ])("%i allowed doctors is package %i", (allowed, expected) => {
    expect(packageFor(allowed)).toBe(expected);
  });
});

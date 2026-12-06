// QA P17: a zero amount reads without a sign, however it was computed (a negated zero refund is -0).
import { describe, expect, test } from "vitest";
import { formatMinor } from "./format.ts";

const bare = (text: string) => text.replace(/[‎‏⁦-⁩]/g, "");

describe("formatMinor", () => {
  test("a negative zero reads as zero, never «-0.00», in both languages (QA P17)", () => {
    expect(bare(formatMinor(-0, "EGP", "ar"))).toBe(bare(formatMinor(0, "EGP", "ar")));
    expect(bare(formatMinor(-0, "EGP", "en"))).toBe(bare(formatMinor(0, "EGP", "en")));
    expect(formatMinor(-0, "EGP", "ar")).not.toContain("-");
    expect(formatMinor(-0, "EGP", "en")).not.toContain("-");
  });

  test("a real negative keeps its sign", () => {
    expect(formatMinor(-150, "EGP", "en")).toContain("-");
    expect(bare(formatMinor(-150, "EGP", "ar"))).toContain("-1.50");
  });
});

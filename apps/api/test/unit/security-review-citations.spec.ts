import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * **Every file `docs/SECURITY-REVIEW.md` cites exists.**
 *
 * The document's whole claim is that each OWASP item names the test or policy that answers it. A
 * citation pointing at a renamed or deleted file makes it worse than no document: it reads as
 * evidence, and the reader has no reason to check. This is the check.
 *
 * It also counts the citations, because a scanner that stopped matching would find none and pass.
 */
const REPO_ROOT = path.resolve(__dirname, "..", "..", "..", "..");
const REVIEW = path.join(REPO_ROOT, "docs", "SECURITY-REVIEW.md");

/** Backticked paths that look like repository files — `apps/…`, `docs/…`, `scripts/…`. */
function citedPaths(): string[] {
  const text = readFileSync(REVIEW, "utf8");
  const found = new Set<string>();
  for (const match of text.matchAll(/`((?:apps|docs|scripts)\/[A-Za-z0-9._/-]+)`/g)) {
    found.add(match[1] as string);
  }
  return [...found];
}

describe("the security review cites files that exist", () => {
  test("every cited path resolves", () => {
    const missing = citedPaths().filter((cited) => !existsSync(path.join(REPO_ROOT, cited)));
    expect(missing).toEqual([]);
  });

  test("it cites enough to be a walk rather than a gesture", () => {
    // Ten items, each meant to name what answers it. Far fewer than one citation per item would
    // mean the document had quietly become prose.
    expect(citedPaths().length).toBeGreaterThanOrEqual(20);
  });

  test("every OWASP item is present, and the unanswered ones are visible", () => {
    const text = readFileSync(REVIEW, "utf8");
    for (let item = 1; item <= 10; item += 1) {
      expect(text).toContain(`## A${String(item).padStart(2, "0")} —`);
    }
    // The document's own claim: an item nobody can point a test at is listed as unanswered. If that
    // count ever reaches zero, it is because somebody deleted the honesty rather than the gaps.
    expect((text.match(/\*\*Unanswered:/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });
});

// DESIGN-SYSTEM.md §2 (2026-11-29): these screens' empty lists are guided, a shared EmptyState with one sentence and one primary
// action, never a grey one-liner. Read from the source, so a screen that drops back to bare text fails here.
import { readFileSync } from "node:fs";
import path from "node:path";

const FEATURES = path.resolve(__dirname, "..", "..", "..", "web", "src", "features");

const SCREENS: { screen: string; file: string; key: string }[] = [
  { screen: "expenses", file: "expenses/ExpensesPage.tsx", key: "expenses.empty" },
  { screen: "inventory items", file: "inventory/ItemsPanel.tsx", key: "inventory.item.empty" },
  { screen: "purchase invoices", file: "inventory/InvoicesPanel.tsx", key: "inventory.invoice.empty" },
  { screen: "staff", file: "staff/StaffPage.tsx", key: "staff.empty" },
  { screen: "attachments", file: "visits/AttachmentsSection.tsx", key: "attachments.none" },
  { screen: "attendance requests", file: "attendance/RequestsPanel.tsx", key: "attendance.noRequests" },
  { screen: "patients, in a new clinic", file: "patients/PatientsPage.tsx", key: "patients.empty.title" },
  { screen: "schedule exceptions", file: "schedules/ExceptionList.tsx", key: "schedules.exceptions.empty" },
];

/** Every use of the key, and the EmptyState element around it, if there is one. */
function uses(source: string, key: string): { at: number; block: string | null }[] {
  const found: { at: number; block: string | null }[] = [];
  for (const match of source.matchAll(new RegExp(`t\\("${key.replace(/\./g, "\\.")}"\\)`, "g"))) {
    const open = source.lastIndexOf("<EmptyState", match.index);
    const close = open === -1 ? -1 : source.indexOf("/>", open);
    found.push({ at: match.index, block: open !== -1 && close > match.index ? source.slice(open, close) : null });
  }
  return found;
}

describe("a guided empty state on every screen DESIGN-SYSTEM.md §2 names", () => {
  test.each(SCREENS)("$screen: EmptyState with a sentence and a primary action, never bare text", ({ file, key }) => {
    const found = uses(readFileSync(path.join(FEATURES, file), "utf8"), key);
    expect(found.length).toBeGreaterThan(0);
    for (const { block } of found) {
      expect({ key, inEmptyState: block !== null }).toEqual({ key, inEmptyState: true });
      expect({ key, hasSentence: block !== null && !/message=""/.test(block) && /message=/.test(block) }).toEqual({ key, hasSentence: true });
      expect({ key, hasAction: block !== null && /action=/.test(block) }).toEqual({ key, hasAction: true });
    }
  });

  test("the scan reads the screens, so an empty pass is impossible", () => {
    const bare = '{ok ? null : <p className="text-sm">{t("x.empty")}</p>}';
    expect(uses(bare, "x.empty")).toEqual([{ at: bare.indexOf('t("x.empty")'), block: null }]);
    expect(uses('<EmptyState title={t("x.empty")} message={t("x.m")} action={<b />} />', "x.empty")[0]?.block).toContain("action=");
  });
});

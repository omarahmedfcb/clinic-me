// Screenshots of the screens stage 3b restyles, at 1366×768 and 1024 px, into docs/design/stage-3b/, against seeded review data.
// `node scripts/design/stage-3b-screenshots.mjs [baseUrl]`; it also prints each screen's horizontal overflow at both widths.
import path from "node:path";
import { clickFirst, ROOT, run } from "./screenshots-lib.mjs";

const bell = async (page) => {
  await page.locator("header button[aria-haspopup], header button:has(svg.lucide-bell)").first().click();
  await page.locator('[data-testid="bell-panel"]').waitFor();
};

const operator = async (page) => {
  if ((await page.locator('[data-testid="operator-identifier"]').count()) === 0) return;
  await page.locator('[data-testid="operator-identifier"]').fill("01000000000");
  await page.locator('[data-testid="operator-password"] input, input[data-testid="operator-password"]').first().fill("dev-only-not-a-real-password");
  await page.locator('[data-testid="operator-sign-in"]').click();
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
};

await run({
  base: process.argv[2] ?? "http://localhost:4173",
  out: path.join(ROOT, "docs", "design", "stage-3b"),
  groups: [
    [null, [["/book", "40-public-booking-chat"], ["/w/invalid", "41-staff-link-page"], ["/gallery", "42-gallery"], ["/platform", "50-operator-sign-in"]]],
    ["owner", [
      ["/reports", "01-accounting-dashboard"],
      ["/expenses", "02-expenses-ledger"],
      ["/expenses", "03-expense-categories", clickFirst('[role="tab"]:has-text("البنود")')],
      ["/expenses", "04-add-expense-drawer", clickFirst('[data-testid="expense-add"]')],
      ["/timesheet", "10-attendance-grid"],
      ["/timesheet", "11-attendance-requests", clickFirst('[data-testid="sheet-tab-requests"]')],
      ["/timesheet", "12-attendance-staff", clickFirst('[data-testid="sheet-tab-staff"]')],
      ["/timesheet", "13-attendance-staff-drawer", async (page) => { await clickFirst('[data-testid="sheet-tab-staff"]')(page); await clickFirst('[data-testid^="staff-edit-"]')(page); }],
      ["/timesheet", "14-attendance-branch-points", clickFirst('[data-testid="sheet-tab-points"]')],
      ["/audit-log", "30-audit-log"],
      ["/messages", "32-messages"],
      ["/settings", "15-clinic-settings"],
      ["/services", "16-services"],
    ]],
    ["admin", [
      ["/inventory", "20-inventory-items"],
      ["/inventory", "21-inventory-batches", clickFirst('[data-testid^="history-"]')],
      ["/inventory", "22-inventory-invoices", clickFirst('[data-testid="inventory-tab-invoices"]')],
      ["/inventory", "23-inventory-reports", clickFirst('[data-testid="inventory-tab-reports"]')],
      ["/inventory", "24-inventory-purchase", clickFirst('[data-testid="items-purchase"]')],
      ["/users", "25-users"],
      ["/users", "26-person-drawer", clickFirst('[data-testid^="edit-"]')],
      ["/doctors", "27-doctors"],
    ]],
    ["doctor", [
      ["/me", "28-my-details-doctor"],
      ["/visits", "33-consultations"],
      ["/visits/patients", "34-my-patients"],
      ["/me/section-templates", "18-specialty-fields"],
      ["/help", "35-help"],
      ["/help", "36-notifications", bell],
    ]],
    ["practisingOwner", [
      ["/audit-log", "31-sidebar-group-open"],
      ["/audit-log", "31b-sidebar-group-closed", clickFirst('[data-testid="nav-admin-group-toggle"]')],
    ]],
    ["reception", [["/me", "29-my-details-reception"], ["/patients", "17-patient-import", clickFirst('[data-testid="patients-import"]')]]],
    // The vendor console signs its seeded operator in on its own page; the review build turns its second factor off.
    [null, [
      ["/platform", "51-console-clinics", operator],
      ["/platform", "52-console-clinic-file", async (page) => { await operator(page); await clickFirst('[data-testid^="open-file-"]')(page); }],
    ]],
  ],
});

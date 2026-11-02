import { expect, test, type Page, type Route } from "@playwright/test";

// Branches step 7 (BRANCHES-DESIGN.md §6, the print layer; Q3 ruled 2026-11-01): what reaches the paper when the desk prints a
// receipt. A single-branch clinic's sheet carries the clinic's own address and the bare number, as before branches; a
// multi-branch clinic's carries the selected branch's address and phones and the prefixed number. No database: every call is
// answered here. `window.print` is replaced so the test can read `#print-root` at the instant the dialog would have opened.
const CHARGE_ID = "c1c1c1c1-1111-4111-8111-111111111111";
const ME = {
  user: { id: "u1", fullName: "شيماء علي", phoneE164: "+201005551004", email: null, locale: "ar" },
  membershipId: "m1",
  tenantId: "t1",
  currency: "EGP",
  role: "RECEPTIONIST",
  memberships: [{ membershipId: "m1", tenantId: "t1", tenantName: "عيادة النيل", tenantSlug: "nile", role: "RECEPTIONIST" }],
  permissions: { "appointments.read": "full", "payments.read": "full", "payments.write": "full" },
};
const MAADI = { id: "11111111-1111-4111-8111-111111111111", name: "فرع المعادي", nameEn: "Maadi", isDefault: true };
const ZAMALEK = { id: "22222222-2222-4222-8222-222222222222", name: "فرع الزمالك", nameEn: "Zamalek", isDefault: false };
const CLINIC = {
  name: "عيادة النيل", nameEn: "Nile Clinic", address: "١٠ شارع النيل", addressEn: "10 Nile St, Cairo", phone: "+20222222222", secondaryPhone: null,
  taxRegistrationNumber: "123-456-789", commercialRegisterNumber: null, email: null, whatsappPhone: null, printedWorkingHours: "Sat-Thu 10-6", tagline: null, hasLogo: false,
};
const ZAMALEK_PRINT = { name: "فرع الزمالك", nameEn: "Zamalek", address: "٥ شارع ٢٦ يوليو", addressEn: "5 26th of July St, Zamalek", phone: "+20233333333", secondaryPhone: null, printedWorkingHours: "Sun-Thu 12-9" };

function charge(receiptNumberPrinted: string) {
  return {
    chargeId: CHARGE_ID, visitId: "v1", patientId: "p1", patientName: "مريم حسن", patientFileNumber: 42, issuedOn: "2026-11-01", status: "OPEN",
    subtotalMinor: 100_000, discountMinor: 0, discountReason: null, payerShareMinor: 0, patientShareMinor: 100_000, paidMinor: 40_000, balanceMinor: 60_000,
    discountCeilingMinor: 5_000, lines: [{ id: "l1", nameSnapshot: "كشف جديد", unitPriceMinor: 100_000, quantity: 1, source: "CATALOGUE", adjustedBy: null, adjustmentReason: null }],
    receipts: [{ paymentId: "pay1", receiptNumber: 41, receiptNumberPrinted, receiptDate: "2026-11-01", amountMinor: 40_000, method: "CASH", collectedBy: "شيماء" }],
  };
}

async function printReceipt(page: Page, me: object, identity: object, receiptNumberPrinted: string): Promise<string> {
  await page.addInitScript(() => {
    (window as unknown as { print: () => void }).print = () => {
      (window as unknown as { __paper?: string }).__paper = document.getElementById("print-root")?.innerText ?? "";
    };
  });
  await page.route("**/api/**", async (route: Route) => {
    const url = route.request().url();
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (url.includes("/auth/refresh")) return json({ accessToken: "test-token" });
    if (url.includes("/auth/me")) return json(me);
    if (url.includes(`/charges/${CHARGE_ID}/split`)) return json({ chargeId: CHARGE_ID, payerName: null, payerShareMinor: 0 });
    if (url.includes(`/charges/${CHARGE_ID}`)) return json(charge(receiptNumberPrinted));
    if (url.includes("/credit")) return json({ patientId: "p1", balanceMinor: 0, creditedMinor: 0, appliedMinor: 0, refundedMinor: 0, movements: [] });
    if (url.includes("/clinic-identity/logo")) return json({}, 404);
    if (url.includes("/clinic-identity")) return json(identity);
    if (url.includes("/notifications/count")) return json({ unread: 0, latestId: null });
    if (url.includes("/whatsapp/connection")) return json({ connection: null });
    return json([]);
  });
  await page.goto(`/charges/${CHARGE_ID}`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("print-pay1").click({ timeout: 15_000 });
  await page.waitForFunction(() => (window as unknown as { __paper?: string }).__paper !== undefined);
  return page.evaluate(() => (window as unknown as { __paper: string }).__paper);
}

test.describe("a receipt on paper, before and after branches", () => {
  test("a single-branch clinic prints its own address, phone and hours, and the bare number", async ({ page }) => {
    const paper = await printReceipt(page, { ...ME, branches: [MAADI], isMultiBranch: false }, { ...CLINIC, printBranch: null }, "41");
    expect(paper).toContain("10 Nile St, Cairo");
    expect(paper).toContain("+20222222222");
    expect(paper).toContain("Sat-Thu 10-6");
    expect(paper).toContain("41");
    expect(paper).not.toContain("-41");
  });

  test("a multi-branch clinic prints the selected branch's address and phone, and the prefixed number", async ({ page }) => {
    const paper = await printReceipt(page, { ...ME, branches: [MAADI, ZAMALEK], isMultiBranch: true }, { ...CLINIC, printBranch: ZAMALEK_PRINT }, "Z-41");
    expect(paper).toContain("Nile Clinic");
    expect(paper).toContain("5 26th of July St, Zamalek");
    expect(paper).toContain("+20233333333");
    expect(paper).toContain("Sun-Thu 12-9");
    expect(paper).toContain("Z-41");
    expect(paper).not.toContain("10 Nile St, Cairo");
  });
});

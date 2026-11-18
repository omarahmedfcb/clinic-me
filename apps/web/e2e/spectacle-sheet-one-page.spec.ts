// CHARTS-DESIGN §12.2: the spectacle prescription prints alone on one A4 page of a real browser's PDF, its OD/OS grid no wider than 120 mm.
// `window.print` is replaced so the sheet can be kept at the instant the dialog would have opened, then printed to PDF.
import { expect, test, type Page, type Route } from "@playwright/test";

const PATIENT = "33333333-3333-4333-8333-333333333333";
const MM_IN_PX = 96 / 25.4;
const ME = {
  user: { id: "u1", fullName: "كريم عادل حسين", phoneE164: "+201005551006", email: null, locale: "ar" },
  membershipId: "m1", tenantId: "t1", currency: "EGP", role: "DOCTOR",
  memberships: [{ membershipId: "m1", tenantId: "t1", tenantName: "عيادة النيل", tenantSlug: "nile", role: "DOCTOR" }],
  permissions: { "visits.write": "full", "visits.readContent": "full", "appointments.read": "full", "patients.read": "full" },
};
const side = { vaUnaided: "6/36", vaCorrected: "6/6", vaPinhole: null, iop: 17, sphere: -2.75, cylinder: -0.5, axis: 180, add: null };
const state = { od: side, os: { ...side, sphere: -2.5, cylinder: null, axis: null, iop: 16 }, pd: 63.5, nearPd: 60.5, reason: null, recordedBy: "د. كريم عادل حسين", recordedAt: "2025-11-18T09:00:00.000Z" };
const RECORD = { patientId: PATIENT, currentVisit: null, rows: [{ visitId: "v1", appointmentId: "a1", date: "2025-11-18", draft: false, current: state, trail: [state] }] };

async function mockApi(page: Page): Promise<void> {
  await page.route("**/api/**", async (route: Route) => {
    const url = route.request().url();
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (url.includes("/auth/refresh")) return json({ accessToken: "test-token" });
    if (url.includes("/auth/me")) return json(ME);
    if (url.includes(`/patients/${PATIENT}/eyes`)) return json(RECORD);
    if (url.includes(`/patients/${PATIENT}/visits`)) return json([]);
    if (url.endsWith(`/patients/${PATIENT}`)) return json({ id: PATIENT, fullNameAr: "عمر خالد منصور", fullNameEn: "Omar Khaled Mansour", phoneE164: "+201115552006" });
    if (url.endsWith("/api/doctors")) return json([{ id: "d1", membershipId: "m1", fullName: "كريم عادل حسين", title: "د.", specialty: "عيون", specialties: ["OPHTHALMOLOGY"], licenseNumber: "1", isActive: true }]);
    if (url.includes("/clinic-identity")) {
      return json({ name: "عيادة النيل لطب الأسرة", address: "شارع النيل، الجيزة", phones: ["+20235550101"], hasLogo: false, taxRegistrationNumber: null, commercialRegisterNumber: null, email: null, whatsappNumber: null, workingHours: null, tagline: null });
    }
    if (url.includes("/notifications/count")) return json({ unread: 0, latestId: null });
    if (url.includes("/whatsapp/connection")) return json({ connection: null });
    return json([]);
  });
}

const pagesIn = (pdf: { toString(encoding: "latin1"): string }): number => (pdf.toString("latin1").match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;

test("the spectacle prescription prints alone on one page, its grid no wider than 120 mm", async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => { (window as unknown as { __paper?: string }).__paper = document.getElementById("print-root")?.innerHTML ?? ""; };
  });
  await mockApi(page);
  await page.goto(`/visits/patients/${PATIENT}`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("record-eyes-open").click();
  await page.getByTestId("record-eyes-print").click();
  await page.waitForFunction(() => ((window as unknown as { __paper?: string }).__paper ?? "") !== "", undefined, { timeout: 15_000 });

  await page.evaluate(() => {
    const root = document.createElement("div");
    root.id = "print-root";
    root.innerHTML = (window as unknown as { __paper: string }).__paper;
    document.body.appendChild(root);
    document.body.dataset["printSheet"] = "spectacles";
  });
  const grid = page.locator("#print-root [data-sheet='spectacles'] [data-testid='spectacle-grid']");
  await expect(grid.getByTestId("spectacle-OD")).toContainText("−2.75");
  await page.emulateMedia({ media: "print" });
  expect(pagesIn(await page.pdf({ preferCSSPageSize: true }))).toBe(1);
  expect(((await grid.boundingBox())?.width ?? Infinity) / MM_IN_PX).toBeLessThanOrEqual(120.5);
});

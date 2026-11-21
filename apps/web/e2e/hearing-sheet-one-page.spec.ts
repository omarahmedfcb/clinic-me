// CHARTS-DESIGN §14.4: the hearing sheet prints alone on one A4 page of a real browser's PDF, every threshold cell filled, masked and
// no-response marks included, its chart 90 mm high.
import { expect, test, type Page, type Route } from "@playwright/test";

const PATIENT = "55555555-5555-4555-8555-555555555555";
const MM_IN_PX = 96 / 25.4;
const ME = {
  user: { id: "u1", fullName: "أيمن فؤاد سليم", phoneE164: "+201005551009", email: null, locale: "ar" },
  membershipId: "m1", tenantId: "t1", currency: "EGP", role: "DOCTOR",
  memberships: [{ membershipId: "m1", tenantId: "t1", tenantName: "عيادة النيل", tenantSlug: "nile", role: "DOCTOR" }],
  permissions: { "visits.write": "full", "visits.readContent": "full", "appointments.read": "full", "patients.read": "full" },
};
const FREQUENCIES = [250, 500, 1000, 2000, 4000, 8000];
const filled = (base: number, masked: boolean) => Object.fromEntries(FREQUENCIES.map((frequency, index) => [frequency, { db: base + index * 10, masked, noResponse: index === 5 }]));
const audiogram = { right: { air: filled(10, false), bone: filled(5, true) }, left: { air: filled(20, true), bone: filled(15, false) } };
const pta = { value: null, missing: [4000] };
const state = { audiogram, ptaRight: { value: 32.5, missing: [] }, ptaLeft: pta, reason: null, recordedBy: "د. أيمن فؤاد سليم", recordedAt: "2026-11-19T09:00:00.000Z" };
const RECORD = { patientId: PATIENT, currentVisit: null, rows: [{ visitId: "v1", appointmentId: "a1", date: "2026-11-19", draft: false, current: state, trail: [state] }] };

async function mockApi(page: Page): Promise<void> {
  await page.route("**/api/**", async (route: Route) => {
    const url = route.request().url();
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (url.includes("/auth/refresh")) return json({ accessToken: "test-token" });
    if (url.includes("/auth/me")) return json(ME);
    if (url.includes(`/patients/${PATIENT}/hearing`)) return json(RECORD);
    if (url.includes(`/patients/${PATIENT}/visits`)) return json([]);
    if (url.endsWith(`/patients/${PATIENT}`)) return json({ id: PATIENT, fullNameAr: "محمود سعيد عبد الله", fullNameEn: null, phoneE164: "+201115552008" });
    if (url.endsWith("/api/doctors")) return json([{ id: "d1", membershipId: "m1", fullName: "أيمن فؤاد سليم", title: "د.", specialty: "أنف وأذن", specialties: ["ENT"], licenseNumber: "1", isActive: true }]);
    if (url.includes("/clinic-identity")) {
      return json({ name: "عيادة النيل لطب الأسرة", address: "شارع النيل، الجيزة", phones: ["+20235550101"], hasLogo: false, taxRegistrationNumber: null, commercialRegisterNumber: null, email: null, whatsappNumber: null, workingHours: null, tagline: null });
    }
    if (url.includes("/notifications/count")) return json({ unread: 0, latestId: null });
    if (url.includes("/whatsapp/connection")) return json({ connection: null });
    return json([]);
  });
}

const pagesIn = (pdf: { toString(encoding: "latin1"): string }): number => (pdf.toString("latin1").match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;

test("the hearing sheet prints alone on one page, its chart 90 mm high", async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => { (window as unknown as { __paper?: string }).__paper = document.getElementById("print-root")?.innerHTML ?? ""; };
  });
  await mockApi(page);
  await page.goto(`/visits/patients/${PATIENT}`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("record-hearing-open").click();
  await page.getByTestId("record-hearing-print").click();
  await page.waitForFunction(() => ((window as unknown as { __paper?: string }).__paper ?? "") !== "", undefined, { timeout: 15_000 });

  await page.evaluate(() => {
    const root = document.createElement("div");
    root.id = "print-root";
    root.innerHTML = (window as unknown as { __paper: string }).__paper;
    document.body.appendChild(root);
    document.body.dataset["printSheet"] = "hearing";
  });
  const chart = page.locator("#print-root [data-sheet='hearing'] [data-testid='hearing-sheet-chart']");
  await expect(page.locator("#print-root [data-testid='hearing-sheet-table']")).toContainText("NR");
  await page.emulateMedia({ media: "print" });
  expect(pagesIn(await page.pdf({ preferCSSPageSize: true }))).toBe(1);
  expect(((await chart.boundingBox())?.height ?? 0) / MM_IN_PX).toBeCloseTo(90, 0);
});

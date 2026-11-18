// CHARTS-DESIGN §11.4: the antenatal card for a pregnancy with 20 visits prints alone, its latest 16 visits on one A4 page of a real browser's
// PDF. `window.print` is replaced so the sheet can be kept at the instant the dialog would have opened, then printed to PDF.
import { expect, test, type Page, type Route } from "@playwright/test";

const PATIENT = "22222222-2222-4222-8222-222222222222";
const ME = {
  user: { id: "u1", fullName: "منى عادل الصاوي", phoneE164: "+201005551004", email: null, locale: "ar" },
  membershipId: "m1", tenantId: "t1", currency: "EGP", role: "DOCTOR",
  memberships: [{ membershipId: "m1", tenantId: "t1", tenantName: "عيادة النيل", tenantSlug: "nile", role: "DOCTOR" }],
  permissions: { "visits.write": "full", "visits.readContent": "full", "appointments.read": "full", "patients.read": "full" },
};
const state = { fundalHeightCm: 26, fetalHeartBpm: 146, fetalHeartNotHeard: false, fetalMovement: "PRESENT", urineProtein: "NEGATIVE", urineGlucose: "TRACE", oedema: "NONE", notes: null, reason: null, recordedBy: "د. منى", recordedAt: "2026-06-01T09:00:00.000Z" };
const rows = Array.from({ length: 20 }, (_, n) => ({
  visitId: `v${n}`, appointmentId: `a${n}`, date: new Date(Date.UTC(2026, 0, 10 + n * 7)).toISOString().slice(0, 10), draft: false,
  gestationalAge: { totalDays: (8 + n) * 7, weeks: 8 + n, days: 0 }, vitals: { weightKg: 62 + n * 0.5, systolic: 112, diastolic: 72 }, current: state, trail: [state],
}));
const RECORD = {
  patientId: PATIENT, sex: "FEMALE", today: "2026-06-01", currentVisit: null,
  episodes: [{
    episodeId: "e1", trail: [], gestationalAgeToday: { totalDays: 196, weeks: 28, days: 0 }, advice: { differenceDays: 9, thresholdDays: 7, supportsRedating: true }, rows,
    current: { lmp: "2025-11-15", edd: "2026-08-31", dating: "ULTRASOUND", lmpEdd: "2026-08-22", scanDate: "2026-02-01", scanGestationalDays: 68, gravida: 2, para: 1, abortions: 0,
      closed: false, outcome: null, outcomeOn: null, deliveryMode: null, reason: "Dating scan", recordedBy: "د. منى", recordedAt: "2026-02-01T09:00:00.000Z" },
  }],
};

async function mockApi(page: Page): Promise<void> {
  await page.route("**/api/**", async (route: Route) => {
    const url = route.request().url();
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (url.includes("/auth/refresh")) return json({ accessToken: "test-token" });
    if (url.includes("/auth/me")) return json(ME);
    if (url.includes(`/patients/${PATIENT}/pregnancy`)) return json(RECORD);
    if (url.includes(`/patients/${PATIENT}/vaccinations`)) return json({ patientId: PATIENT, dateOfBirth: null, schedule: {}, optionalVaccines: [], rows: [], overdueCount: 0 });
    if (url.includes(`/patients/${PATIENT}/visits`)) return json([]);
    if (url.endsWith(`/patients/${PATIENT}`)) return json({ id: PATIENT, fullNameAr: "سلمى حسن الشريف", fullNameEn: "Salma Hassan El-Sherif", phoneE164: "+201115552005", gender: "FEMALE", dateOfBirth: "1997-03-12" });
    if (url.endsWith("/api/doctors")) return json([{ id: "d1", membershipId: "m1", fullName: "منى عادل الصاوي", title: "د.", specialty: "نساء", specialties: ["OBGYN"], licenseNumber: "1", isActive: true }]);
    if (url.includes("/clinic-identity")) {
      return json({ name: "عيادة النيل لطب الأسرة", address: "شارع النيل، الجيزة", phones: ["+20235550101"], hasLogo: false, taxRegistrationNumber: null, commercialRegisterNumber: null, email: null, whatsappNumber: null, workingHours: null, tagline: null });
    }
    if (url.includes("/notifications/count")) return json({ unread: 0, latestId: null });
    if (url.includes("/whatsapp/connection")) return json({ connection: null });
    return json([]);
  });
}

const pagesIn = (pdf: { toString(encoding: "latin1"): string }): number => (pdf.toString("latin1").match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;

test("the antenatal card of a 20-visit pregnancy prints alone, its latest 16 visits on one page", async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => { (window as unknown as { __paper?: string }).__paper = document.getElementById("print-root")?.innerHTML ?? ""; };
  });
  await mockApi(page);
  await page.goto(`/visits/patients/${PATIENT}`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("record-pregnancy-open").click();
  await page.getByTestId("record-pregnancy-print").click();
  await page.waitForFunction(() => ((window as unknown as { __paper?: string }).__paper ?? "") !== "", undefined, { timeout: 15_000 });

  await page.evaluate(() => {
    const root = document.createElement("div");
    root.id = "print-root";
    root.innerHTML = (window as unknown as { __paper: string }).__paper;
    document.body.appendChild(root);
    document.body.dataset["printSheet"] = "antenatal";
  });
  const card = page.locator("#print-root [data-sheet='antenatal']");
  await expect(card.getByTestId("antenatal-card-row")).toHaveCount(16);
  await expect(card.getByTestId("antenatal-card-earlier")).toContainText("4");
  await page.emulateMedia({ media: "print" });
  expect(pagesIn(await page.pdf({ preferCSSPageSize: true }))).toBe(1);
});

// Charts D2 print fix (2026-11-14): the seeded dental report, a two-line report with its chart, prints on one A4 page in a real
// browser's PDF, the chart no taller than 60 mm. Every API call is fulfilled here, so the run needs only the built bundle.
import { expect, test, type Page, type Route } from "@playwright/test";

const APPOINTMENT = "11111111-1111-4111-8111-111111111111";
const DOCTOR = "44444444-4444-4444-8444-444444444444";
const MM_IN_PX = 96 / 25.4;

const ME = {
  user: { id: "u1", fullName: "سارة محمود الجندي", phoneE164: "+201005551007", email: null, locale: "ar" },
  membershipId: "m1", tenantId: "t1", currency: "EGP", role: "DOCTOR",
  memberships: [{ membershipId: "m1", tenantId: "t1", tenantName: "عيادة النيل", tenantSlug: "nile", role: "DOCTOR" }],
  permissions: { "visits.write": "full", "visits.readContent": "full", "appointments.read": "full" },
};
const HEADER = {
  patientId: "p1", fullNameAr: "يوسف أحمد الشافعي", fullNameEn: "Youssef Ahmed El-Shafei", dateOfBirth: "2018-11-14", gender: "MALE",
  phoneE164: "+201115552003", allergies: [], allergiesReviewedAt: null, coverage: { standing: "NONE" }, visitCount: 2, lastVisitAt: null,
};
const DRAFT = {
  id: "v1", appointmentId: APPOINTMENT, doctorId: DOCTOR, revision: 0, complaint: "Review after fillings", medicalHistory: null, examination: null,
  diagnosis: "Caries 36; retained root 85 for extraction", treatmentPlan: "Extract 85; fill 36", doctorNotes: null, updatedAt: "2026-10-15T11:30:00.000Z", resumed: false,
};
const SECTION = {
  id: "s1", code: "DENTISTRY", basedOnVersion: 2, revision: 0,
  fields: [
    { key: "chief_dental_complaint", label: "Chief dental complaint", type: "text", source: "default" },
    { key: "dental_chart", label: "Dental chart", type: "chart", component: "odontogram", componentVersion: 1, source: "default" },
    { key: "oral_hygiene", label: "Oral hygiene", type: "choice", choices: ["Good", "Fair", "Poor"], source: "default" },
    { key: "procedure_done", label: "Procedure done", type: "long", source: "default" },
    { key: "next_visit_plan", label: "Next visit plan", type: "long", source: "default" },
  ],
  values: {
    dental_chart: { dentition: "MIXED", teeth: {
      "55": { surfaces: { O: ["FILLED"] } }, "54": { surfaces: { M: ["FILLED"], O: ["FILLED"] } },
      "85": { tooth: ["RETAINED_ROOT", "EXTRACTION_INDICATED"] }, "16": { surfaces: { O: ["SEALANT"] } }, "11": { tooth: ["SOUND"] },
      "36": { surfaces: { O: ["CARIES"] }, note: "Sensitive to cold" },
    } },
    chief_dental_complaint: "Review after fillings", oral_hygiene: "Good", procedure_done: "Composite fillings 54 MO, 55 O", next_visit_plan: "Extract 85; fill 36",
  },
};

async function mockApi(page: Page): Promise<void> {
  await page.route("**/api/**", async (route: Route) => {
    const url = route.request().url();
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (url.includes("/auth/refresh")) return json({ accessToken: "test-token" });
    if (url.includes("/auth/me")) return json(ME);
    if (url.includes("/sections")) return json([SECTION], url.endsWith("/open") ? 201 : 200);
    if (url.includes("/visit/draft")) return json(DRAFT, 201);
    if (url.includes("/clinical-summary")) return json(HEADER);
    if (url.includes("/clinical-profile")) return json({ patientId: "p1", entries: [], lastUpdatedAt: null, lastUpdatedBy: null, heightCm: null, firstVisit: false });
    if (url.includes("/prescription")) return json({ prescriptionId: null, notes: null, items: [], printedCount: 0 });
    if (url.includes("/investigations")) return json({ freeText: null, items: [] });
    if (url.includes("/clinic-identity/doctors/")) {
      return json({ doctorId: DOCTOR, printedName: "د. سارة محمود الجندي", title: null, syndicateNumber: "30618", hasSignature: false, hasStamp: false });
    }
    if (url.includes("/clinic-identity")) {
      return json({ name: "عيادة النيل لطب الأسرة", address: "شارع النيل، الجيزة", phones: ["+20235550101"], hasLogo: false, taxRegistrationNumber: null, commercialRegisterNumber: null, email: null, whatsappNumber: null, workingHours: null, tagline: null });
    }
    if (url.includes("/notifications/count")) return json({ unread: 0, latestId: null });
    if (url.includes("/whatsapp/connection")) return json({ connection: null });
    return json([]);
  });
}

const pagesIn = (pdf: { toString(encoding: "latin1"): string }): number => (pdf.toString("latin1").match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;

test("the seeded dental report prints on one page, its chart no taller than 60 mm", async ({ page }) => {
  await mockApi(page);
  await page.goto(`/visits/${APPOINTMENT}`, { waitUntil: "domcontentloaded" });
  const chart = page.locator("#print-root [data-sheet='report'] [data-testid='printed-chart-dental_chart'] svg[role='img']");
  await expect(chart).toBeAttached({ timeout: 15_000 });
  await expect(page.locator("#print-root [data-sheet='report']")).toContainText("Caries 36");

  await page.evaluate(() => { document.body.dataset["printSheet"] = "report"; });
  await page.emulateMedia({ media: "print" });
  const pdf = await page.pdf({ preferCSSPageSize: true });
  expect(pagesIn(pdf)).toBe(1);

  const height = (await chart.boundingBox())?.height ?? Infinity;
  expect(height / MM_IN_PX).toBeLessThanOrEqual(60);
});

// Charts D2 (2026-11-14): a past visit opened from the patient record shows its chart read-only at no more than 360 px, measured in a
// real browser at a desktop width. Every API call is fulfilled here, so the run needs only the built bundle.
import { expect, test, type Route } from "@playwright/test";

const PATIENT = "22222222-2222-4222-8222-222222222222";
const APPOINTMENT = "11111111-1111-4111-8111-111111111111";
const DOCTOR = "44444444-4444-4444-8444-444444444444";

const ME = {
  user: { id: "u1", fullName: "سارة محمود الجندي", phoneE164: "+201005551007", email: null, locale: "ar" },
  membershipId: "m1", tenantId: "t1", currency: "EGP", role: "DOCTOR",
  memberships: [{ membershipId: "m1", tenantId: "t1", tenantName: "عيادة النيل", tenantSlug: "nile", role: "DOCTOR" }],
  permissions: { "visits.write": "full", "visits.readContent": "full", "appointments.read": "full" },
};
const PROFILE = {
  id: PATIENT, fullNameAr: "يوسف أحمد الشافعي", fullNameEn: "Youssef Ahmed El-Shafei", phoneE164: "+201115552003", dateOfBirth: "2018-11-14",
  status: "ACTIVE", fileNumber: 1207, secondaryPhone: null, gender: "MALE", nationalId: null, nationality: "EG", passportNumber: null, governorate: null,
  referralSource: null, email: null, address: null, notes: null, relationshipToContact: "CHILD", mergedIntoPatientId: null, createdAt: "2026-07-17T10:00:00.000Z",
  missingIntakeFields: [],
};
const HISTORY = [{ id: "v1", appointmentId: APPOINTMENT, visitDate: "2026-10-15T11:00:00.000Z", doctorId: DOCTOR, doctorName: "سارة محمود الجندي", serviceName: "كشف جديد", status: "COMPLETED", followUpDate: null }];
const VISIT = {
  id: "v1", patientId: PATIENT, doctorId: DOCTOR, appointmentId: APPOINTMENT, status: "COMPLETED", completedAt: "2026-10-15T11:30:00.000Z", createdAt: "2026-10-15T11:00:00.000Z",
  complaint: "Review after fillings", medicalHistory: null, examination: null, diagnosis: "Caries 36", treatmentPlan: "Extract 85; fill 36", doctorNotes: null,
  followUpDate: null, followUpIntervalDays: null, attachments: [], revisions: [],
};
const SECTION = {
  id: "s1", code: "DENTISTRY", basedOnVersion: 2, revision: 0, revisions: [],
  fields: [{ key: "dental_chart", label: "Dental chart", type: "chart", component: "odontogram", componentVersion: 1, source: "default" }],
  values: { dental_chart: { dentition: "MIXED", teeth: { "85": { tooth: ["RETAINED_ROOT"] }, "36": { surfaces: { O: ["CARIES"] } } } } },
};

test("a past visit's chart is read-only and at most 360 px wide on a desktop screen", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/**", async (route: Route) => {
    const url = route.request().url();
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (url.includes("/auth/refresh")) return json({ accessToken: "test-token" });
    if (url.includes("/auth/me")) return json(ME);
    if (url.includes(`/patients/${PATIENT}/visits`)) return json(HISTORY);
    if (url.endsWith(`/patients/${PATIENT}`)) return json(PROFILE);
    if (url.includes("/sections")) return json([SECTION]);
    if (url.includes("/correction")) return json({ allowed: false, closed: null });
    if (url.endsWith(`/appointments/${APPOINTMENT}/visit`)) return json(VISIT);
    if (url.includes("/notifications/count")) return json({ unread: 0, latestId: null });
    if (url.includes("/whatsapp/connection")) return json({ connection: null });
    return json([]);
  });
  await page.goto(`/visits/patients/${PATIENT}`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("open-visit-v1").click();
  const chart = page.locator("[data-testid='printed-chart-dental_chart'] svg[role='img']");
  await expect(chart).toBeVisible({ timeout: 15_000 });
  const box = await chart.boundingBox();
  expect(box?.width ?? Infinity).toBeLessThanOrEqual(360);
  await expect(page.locator("[data-testid='printed-chart-dental_chart'] [role='button']")).toHaveCount(0);
});

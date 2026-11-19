// CHARTS-DESIGN §13.3 with §13.6: the diet sheet prints alone on one A4 page of a real browser's PDF at the worst case the API accepts:
// five meals of eight lines each (LINES_MAX), and fluids and foods to avoid at their 400-character limit.
import { expect, test, type Page, type Route } from "@playwright/test";

const PATIENT = "44444444-4444-4444-8444-444444444444";
const ME = {
  user: { id: "u1", fullName: "هالة سمير", phoneE164: "+201005551007", email: null, locale: "ar" },
  membershipId: "m1", tenantId: "t1", currency: "EGP", role: "DOCTOR",
  memberships: [{ membershipId: "m1", tenantId: "t1", tenantName: "عيادة النيل", tenantSlug: "nile", role: "DOCTOR" }],
  permissions: { "visits.write": "full", "visits.readContent": "full", "appointments.read": "full", "patients.read": "full" },
};
const line = (index: number) => ({
  foodRef: `F:GR00${(index % 9) + 1}`, nameAr: "صدر دجاج مشوي بدون جلد مع خضار سوتيه", portionAr: "علبة صغيرة مصفاة", portionG: 120,
  per100: { kcal: 165, proteinG: 31, carbsG: 0, fatG: 3.6, fiberG: 0 }, quantity: 1.5, unit: "PORTION",
});
const meal = () => Array.from({ length: 8 }, (_v, index) => line(index));
const long = "اشرب الماء على فترات منتظمة طوال اليوم وتجنب المشروبات الغازية والعصائر المحلاة بالسكر. ".repeat(5).slice(0, 400);
const state = {
  waistCm: 104, bodyFatPct: 34.5, targetWeightKg: 80, reason: null, recordedBy: "د. هالة سمير", recordedAt: "2026-11-18T09:00:00.000Z",
  plan: { meals: { BREAKFAST: meal(), SNACK_AM: meal(), LUNCH: meal(), SNACK_PM: meal(), DINNER: meal() }, fluids: long, avoid: long },
};
const RECORD = {
  patientId: PATIENT, ageYears: 41, currentVisit: null,
  rows: [{ visitId: "v1", appointmentId: "a1", date: "2026-11-18", draft: false, weightKg: 89, heightCm: 175, bmi: 29.1, bmiCategory: "OVERWEIGHT", current: state, trail: [state] }],
};

async function mockApi(page: Page): Promise<void> {
  await page.route("**/api/**", async (route: Route) => {
    const url = route.request().url();
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (url.includes("/auth/refresh")) return json({ accessToken: "test-token" });
    if (url.includes("/auth/me")) return json(ME);
    if (url.includes(`/patients/${PATIENT}/nutrition`)) return json(RECORD);
    if (url.includes(`/patients/${PATIENT}/visits`)) return json([]);
    if (url.endsWith(`/patients/${PATIENT}`)) return json({ id: PATIENT, fullNameAr: "سامية عبد الحميد الشربيني", fullNameEn: null, phoneE164: "+201115552007" });
    if (url.endsWith("/api/doctors")) return json([{ id: "d1", membershipId: "m1", fullName: "هالة سمير", title: "د.", specialty: "تغذية", specialties: ["NUTRITION"], licenseNumber: "1", isActive: true }]);
    if (url.includes("/clinic-identity")) {
      return json({ name: "عيادة النيل لطب الأسرة", address: "شارع النيل، الجيزة", phones: ["+20235550101"], hasLogo: false, taxRegistrationNumber: null, commercialRegisterNumber: null, email: null, whatsappNumber: null, workingHours: null, tagline: null });
    }
    if (url.includes("/notifications/count")) return json({ unread: 0, latestId: null });
    if (url.includes("/whatsapp/connection")) return json({ connection: null });
    return json([]);
  });
}

const pagesIn = (pdf: { toString(encoding: "latin1"): string }): number => (pdf.toString("latin1").match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;

test("the diet sheet prints alone on one page at the largest plan the API accepts", async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => { (window as unknown as { __paper?: string }).__paper = document.getElementById("print-root")?.innerHTML ?? ""; };
  });
  await mockApi(page);
  await page.goto(`/visits/patients/${PATIENT}`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("record-nutrition-open").click();
  await page.getByTestId("record-nutrition-print").click();
  await page.waitForFunction(() => ((window as unknown as { __paper?: string }).__paper ?? "") !== "", undefined, { timeout: 15_000 });

  await page.evaluate(() => {
    const root = document.createElement("div");
    root.id = "print-root";
    root.innerHTML = (window as unknown as { __paper: string }).__paper;
    document.body.appendChild(root);
    document.body.dataset["printSheet"] = "diet";
  });
  await expect(page.locator("#print-root [data-sheet='diet'] [data-testid='diet-day']")).toContainText("سعر");
  await page.emulateMedia({ media: "print" });
  expect(pagesIn(await page.pdf({ preferCSSPageSize: true }))).toBe(1);
});

// DESIGN-SYSTEM.md v2 §5.1 (stage two): the visit screen laid out after visit.png: strip, three columns stacking in reading order,
// the tabbed centre, the orders card, and the sticky action bar; every fold the screen keeps starts open.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { VisitDraftScreen } from "./VisitDraftScreen.tsx";
import { resetSavers } from "./draft-autosave.ts";
import { VitalsSection } from "./VitalsSection.tsx";

vi.mock("./VisitDetailView.tsx", () => ({ VisitDetailView: ({ appointmentId }: { appointmentId: string }) => <p data-testid="full-visit">{appointmentId}</p> }));

const DRAFT = {
  id: "visit-1", appointmentId: "appt-1", revision: 3, complaint: null, medicalHistory: null, examination: null,
  diagnosis: null, treatmentPlan: null, doctorNotes: null, updatedAt: "2026-09-08T10:00:00.000Z", resumed: false,
};
const HEADER = {
  patientId: "patient-1", fullNameAr: "مريم حسن", fullNameEn: null, dateOfBirth: "1990-04-02", gender: "FEMALE", phoneE164: "+201000000000",
  allergies: [] as { id: string; substance: string; severity: string }[], allergiesReviewedAt: null as string | null,
  coverage: { standing: "NONE" as const }, visitCount: 4, lastVisitAt: "2026-08-01T09:00:00.000Z",
};
const PAEDS = {
  id: "s1", code: "PAEDIATRICS", basedOnVersion: 1, revision: 0, values: {},
  fields: [{ key: "weight", label: "Weight", labelAr: "الوزن", type: "number", unit: "kg", source: "default" }],
};
const visit = (id: string, date: string) => ({ id, appointmentId: `appt-${id}`, visitDate: date, doctorId: "d1", doctorName: "Dr. Amal", serviceName: "Consultation", status: "COMPLETED", followUpDate: null });
const HISTORY = [visit("v2", "2026-06-01"), visit("v3", "2026-08-01"), visit("v1", "2026-03-01"), visit("v4", "2026-07-01"), { ...visit("now", "2026-09-08"), appointmentId: "appt-1" }];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function fetcher(header = HEADER) {
  return vi.fn(async (path: string, init?: RequestInit) => {
    if (path.includes("/visit/visit-1/complete")) return json({ visitId: "visit-1", revision: 4, completedAt: "2026-09-08T11:00:00.000Z", appointmentStatus: "COMPLETED", followUpDate: "2026-10-01", followUpAppointmentId: "appt-9" }, 201);
    if (path.endsWith("/visit/draft") && init?.method === "POST") return json(DRAFT, 201);
    if (path.includes("/sections/open")) return json([PAEDS]);
    if (path.includes("/visits/open")) return json([]);
    if (path === "/api/patients/patient-1/visits") return json(HISTORY);
    if (path.includes("/clinical-summary")) return json(header);
    if (path.includes("/clinical-profile")) return json({ patientId: "patient-1", entries: [], lastUpdatedAt: null, lastUpdatedBy: null, heightCm: null, firstVisit: false });
    if (path.includes("/prescription")) return json({ prescriptionId: null, notes: null, items: [], printedCount: 0 });
    if (path.includes("/investigations")) return json({ freeText: null, items: [] });
    if (path.includes("/pricing")) return json({ subtotalMinor: 25_000, adjustmentMinor: null, adjustmentReason: null, adjustedAt: null, totalMinor: 25_000, mayAdjust: false, capMinor: null });
    if (path.includes("/procedures") || path.includes("/api/services") || path.includes("/medications")) return json([]);
    if (path.includes("/consumables")) return json({ status: "DRAFT", lines: [], items: [] });
    return json(DRAFT);
  });
}

const renderScreen = (authFetch = fetcher()) =>
  render(<LocaleProvider><VisitDraftScreen authFetch={authFetch} appointmentId="appt-1" delayMs={20} currency="EGP" /></LocaleProvider>);
const ids = (parent: Element) => [...parent.children].map((child) => child.getAttribute("data-testid"));

beforeEach(() => { window.localStorage.clear(); resetSavers(); });
afterEach(cleanup);

describe("the visit screen after visit.png", () => {
  test("a breadcrumb and a heading, then the strip: initials, name, sex and age, an amber «لم تُسجل» allergy pill, the status and the date", async () => {
    renderScreen();
    const strip = await screen.findByTestId("patient-header", {}, { timeout: 5_000 });
    expect(screen.getByTestId("visit-breadcrumb").textContent).toContain("الكشوف");
    expect(screen.getByRole("heading", { name: "تسجيل الزيارة" })).toBeTruthy();
    expect(within(strip).getByTestId("avatar-initials").textContent).toBe("مح");
    expect(strip.textContent).toContain("أنثى");
    const pill = within(strip).getByTestId("allergy-pill");
    expect([pill.getAttribute("data-tone"), pill.textContent]).toEqual(["warning", "الحساسية: لم تُسجل"]);
    expect(within(strip).getByTestId("status-pill").getAttribute("data-status")).toBe("IN_CONSULTATION");
    expect(within(strip).getByTestId("visit-date").textContent).toMatch(/\d/);
  });

  test("a recorded allergy is a red pill naming it, repeated in «ملخص المريض»", async () => {
    renderScreen(fetcher({ ...HEADER, allergies: [{ id: "a1", substance: "بنسلين", severity: "SEVERE" }], allergiesReviewedAt: "2026-09-01T09:00:00.000Z" }));
    const alert = await screen.findByTestId("allergy-alert", {}, { timeout: 5_000 });
    expect([alert.getAttribute("role"), alert.getAttribute("data-tone")]).toEqual(["alert", "danger"]);
    expect(alert.textContent).toContain("بنسلين");
    expect(within(screen.getByTestId("visit-summary")).getByTestId("allergy-notice").textContent).toContain("بنسلين");
  });

  test("three columns at 1366 px, stacking in reading order, each holding its cards in order", async () => {
    renderScreen();
    const columns = await screen.findByTestId("visit-columns");
    expect(ids(columns)).toEqual(["visit-start", "visit-centre", "visit-end"]);
    expect(columns.className).toContain("min-[1366px]:grid-cols-[300px_minmax(0,1fr)_320px]");
    expect(columns.className).not.toMatch(/(^|\s)grid-cols-/);
    expect(ids(screen.getByTestId("visit-start"))).toEqual(["visit-summary", "visit-vitals", "visit-previous"]);
    expect(ids(screen.getByTestId("visit-end"))).toEqual(["visit-orders", "visit-billing", "visit-follow-up"]);
  });

  test("the centre's tabs: the details in order, the examination with every specialty section open, and the attachments", async () => {
    renderScreen();
    const tabs = await screen.findByTestId("visit-tabs");
    expect(within(tabs).getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["تفاصيل الكشف", "الفحص السريري", "المرفقات"]);
    const details = screen.getByTestId("visit-tab-details");
    expect(within(details).getAllByRole("textbox").map((box) => (box as HTMLTextAreaElement).labels?.[0]?.textContent))
      .toEqual(["الشكوى", "تاريخ الشكوى الحالية", "الفحص", "التشخيص", "الخطة العلاجية", "ملاحظات الطبيب"]);
    expect(screen.getByTestId("visit-tab-exam").hidden).toBe(true);
    fireEvent.click(within(tabs).getByRole("tab", { name: "الفحص السريري" }));
    expect([details.hidden, screen.getByTestId("visit-tab-exam").hidden]).toEqual([true, false]);
    const exam = screen.getByTestId("visit-tab-exam");
    expect(within(exam).queryByLabelText("الفحص")).toBeNull();
    expect((await within(exam).findByTestId("section-specialty-PAEDIATRICS-toggle")).getAttribute("aria-expanded")).toBe("true");
    expect(within(screen.getByTestId("visit-tab-attachments")).getByTestId("attachment-upload")).toBeTruthy();
  });

  test("a doctor with no specialty section gets no empty «الفحص السريري» tab", async () => {
    const base = fetcher();
    renderScreen(vi.fn(async (path: string, init?: RequestInit) => (path.includes("/sections/open") ? json([]) : base(path, init))));
    const tabs = await screen.findByTestId("visit-tabs");
    await waitFor(() => expect(within(tabs).getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["تفاصيل الكشف", "المرفقات"]));
  });

  test("«الروشتة والطلبات»: the prescription tab with its empty state and print, and the orders behind «التحاليل والأشعة»", async () => {
    renderScreen();
    const orders = await screen.findByTestId("visit-orders");
    expect(within(orders).getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["الروشتة", "التحاليل والأشعة"]);
    const script = within(orders).getByTestId("prescription");
    expect(within(script).getByTestId("empty-state-icon")).toBeTruthy();
    expect(within(script).getAllByRole("button", { name: "إضافة دواء" }).length).toBeGreaterThan(0);
    expect(within(script).getByTestId("print-prescription")).toBeTruthy();
    fireEvent.click(within(orders).getByRole("tab", { name: "التحاليل والأشعة" }));
    expect(within(orders).getByTestId("investigations").closest("[role=tabpanel]")?.hasAttribute("hidden")).toBe(false);
  });

  test("a prescription line typed and not saved survives a switch to «التحاليل والأشعة» and back", async () => {
    renderScreen();
    const orders = await screen.findByTestId("visit-orders");
    fireEvent.click(within(orders).getByRole("button", { name: "إضافة دواء" }));
    fireEvent.change(within(orders).getByLabelText(/^الجرعة/), { target: { value: "2" } });
    fireEvent.click(within(orders).getByRole("tab", { name: "التحاليل والأشعة" }));
    fireEvent.click(within(orders).getByRole("tab", { name: "الروشتة" }));
    expect((within(orders).getByLabelText(/^الجرعة/) as HTMLInputElement).value).toBe("2");
  });

  test("«الزيارات السابقة» lists the latest three, newest first, and «عرض تفاصيل الزيارة» opens that visit in the history window", async () => {
    renderScreen();
    const card = await screen.findByTestId("visit-previous");
    await waitFor(() => expect(within(card).getAllByTestId(/^previous-visit-/).map((row) => row.getAttribute("data-testid")))
      .toEqual(["previous-visit-v3", "previous-visit-v4", "previous-visit-v2"]));
    fireEvent.click(within(within(card).getByTestId("previous-visit-v4")).getByRole("button", { name: "عرض تفاصيل الزيارة" }));
    expect((await screen.findByTestId("full-visit")).textContent).toBe("appt-v4");
    expect(screen.queryByTestId("history-visit-v4")).toBeNull();
    fireEvent.click(screen.getByTestId("history-close"));
    fireEvent.click(screen.getByTestId("patient-history-open"));
    expect(await screen.findByTestId("history-visit-v4")).toBeTruthy();
  });

  test("the action bar carries the completion, the save state, printing and the total, and ends with the follow-up chosen in its card", async () => {
    const authFetch = fetcher();
    renderScreen(authFetch);
    const bar = await screen.findByTestId("action-bar");
    expect(within(bar).getByTestId("save-state")).toBeTruthy();
    expect(within(bar).getByTestId("print-report")).toBeTruthy();
    expect(within(bar).getByTestId("pause-visit")).toBeTruthy();
    expect(within(screen.getByTestId("visit-follow-up")).queryByTestId("pause-visit")).toBeNull();
    await waitFor(() => expect(within(bar).getByTestId("action-bar-total").textContent).toContain("250"));
    const followUp = screen.getByTestId("visit-follow-up");
    fireEvent.change(within(followUp).getByRole("combobox"), { target: { value: "DATE" } });
    fireEvent.change(within(followUp).getByLabelText("في تاريخ محدَّد"), { target: { value: "2026-10-01" } });
    fireEvent.click(within(bar).getByTestId("end-visit"));
    await waitFor(() => expect(authFetch.mock.calls.some(([path]) => path.includes("/complete"))).toBe(true));
    const call = authFetch.mock.calls.find(([path]) => path.includes("/complete"))!;
    expect(JSON.parse(String(call[1]?.body))).toMatchObject({ expectedRevision: 3, followUpDate: "2026-10-01" });
    expect((await screen.findByTestId("end-visit-message")).textContent).toContain("2026-10-01");
    await waitFor(() => expect(within(screen.getByTestId("patient-header")).getByTestId("status-pill").getAttribute("data-status")).toBe("COMPLETED"));
  });

  test("the cards do not fold, and every fold the screen keeps starts open (replacing Q33a)", async () => {
    renderScreen();
    for (const id of ["profile", "sick-leave", "specialty-PAEDIATRICS"]) {
      expect({ id, open: (await screen.findByTestId(`section-${id}-toggle`)).getAttribute("aria-expanded") }).toEqual({ id, open: "true" });
    }
    for (const id of ["notes", "prescription", "investigations", "visit-total", "vitals", "attachments", "procedures", "consumables"]) expect(screen.queryByTestId(`section-${id}-toggle`)).toBeNull();
  });

  test("«حساب الزيارة» holds the services, the consumables, the adjustment and the total, large in its header; the centre keeps no billing", async () => {
    renderScreen();
    const billing = await screen.findByTestId("visit-billing");
    expect(billing.querySelector("h3")?.textContent).toBe("حساب الزيارة");
    await waitFor(() => expect(within(billing).getByTestId("visit-billing-total").textContent).toContain("250"));
    expect(billing.textContent).toContain("خدمات الزيارة");
    expect(billing.textContent).toContain("تُحسب في إجمالي الزيارة");
    for (const id of ["procedures", "consumables", "visit-total"]) expect(within(billing).getByTestId(id === "procedures" ? "section-procedures" : id)).toBeTruthy();
    const centre = screen.getByTestId("visit-centre");
    expect([within(centre).queryByTestId("consumables"), within(centre).queryByTestId("section-procedures")]).toEqual([null, null]);
    expect(within(centre).getByTestId("sick-leave")).toBeTruthy();
  });

  test("a pricing read that fails says so in the card's header and in the bar, never 0", async () => {
    const base = fetcher();
    renderScreen(vi.fn(async (path: string, init?: RequestInit) => (path.includes("/pricing") ? json({}, 500) : base(path, init))));
    await waitFor(() => expect(within(screen.getByTestId("action-bar")).getByTestId("action-bar-total").textContent).toContain("تعذّر تحميل الإجمالي"));
    expect(within(screen.getByTestId("visit-billing")).getByTestId("visit-billing-total").textContent).toBe("تعذّر تحميل الإجمالي");
  });

  test("the last card in each column can scroll into view above the sticky bar: the content is padded by the bar's height (#332 review)", async () => {
    const rect = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return this.dataset["testid"] === "action-bar" ? ({ height: 72, top: 696, bottom: 768 } as DOMRect) : rect.call(this);
    });
    renderScreen();
    const columns = await screen.findByTestId("visit-columns");
    await waitFor(() => expect(Number.parseFloat(columns.style.paddingBottom || "0")).toBeGreaterThanOrEqual(72));
    vi.restoreAllMocks();
  });

  test("the correction form's vitals and the visit's are both «العلامات الحيوية»", async () => {
    renderScreen();
    expect((await screen.findByTestId("visit-vitals")).querySelector("h3")?.textContent).toBe("العلامات الحيوية");
    cleanup();
    render(<LocaleProvider><VitalsSection vitals={{}} previous={{}} patientDateOfBirth={null} onChange={vi.fn()} sectionId="correction-vitals" defaultOpen /></LocaleProvider>);
    expect(screen.getByTestId("section-correction-vitals-toggle").textContent).toBe("العلامات الحيوية");
  });
});

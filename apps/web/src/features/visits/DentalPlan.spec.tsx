// Charts D2 on the screen: the plan under the chart, its marks on the teeth, a plan line in the procedures, and the treatment-plan
// sheet, which lists only open items at their snapshot prices, in English, with the total and the currency.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { DentalPlanPanel } from "./DentalPlanPanel.tsx";
import { PROCEDURES_CHANGED_EVENT, type PlanItem } from "./dental-plan-api.ts";
import { Odontogram } from "./odontogram/Odontogram.tsx";
import { PrintSheets, type PrintableVisit } from "./PrintDocuments.tsx";
import { ProceduresSection } from "./ProceduresSection.tsx";
import { openSection } from "./open-section.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const item = (id: string, tooth: string, status: PlanItem["status"], priceMinor: number, extra: Partial<PlanItem> = {}): PlanItem => ({
  id, tooth, surfaces: ["O"], serviceId: `svc-${id}`, serviceNameAr: `خدمة ${id}`, serviceNameEn: `Service ${id}`, priceMinor, currency: "EGP", status,
  plannedVisitId: "v1", doneVisitId: status === "DONE" ? "v1" : null, createdAt: "2026-11-14T09:00:00.000Z",
  events: [{ eventType: "PLANNED", toStatus: "PLANNED", priceMinorAfter: priceMinor, reason: null, visitId: "v1", createdAt: "2026-11-14T09:00:00.000Z" }], ...extra,
});
const dashOf = (el: Element) => Array.from(el.attributes).find((a) => a.name.endsWith("dasharray"))?.value;
const PLAN = [item("a", "85", "PLANNED", 35_000), item("b", "54", "DONE", 45_000), item("c", "36", "CANCELLED", 50_000), item("d", "16", "PLANNED", 20_000)];

function renderPanel(handler: (path: string, init?: RequestInit) => Promise<Response>, items = PLAN) {
  const fetchMock = vi.fn(handler);
  const onItems = vi.fn();
  render(
    <LocaleProvider>
      <DentalPlanPanel authFetch={(path, init) => fetchMock(path, init)} appointmentId="a1" visitId="v1" items={items} onItems={onItems}
        dentition="MIXED" currency="EGP" disabled={false} />
    </LocaleProvider>,
  );
  return { fetchMock, onItems };
}

afterEach(() => cleanup());

describe("charts D2: the treatment plan on the visit screen", () => {
  test("open items total their snapshot prices; a cancelled one is not counted", () => {
    renderPanel(async () => json([]));
    expect(screen.getByTestId("dental-plan-total").textContent).toContain("550.00");
  });

  test("adding an item sends the tooth, its surfaces and the procedure, and takes the plan the server answers with", async () => {
    const { fetchMock, onItems } = renderPanel(async (path) => (path.endsWith("/items") ? json(PLAN) : json([
      { id: "svc", nameAr: "حشو كومبوزيت", nameEn: "Composite filling", type: "PROCEDURE", priceMinor: 45_000, isActive: true },
      { id: "consult", nameAr: "كشف جديد", nameEn: "New consultation", type: "NEW", priceMinor: 30_000, isActive: true },
    ])));
    await screen.findByRole("option", { name: /حشو كومبوزيت/ });
    expect(screen.queryByRole("option", { name: /كشف جديد/ })).toBeNull();
    fireEvent.change(screen.getByTestId("plan-tooth"), { target: { value: "55" } });
    fireEvent.click(screen.getByTestId("plan-surface-O"));
    fireEvent.change(screen.getByTestId("plan-service"), { target: { value: "svc" } });
    fireEvent.click(screen.getByTestId("plan-add"));
    await waitFor(() => expect(onItems).toHaveBeenCalledWith(PLAN));
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST") as [string, RequestInit];
    expect(post[0]).toBe("/api/appointments/a1/visit/v1/dental-plan/items");
    expect(JSON.parse(String(post[1].body))).toEqual({ tooth: "55", surfaces: ["O"], serviceId: "svc" });
  });

  test("the panel follows the interface language: Arabic labels and service names, right to left, with English tooth codes", () => {
    renderPanel(async () => json([]));
    const panel = screen.getByTestId("dental-plan");
    expect({ dir: panel.getAttribute("dir"), lang: panel.getAttribute("lang") }).toEqual({ dir: "rtl", lang: "ar" });
    expect(panel.textContent).toContain("خطة العلاج");
    expect(panel.textContent).toContain("خدمة a");
    expect(panel.textContent).not.toContain("Service a");
    expect(screen.getByTestId("plan-status-a").textContent).toBe("مخطط");
    expect(screen.getByTestId("plan-add").textContent).toBe("إضافة إلى الخطة");
    const code = within(screen.getByTestId("plan-item-a")).getByText("85 O");
    expect({ dir: code.getAttribute("dir"), lang: code.getAttribute("lang") }).toEqual({ dir: "ltr", lang: "en" });
  });

  test("marking done tells the procedures and the total to reload", async () => {
    const heard = vi.fn();
    window.addEventListener(PROCEDURES_CHANGED_EVENT, heard);
    renderPanel(async () => json(PLAN));
    fireEvent.click(screen.getByTestId("plan-done-a"));
    await waitFor(() => expect(heard).toHaveBeenCalledTimes(1));
    window.removeEventListener(PROCEDURES_CHANGED_EVENT, heard);
  });

  test("cancelling waits for a reason, then sends it", async () => {
    const { fetchMock } = renderPanel(async () => json(PLAN));
    fireEvent.click(screen.getByTestId("plan-cancel-a"));
    expect((screen.getByTestId("plan-confirm") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId("plan-reason"), { target: { value: "Tooth exfoliated" } });
    fireEvent.click(screen.getByTestId("plan-confirm"));
    await waitFor(() => expect(fetchMock.mock.calls.some(([path]) => path.endsWith("/items/a/cancel"))).toBe(true));
    const post = fetchMock.mock.calls.find(([path]) => path.endsWith("/items/a/cancel")) as [string, RequestInit];
    expect(JSON.parse(String(post[1].body))).toEqual({ reason: "Tooth exfoliated" });
  });

  test("the chart marks a planned tooth dashed and a done one solid, and a cancelled one not at all", () => {
    render(<Odontogram value={{ dentition: "MIXED", teeth: {} }} plan={PLAN} />);
    const outline = (tooth: string) => screen.getByTestId(`tooth-${tooth}`).querySelector("path[data-part='outline']")!;
    expect(outline("85").getAttribute("data-plan")).toBe("PLANNED");
    expect(dashOf(outline("85"))).not.toBeUndefined();
    expect(outline("54").getAttribute("data-plan")).toBe("DONE");
    expect(dashOf(outline("54"))).toBeUndefined();
    expect(outline("36").getAttribute("data-plan")).toBeNull();
    expect(screen.getByTestId("odontogram-plan-legend").textContent).toContain("Planned");
  });

  test("the visit's procedure list offers only services of type PROCEDURE", async () => {
    const services = [
      { id: "svc", nameAr: "علاج عصب", nameEn: "Root canal treatment", type: "PROCEDURE", priceMinor: 150_000, isActive: true },
      { id: "consult", nameAr: "كشف جديد", nameEn: "New consultation", type: "NEW", priceMinor: 30_000, isActive: true },
    ];
    render(<LocaleProvider><ProceduresSection authFetch={async (path) => json(path.includes("/services") ? services : [])} appointmentId="a1" visitId="v1" currency="EGP" /></LocaleProvider>);
    await openSection("procedures");
    await screen.findByRole("option", { name: "علاج عصب" });
    expect(screen.queryByRole("option", { name: "كشف جديد" })).toBeNull();
  });

  test("a procedure line written by the plan says so and offers no remove", async () => {
    const lines = [{ id: "p1", serviceId: "s", serviceNameAr: "حشو", serviceNameEn: "Composite filling", quantity: 1, unitPriceMinor: 45_000, source: "DOCTOR", fromPlan: true }];
    render(<LocaleProvider><ProceduresSection authFetch={async (path) => json(path.includes("/procedures") ? lines : [])} appointmentId="a1" visitId="v1" currency="EGP" /></LocaleProvider>);
    await openSection("procedures");
    const row = (await screen.findByText(/حشو/)).closest("li") as HTMLElement;
    expect(within(row).queryByRole("button")).toBeNull();
  });
});

describe("charts D2: the treatment-plan sheet", () => {
  const visit = (dentalPlan?: PlanItem[]): PrintableVisit => ({
    patient: {
      patientId: "p", fileNumber: 7, fullNameAr: "يوسف أحمد", fullNameEn: "Youssef Ahmed", nameSearchLatin: "youssef ahmed", dateOfBirth: "2018-11-13",
      gender: "MALE", phoneE164: "+201115552003", missingIntakeFields: [], allergies: [], allergiesReviewedAt: null, coverage: { standing: "NONE" }, visitCount: 3, lastVisitAt: null,
    } as PrintableVisit["patient"],
    doctorId: "d", visitDate: "2026-11-14T09:00:00.000Z", complaint: null, diagnosis: null, treatmentPlan: null,
    prescription: { notes: null, items: [] }, investigations: { freeText: null, items: [] }, followUpDate: null,
    sickLeave: { days: null, from: null, note: null }, ...(dentalPlan === undefined ? {} : { dentalPlan }),
  });
  const branding = { clinic: null, doctor: null, logo: null, signature: null, stamp: null };

  test("the exception to D45: an Arabic frame, right to left, with Arabic service names and English tooth numbers", () => {
    render(<PrintSheets visit={visit(PLAN)} branding={branding} only="treatmentPlan" />);
    const sheet = document.querySelector("[data-sheet='treatmentPlan']") as HTMLElement;
    expect({ dir: sheet.getAttribute("dir"), lang: sheet.getAttribute("lang") }).toEqual({ dir: "rtl", lang: "ar" });
    expect(sheet.textContent).toContain("خطة العلاج");
    expect(sheet.textContent).not.toContain("TREATMENT PLAN");
    const rows = Array.from(sheet.querySelectorAll("tbody tr"));
    expect(rows.map((row) => row.querySelector("td")?.textContent)).toEqual(["16", "54", "85"]);
    expect(rows.map((row) => row.querySelector("td span")?.getAttribute("dir"))).toEqual(["ltr", "ltr", "ltr"]);
    expect(rows.map((row) => row.getAttribute("data-status"))).toEqual(["PLANNED", "DONE", "PLANNED"]);
    expect(sheet.textContent).toContain("خدمة d");
    expect(sheet.textContent).not.toContain("Service d");
    expect(sheet.textContent).not.toContain("خدمة c");
    expect(screen.getByTestId("treatment-plan-sheet-total").textContent).toContain("550.00");
    expect(sheet.textContent).toContain("EGP");
  });

  test("the clinical sheets beside it stay English", () => {
    render(<PrintSheets visit={visit(PLAN)} branding={branding} />);
    for (const kind of ["prescription", "report", "investigations"]) {
      const sheet = document.querySelector(`[data-sheet='${kind}']`) as HTMLElement;
      expect({ kind, dir: sheet.getAttribute("dir"), lang: sheet.getAttribute("lang") }).toEqual({ kind, dir: "ltr", lang: "en" });
    }
  });

  test("a service without an Arabic name prints its English one", () => {
    render(<PrintSheets visit={visit([item("e", "11", "PLANNED", 1_000, { serviceNameAr: "" })])} branding={branding} only="treatmentPlan" />);
    expect(document.querySelector("[data-sheet='treatmentPlan'] tbody")?.textContent).toContain("Service e");
  });

  test("a patient with no open item gets no treatment-plan sheet at all", () => {
    render(<PrintSheets visit={visit([PLAN[1] as PlanItem, PLAN[2] as PlanItem])} branding={branding} />);
    expect(document.querySelector("[data-sheet='treatmentPlan']")).toBeNull();
    cleanup();
    render(<PrintSheets visit={visit()} branding={branding} />);
    expect(document.querySelector("[data-sheet='treatmentPlan']")).toBeNull();
  });
});

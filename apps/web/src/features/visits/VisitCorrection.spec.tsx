// F4's correction screen: offered only within the rule, saved only with a reason, and otherwise saying why it is closed.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import type { VisitSection } from "./sections-api.ts";
import { VisitCorrection } from "./VisitCorrection.tsx";
import { SectionMemory, memoryKey } from "./CollapsibleSection.tsx";

const TEXT = { complaint: "Cough", medicalHistory: null, examination: null, diagnosis: "Viral URTI", treatmentPlan: "Fluids", doctorNotes: null };
const SECTION: VisitSection = {
  id: "s1", code: "PAEDIATRICS", basedOnVersion: 1, revision: 0, values: { weight: 10 },
  fields: [{ key: "weight", label: "Weight", type: "number", unit: "kg", source: "default" }],
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function renderCorrection(handler: (path: string, init?: RequestInit) => Promise<Response>) {
  const fetchMock = vi.fn(handler);
  const onSaved = vi.fn();
  render(
    <LocaleProvider>
      <VisitCorrection authFetch={(path, init) => fetchMock(path, init)} appointmentId="a1" visitId="v1" text={TEXT} sections={[SECTION]} onSaved={onSaved} />
    </LocaleProvider>,
  );
  return { fetchMock, onSaved };
}

afterEach(() => cleanup());

describe("correcting a completed visit (F4)", () => {
  test("within the rule, the text and the section are corrected in one save, with the reason", async () => {
    const { fetchMock, onSaved } = renderCorrection(async (_path, init) => (init?.method === "POST" ? json({ visitRevisions: 1, sectionRevisions: 1 }, 201) : json({ allowed: true, closed: null })));
    fireEvent.click(await screen.findByTestId("correction-open"));
    fireEvent.change(screen.getByTestId("correction-diagnosis"), { target: { value: "Acute otitis media" } });
    fireEvent.change(screen.getByTestId("section-field-weight"), { target: { value: "10.5" } });
    fireEvent.change(screen.getByTestId("correction-reason"), { target: { value: "Otoscopy on review" } });
    fireEvent.click(screen.getByTestId("correction-save"));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST") as [string, RequestInit];
    expect(post[0]).toBe("/api/appointments/a1/visit/v1/correction");
    expect(JSON.parse(String(post[1].body))).toEqual({ reason: "Otoscopy on review", changes: { diagnosis: "Acute otitis media" }, sections: { PAEDIATRICS: { weight: 10.5 } } });
  });

  test("charts D1: a completed visit's dental chart is corrected in the same save, sent whole", async () => {
    const dental: VisitSection = {
      id: "s2", code: "DENTISTRY", basedOnVersion: 2, revision: 0, values: { dental_chart: { dentition: "MIXED", teeth: { "55": { surfaces: { O: ["CARIES"] } } } } },
      fields: [{ key: "dental_chart", label: "Dental chart", type: "chart", component: "odontogram", componentVersion: 1, source: "default" }],
    };
    const fetchMock = vi.fn(async (_path: string, init?: RequestInit) => (init?.method === "POST" ? json({ visitRevisions: 0, sectionRevisions: 1 }, 201) : json({ allowed: true, closed: null })));
    const onSaved = vi.fn();
    render(<LocaleProvider><VisitCorrection authFetch={(path, init) => fetchMock(path, init)} appointmentId="a1" visitId="v1" text={TEXT} sections={[dental]} onSaved={onSaved} /></LocaleProvider>);
    fireEvent.click(await screen.findByTestId("correction-open"));
    fireEvent.click(screen.getByTestId("tooth-55"));
    fireEvent.click(screen.getByTestId("surface-O-FRACTURED"));
    fireEvent.change(screen.getByTestId("correction-reason"), { target: { value: "Fracture seen on the radiograph" } });
    fireEvent.click(screen.getByTestId("correction-save"));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST") as unknown as [string, RequestInit];
    expect(JSON.parse(String(post[1].body)).sections).toEqual({ DENTISTRY: { dental_chart: { dentition: "MIXED", teeth: { "55": { surfaces: { O: ["CARIES", "FRACTURED"] } } } } } });
  });

  test("CHARTS-DESIGN Q3: the visit's vitals are corrected in the same save, sent only when they changed", async () => {
    const fetchMock = vi.fn(async (_path: string, init?: RequestInit) => (init?.method === "POST" ? json({ visitRevisions: 1, sectionRevisions: 0 }, 201) : json({ allowed: true, closed: null })));
    const onSaved = vi.fn();
    render(<LocaleProvider><VisitCorrection authFetch={(path, init) => fetchMock(path, init)} appointmentId="a1" visitId="v1" text={TEXT} vitals={{ weightKg: 67, systolic: 110 }} sections={[]} onSaved={onSaved} /></LocaleProvider>);
    fireEvent.click(await screen.findByTestId("correction-open"));
    expect(screen.getByTestId("section-correction-vitals-toggle").getAttribute("aria-expanded")).toBe("true");
    fireEvent.change(screen.getByLabelText(/الوزن/), { target: { value: "76" } });
    fireEvent.change(screen.getByTestId("correction-reason"), { target: { value: "Weight misread" } });
    fireEvent.click(screen.getByTestId("correction-save"));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST") as unknown as [string, RequestInit];
    expect(JSON.parse(String(post[1].body))).toMatchObject({ reason: "Weight misread", vitals: { weightKg: 76, systolic: 110 } });
  });

  test("the correction form's vitals start open, even when the doctor has folded the visit screen's own (2026-11-27)", async () => {
    window.localStorage.setItem(memoryKey("d1"), JSON.stringify({ vitals: false }));
    const fetchMock = vi.fn(async () => json({ allowed: true, closed: null }));
    render(<LocaleProvider><SectionMemory.Provider value="d1"><VisitCorrection authFetch={fetchMock} appointmentId="a1" visitId="v1" text={TEXT} vitals={{}} sections={[]} onSaved={vi.fn()} /></SectionMemory.Provider></LocaleProvider>);
    fireEvent.click(await screen.findByTestId("correction-open"));
    expect(screen.getByTestId("section-correction-vitals-toggle").getAttribute("aria-expanded")).toBe("true");
    window.localStorage.clear();
  });

  test("there is no saving without a reason", async () => {
    renderCorrection(async () => json({ allowed: true, closed: null }));
    fireEvent.click(await screen.findByTestId("correction-open"));
    fireEvent.change(screen.getByTestId("correction-diagnosis"), { target: { value: "Changed" } });
    expect((screen.getByTestId("correction-save") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId("correction-reason"), { target: { value: "   " } });
    expect((screen.getByTestId("correction-save") as HTMLButtonElement).disabled).toBe(true);
  });

  test.each([
    ["OUTSIDE_RULE", "24"],
    ["NOT_YOUR_VISIT", "الطبيب الذي كتبها"],
  ])("closed (%s): nothing is offered, and the screen says why", async (closed, says) => {
    renderCorrection(async () => json({ allowed: false, closed }));
    expect((await screen.findByTestId("correction-closed")).textContent).toContain(says);
    expect(screen.queryByTestId("correction-open")).toBeNull();
  });

  test("a caller the route refuses, such as reception, is offered nothing", async () => {
    const { fetchMock } = renderCorrection(async () => json({ code: "FORBIDDEN" }, 403));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByTestId("correction-open")).toBeNull();
    expect(screen.queryByTestId("correction-form")).toBeNull();
  });

  test("a refused save is its sentence, and the form stays open with what was typed", async () => {
    renderCorrection(async (_path, init) => (init?.method === "POST" ? json({ code: "NOT_PRESENT", params: {} }, 409) : json({ allowed: true, closed: null })));
    fireEvent.click(await screen.findByTestId("correction-open"));
    fireEvent.change(screen.getByTestId("correction-reason"), { target: { value: "Late" } });
    fireEvent.click(screen.getByTestId("correction-save"));
    expect((await screen.findByTestId("correction-error")).textContent).not.toContain("NOT_PRESENT");
    expect((screen.getByTestId("correction-reason") as HTMLInputElement).value).toBe("Late");
  });
});

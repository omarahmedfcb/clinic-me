// Release F3: the specialty sections on the visit screen, and the read-only rows of a past visit.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { translatorFor } from "../../i18n/strings.ts";
import { SectionRows } from "./SectionRows.tsx";
import type { VisitSection } from "./sections-api.ts";
import { SpecialtySections } from "./SpecialtySections.tsx";
import { openSection } from "./open-section.ts";

const PAEDS: VisitSection = {
  id: "s1", code: "PAEDIATRICS", basedOnVersion: 1, revision: 0, values: {},
  fields: [
    { key: "weight", label: "Weight", labelAr: "الوزن", type: "number", unit: "kg", source: "default" },
    { key: "vaccination_up_to_date", label: "Vaccination up to date", labelAr: "التطعيمات مكتملة", type: "yesno", source: "default" },
    { key: "informant", label: "Informant", labelAr: "مصدر المعلومات", type: "choice", choices: ["Mother", "Father", "Other"], source: "default" },
  ],
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function renderSections(handler: (path: string, init?: RequestInit) => Promise<Response>, completed = false) {
  const fetchMock = vi.fn(handler);
  render(
    <LocaleProvider>
      <SpecialtySections authFetch={(path, init) => fetchMock(path, init)} appointmentId="a1" visitId="v1" completed={completed} />
    </LocaleProvider>,
  );
  return fetchMock;
}

afterEach(() => cleanup());

describe("the specialty sections on the visit screen (F3)", () => {
  test("a doctor with no specialty sees nothing at all", async () => {
    const fetchMock = renderSections(async () => json([]));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByTestId("specialty-sections")).toBeNull();
  });

  test("a draft opens its sections in the screen's language, right to left in Arabic, and saves what was typed after a pause", async () => {
    const fetchMock = renderSections(async (_path, init) => (init?.method === "PUT" ? json({ ...PAEDS, values: { weight: 12.5, vaccination_up_to_date: true } }) : json([PAEDS])));
    const section = await screen.findByTestId("specialty-section-PAEDIATRICS");
    await openSection("specialty-PAEDIATRICS");
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/appointments/a1/visit/v1/sections/open");
    expect(section.getAttribute("dir")).toBe("rtl");
    // Ruled 2026-11-26: the section is named after what it holds, and each field shows its Arabic label alone on an Arabic screen.
    expect(screen.getByTestId("section-specialty-PAEDIATRICS-toggle").textContent).toBe("فحص الطفل والنمو");
    expect(screen.getByLabelText("الوزن (kg)")).toBe(screen.getByTestId("section-field-weight"));
    fireEvent.change(screen.getByTestId("section-field-weight"), { target: { value: "12.5" } });
    fireEvent.change(screen.getByTestId("section-field-vaccination_up_to_date"), { target: { value: "yes" } });
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(true), { timeout: 3000 });
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === "PUT") as [string, RequestInit];
    expect(put[0]).toBe("/api/appointments/a1/visit/v1/sections/PAEDIATRICS");
    expect(JSON.parse(String(put[1].body))).toEqual({ values: { weight: 12.5, vaccination_up_to_date: true, informant: null } });
  });

  test("ruled 2026-11-26: a past visit's rows on screen carry the Arabic labels and title alone; the printed sheet stays English", () => {
    const filled = { ...PAEDS, values: { weight: 12.5 } };
    const shown = render(<LocaleProvider><SectionRows sections={[filled]} withTrail screen={{ t: translatorFor("ar"), locale: "ar" }} /></LocaleProvider>);
    expect(shown.container.textContent).toContain("فحص الطفل والنمو");
    expect(shown.container.textContent).toContain("الوزن:");
    expect(shown.container.textContent).not.toContain("Weight");
    shown.unmount();
    const printed = render(<LocaleProvider><SectionRows sections={[filled]} /></LocaleProvider>);
    expect(printed.container.textContent).not.toMatch(/[؀-ۿ]/);
  });

  test("a refused value is a sentence naming the field, never its code", async () => {
    renderSections(async (_path, init) => (init?.method === "PUT" ? json({ code: "SECTION_VALUE_INVALID", params: { name: "weight" } }, 422) : json([PAEDS])));
    await openSection("specialty-PAEDIATRICS");
    fireEvent.change(await screen.findByTestId("section-field-weight"), { target: { value: "900" } });
    await waitFor(() => expect(screen.getByTestId("specialty-section-state-PAEDIATRICS").textContent).toContain("weight"), { timeout: 3000 });
    expect(screen.getByTestId("specialty-section-state-PAEDIATRICS").textContent).not.toContain("SECTION_VALUE_INVALID");
  });

  const CHART = { dentition: "MIXED", teeth: { "16": { tooth: ["CROWN"] } } };
  const DENTAL: VisitSection = {
    id: "s2", code: "DENTISTRY", basedOnVersion: 2, revision: 0, values: { dental_chart: CHART },
    fields: [
      { key: "dental_chart", label: "Dental chart", type: "chart", component: "odontogram", componentVersion: 1, source: "default" },
      { key: "radiographs", label: "Radiographs", type: "text", source: "default" },
    ],
  };

  test("charts D1: the dental chart shows its pre-filled teeth, and saving another field sends it back unchanged", async () => {
    const fetchMock = renderSections(async (_path, init) => (init?.method === "PUT" ? json(DENTAL) : json([DENTAL])));
    await openSection("specialty-DENTISTRY");
    expect(within(await screen.findByTestId("section-chart-dental_chart")).getByTestId("tooth-16").textContent).toContain("CR");
    expect(screen.getByTestId("section-chart-dental_chart").querySelector("svg[role='img']")?.getAttribute("direction")).toBe("ltr");
    fireEvent.change(screen.getByTestId("section-field-radiographs"), { target: { value: "OPG" } });
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(true), { timeout: 3000 });
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === "PUT") as [string, RequestInit];
    expect(JSON.parse(String(put[1].body))).toEqual({ values: { dental_chart: CHART, radiographs: "OPG" } });
  });

  test("charts D1: picking a primary tooth and a condition saves the whole chart", async () => {
    const fetchMock = renderSections(async (_path, init) => (init?.method === "PUT" ? json(DENTAL) : json([DENTAL])));
    await openSection("specialty-DENTISTRY");
    fireEvent.click(await screen.findByTestId("tooth-55"));
    fireEvent.click(screen.getByTestId("tooth-condition-RETAINED_ROOT"));
    fireEvent.click(screen.getByTestId("surface-O-CARIES"));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(true), { timeout: 3000 });
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === "PUT") as [string, RequestInit];
    expect(JSON.parse(String(put[1].body)).values.dental_chart).toEqual({
      dentition: "MIXED", teeth: { "16": { tooth: ["CROWN"] }, "55": { tooth: ["RETAINED_ROOT"], surfaces: { O: ["CARIES"] } } },
    });
  });

  test("charts D1: a past visit shows the chart and one findings line per tooth; a growth chart still shows nothing", async () => {
    const growth = { key: "growth_chart", label: "Growth chart", type: "chart" as const, component: "growth" as const, componentVersion: 1, source: "default" as const };
    render(<LocaleProvider><SectionRows sections={[{ ...DENTAL, values: { dental_chart: { dentition: "MIXED", teeth: { "55": { tooth: ["RETAINED_ROOT"] }, "16": { surfaces: { M: ["CARIES"], O: ["FILLED"] } } } } } }, { ...PAEDS, id: "s3", fields: [growth], values: {} }]} /></LocaleProvider>);
    const rows = screen.getByTestId("section-chart-rows-dental_chart");
    expect(Array.from(rows.querySelectorAll("li")).map((li) => li.textContent)).toEqual(["16 — M: Caries; O: Filled", "55 — Retained root"]);
    expect(screen.queryByTestId("section-rows-PAEDIATRICS")).toBeNull();
  });

  test("a completed visit reads its sections without opening them, and they cannot be typed into", async () => {
    const fetchMock = renderSections(async () => json([{ ...PAEDS, values: { weight: 11 } }]), true);
    await openSection("specialty-PAEDIATRICS");
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/appointments/a1/visit/v1/sections");
    expect((screen.getByTestId("section-field-weight") as HTMLInputElement).disabled).toBe(true);
  });
});

describe("a past visit's section rows", () => {
  test("F4: a corrected section shows its trail, with the reason and the values it replaced", () => {
    const corrected = { ...PAEDS, values: { weight: 11.5 }, revision: 1, revisions: [{ id: "r1", previousValues: { weight: 10 }, reason: "Weighed again", createdAt: "2026-11-09T09:00:00Z" }] };
    render(<LocaleProvider><SectionRows sections={[corrected]} withTrail /></LocaleProvider>);
    const trail = screen.getByTestId("section-trail-PAEDIATRICS");
    expect(trail.textContent).toContain("Weighed again");
    expect(trail.textContent).toContain("قبل التعديل: الوزن: 10 kg");
  });

  test("show only the fields that were filled, and nothing for a section opened but never filled", () => {
    const empty = { ...PAEDS, id: "s2", code: "DERMATOLOGY" };
    render(<LocaleProvider><SectionRows sections={[{ ...PAEDS, values: { weight: 12, vaccination_up_to_date: false } }, empty]} /></LocaleProvider>);
    const rows = screen.getByTestId("section-rows-PAEDIATRICS");
    expect(rows.textContent).toContain("Weight:12 kg");
    expect(rows.textContent).toContain("Vaccination up to date:No");
    expect(rows.textContent).not.toContain("Informant");
    expect(screen.queryByTestId("section-rows-DERMATOLOGY")).toBeNull();
  });
});

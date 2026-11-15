// CHARTS-DESIGN V (§5), after the founder's review of #288: compact rows tinted by state, one expanded at a time, nothing written before
// Save, the optional group below the compulsory one, and the Arabic vaccination report.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { VaccinationRecord } from "./VaccinationRecord.tsx";
import { clinicToday as localToday } from "../../lib/clinic-clock.ts";
import { VaccinationReport } from "./VaccinationSheet.tsx";
import { VaccinationsButton } from "./VaccinationsButton.tsx";
import { printedSheets } from "../visits/print-simulation.ts";
import type { EntryState, RecordRow, VaccinationRecord as Record_ } from "./vaccinations-api.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const dose = (code: string, nameAr: string, abbr: string) => ({ code, series: code.split("_")[0]!, abbr, nameEn: code, nameAr, doseEn: "Dose 1", doseAr: "الجرعة الأولى" });
const given = (doseKey: string, kind: "COMPULSORY" | "OPTIONAL", givenOn: string): EntryState => ({
  doseKey, kind, vaccineName: doseKey, dueOn: null, given: true, givenOn, givenAt: "MOH_OFFICE", nextDoseOn: null, reason: null, recordedBy: "د. سارة", recordedAt: "2025-11-14T09:00:00.000Z",
});
const row = (doseKey: string, over: Partial<RecordRow> = {}): RecordRow => ({
  doseKey, kind: "COMPULSORY", dose: dose(doseKey, "الدرن", "BCG"), vaccineName: doseKey, dueOn: "2026-01-14", suggestedNextDoseOn: null, overdue: false, current: null, trail: [], ...over,
});
const RECORD: Record_ = {
  patientId: "p1", dateOfBirth: "2025-09-14",
  schedule: { source: "VACSERA vaccination schedule poster", publication: "retrieved 2026-11-14", version: "v1", citation: "VACSERA vaccination schedule poster, retrieved 2026-11-14" },
  optionalVaccines: [dose("PCV_1", "المكورات الرئوية", "PCV")],
  rows: [
    row("BCG", { overdue: true }),
    row("OPV_1", { dose: dose("OPV_1", "شلل الأطفال بالفم", "OPV"), current: given("OPV_1", "COMPULSORY", "2025-11-14"),
      trail: [given("OPV_1", "COMPULSORY", "2025-11-13"), { ...given("OPV_1", "COMPULSORY", "2025-11-14"), reason: "Date misread", recordedAt: "2025-11-15T09:00:00.000Z" }] }),
    row("MMR_1", { dose: dose("MMR_1", "الحصبة", "MMR"), dueOn: "2099-09-14" }),
    row("opt:PCV_1", { kind: "OPTIONAL", dose: dose("PCV_1", "المكورات الرئوية", "PCV"), dueOn: null, current: given("opt:PCV_1", "OPTIONAL", "2025-11-20") }),
    row("opt:ROTA_1", { kind: "OPTIONAL", dose: dose("ROTA_1", "الروتا", "Rota"), dueOn: null }),
  ],
  overdueCount: 1,
};

function renderRecord(readOnly: boolean) {
  const fetchMock = vi.fn(async (_path: string, _init?: RequestInit) => json(RECORD));
  const onRecord = vi.fn();
  render(<LocaleProvider><VaccinationRecord authFetch={(path, init) => fetchMock(path, init)} record={RECORD} readOnly={readOnly} onRecord={onRecord} /></LocaleProvider>);
  return { fetchMock, onRecord };
}

afterEach(() => {
  cleanup(); vi.restoreAllMocks();
  document.querySelectorAll("#print-root").forEach((root) => root.remove());
  delete document.body.dataset["printSheet"];
});

describe("the vaccination record", () => {
  test("each row is tinted by its state: green given, red overdue, none upcoming; the overdue count sits at the top", () => {
    renderRecord(false);
    const tint = (key: string) => screen.getByTestId(`vaccination-row-${key}`).className;
    expect(tint("OPV_1")).toContain("bg-success-soft");
    expect(tint("BCG")).toContain("bg-danger-soft");
    expect(tint("MMR_1")).not.toMatch(/success-soft|danger-soft/);
    expect(screen.getByTestId("vaccination-record").firstElementChild?.getAttribute("data-testid")).toBe("vaccinations-overdue-count");
    expect(screen.getByTestId("vaccination-overdue-BCG")).toBeTruthy();
  });

  test("tapping a row expands it in place with its dates and who saved it; only one row is expanded at a time", () => {
    renderRecord(true);
    expect(screen.queryByTestId("vaccination-details-OPV_1")).toBeNull();
    fireEvent.click(screen.getByTestId("vaccination-toggle-OPV_1"));
    expect(screen.getByTestId("vaccination-saved-by-OPV_1").textContent).toContain("د. سارة");
    fireEvent.click(screen.getByTestId("vaccination-toggle-BCG"));
    expect(screen.getByTestId("vaccination-details-BCG")).toBeTruthy();
    expect(screen.queryByTestId("vaccination-details-OPV_1")).toBeNull();
  });

  test("ticking an overdue dose expands it with today and this clinic, and nothing is written until Save", async () => {
    const { fetchMock, onRecord } = renderRecord(false);
    fireEvent.click(screen.getByTestId("vaccination-given-BCG"));
    expect((screen.getByTestId("vaccination-given-on-BCG") as HTMLInputElement).value).toBe(localToday());
    expect((screen.getByTestId("vaccination-place-BCG") as HTMLSelectElement).value).toBe("THIS_CLINIC");
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("vaccination-save-BCG"));
    await waitFor(() => expect(onRecord).toHaveBeenCalledWith(RECORD));
    const [path, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(path).toBe("/api/patients/p1/vaccinations/entries");
    expect(JSON.parse(String(init.body))).toEqual({ doseKey: "BCG", vaccineName: "BCG", dueOn: "2026-01-14", given: true, givenOn: localToday(), givenAt: "THIS_CLINIC", nextDoseOn: null });
  });

  test("a saved dose cannot be unticked, and collapsing an unsaved tick discards it", () => {
    renderRecord(false);
    expect((screen.getByTestId("vaccination-given-OPV_1") as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId("vaccination-given-MMR_1"));
    fireEvent.click(screen.getByTestId("vaccination-toggle-MMR_1"));
    expect((screen.getByTestId("vaccination-given-MMR_1") as HTMLInputElement).checked).toBe(false);
  });

  test("Q5: changing a saved dose asks for a reason, sends it, and the trail shows each reason", async () => {
    const { fetchMock } = renderRecord(false);
    fireEvent.click(screen.getByTestId("vaccination-toggle-OPV_1"));
    fireEvent.change(screen.getByTestId("vaccination-next-OPV_1"), { target: { value: "2026-01-20" } });
    expect((screen.getByTestId("vaccination-save-OPV_1") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId("vaccination-reason-OPV_1"), { target: { value: "Next dose moved" } });
    fireEvent.click(screen.getByTestId("vaccination-save-OPV_1"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body)).reason).toBe("Next dose moved");
    fireEvent.click(screen.getByText(/السجل \(2\)/));
    expect(screen.getByTestId("vaccination-trail-reason").textContent).toContain("Date misread");
  });

  test("a first save asks for no reason", () => {
    renderRecord(false);
    fireEvent.click(screen.getByTestId("vaccination-given-BCG"));
    expect(screen.queryByTestId("vaccination-reason-BCG")).toBeNull();
  });

  test("optional vaccines are their own group below the compulsory ones, with add-a-vaccine at its end", async () => {
    const { fetchMock } = renderRecord(false);
    const optional = screen.getByTestId("vaccinations-optional");
    expect(within(optional).getByTestId("vaccination-row-opt:PCV_1")).toBeTruthy();
    expect(within(screen.getByTestId("vaccinations-compulsory")).queryByTestId("vaccination-row-opt:PCV_1")).toBeNull();
    expect(optional.lastElementChild?.getAttribute("data-testid")).toBe("vaccination-add-optional");
    fireEvent.change(screen.getByTestId("vaccination-optional-pick"), { target: { value: "OTHER" } });
    expect((screen.getByTestId("vaccination-add") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId("vaccination-other-name"), { target: { value: "Typhoid" } });
    fireEvent.click(screen.getByTestId("vaccination-add"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body)).doseKey).toMatch(/^opt:other:[0-9a-f-]{36}$/);
  });

  test("reception reads: rows expand, but no checkbox, input, save or add", () => {
    renderRecord(true);
    expect((screen.getByTestId("vaccination-given-BCG") as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId("vaccination-toggle-BCG"));
    expect(screen.queryByTestId("vaccination-save-BCG")).toBeNull();
    expect(screen.queryByTestId("vaccination-add-optional")).toBeNull();
  });

  test("without a birth date the record says what it needs", () => {
    render(<LocaleProvider><VaccinationRecord authFetch={async () => json({})} record={{ ...RECORD, dateOfBirth: null, rows: [] }} readOnly={false} onRecord={() => {}} /></LocaleProvider>);
    expect(screen.getByTestId("vaccinations-no-birth-date")).toBeTruthy();
  });
});

describe("the vaccination report", () => {
  test("Arabic and RTL, with the child, every compulsory dose with its state, the optional doses given, and what is due next", () => {
    render(<VaccinationReport record={RECORD} child={{ nameAr: "ليلى محمد", nameEn: null }} clinic={null} logo={null} today="2026-11-14" />);
    const sheet = screen.getByTestId("vaccination-report");
    expect([sheet.getAttribute("dir"), sheet.getAttribute("lang")]).toEqual(["rtl", "ar"]);
    expect(sheet.textContent).toContain("ليلى محمد");
    const compulsory = screen.getByTestId("vaccination-report-compulsory");
    expect(compulsory.querySelector('[data-dose="BCG"]')?.textContent).toContain("الدرن (BCG)");
    expect([...compulsory.querySelectorAll("tbody tr")].map((tr) => tr.getAttribute("data-state"))).toEqual(["overdue", "given", "upcoming"]);
    const optional = screen.getByTestId("vaccination-report-optional");
    expect([...optional.querySelectorAll("tr")].map((tr) => tr.getAttribute("data-dose"))).toEqual(["opt:PCV_1"]);
    expect([...screen.getByTestId("vaccination-report-next").querySelectorAll("li")].map((li) => li.getAttribute("data-dose"))).toEqual(["BCG", "MMR_1"]);
  });

  test("the paper carries the disclaimer, and not the schedule's source, which stays in the data file", () => {
    render(<VaccinationReport record={RECORD} child={null} clinic={null} logo={null} today="2026-11-14" />);
    expect(screen.getByTestId("vaccination-report-disclaimer").textContent).toBe("هذه الشهادة استرشادية فقط ولا تُعد مستندًا رسميًا يُقدَّم للجهات الرسمية");
    expect(screen.getByTestId("vaccination-report").textContent).not.toContain("VACSERA");
  });

  test("its button prints the report alone, even with the visit's sheets on the page", async () => {
    const visitRoot = Object.assign(document.createElement("div"), { id: "print-root" });
    visitRoot.innerHTML = '<article class="print-sheet" data-sheet="prescription"></article><article class="print-sheet" data-sheet="report"></article>';
    document.body.appendChild(visitRoot);
    let onPaper: string[] = [];
    vi.spyOn(window, "print").mockImplementation(() => { onPaper = printedSheets(); });
    const authFetch = async (path: string) => (path.includes("vaccinations") ? json(RECORD) : json({}, 404));
    render(<LocaleProvider><VaccinationsButton authFetch={authFetch} patientId="p1" canWrite printButton /></LocaleProvider>);
    fireEvent.click(await screen.findByTestId("vaccinations-print"));
    await waitFor(() => expect(onPaper).toEqual(["vaccinations"]));
    expect(document.body.dataset["printSheet"]).toBeUndefined();
    visitRoot.remove();
  });

  test("a report with no entry drops out of the general print, and prints when its own button asks", () => {
    const root = document.body.appendChild(Object.assign(document.createElement("div"), { id: "print-root" }));
    const blank = { ...RECORD, rows: RECORD.rows.map((r) => ({ ...r, current: null, trail: [] })) };
    render(<VaccinationReport record={blank} child={null} clinic={null} logo={null} today="2026-11-14" />, { container: root });
    expect(printedSheets()).toEqual([]);
    document.body.dataset["printSheet"] = "vaccinations";
    expect(printedSheets()).toEqual(["vaccinations"]);
    delete document.body.dataset["printSheet"];
    root.remove();
  });

  test("the drawer's header prints it: the sheet mounts in the print root and the print dialog opens", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    const authFetch = async (path: string) => (path.includes("vaccinations") ? json(RECORD) : path.startsWith("/api/patients/") ? json({ fullNameAr: "ليلى محمد", fullNameEn: null }) : json({}, 404));
    render(<LocaleProvider><VaccinationsButton authFetch={authFetch} patientId="p1" canWrite printButton /></LocaleProvider>);
    expect((await screen.findByTestId("vaccinations-overdue-badge")).textContent).toBe("1");
    fireEvent.click(screen.getByTestId("vaccinations-open"));
    fireEvent.click(await screen.findByTestId("vaccinations-drawer-print"));
    await waitFor(() => expect(print).toHaveBeenCalled());
    expect(screen.getByTestId("vaccinations-print")).toBeTruthy();
  });
});

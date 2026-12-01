// Ruled 2026-11-26: on the visit screen the patient's name opens their previous visits, each readable in full; a completed visit takes an
// addendum, append-only with its author and time, shown under it, the original text never edited; the dialog saves and closes.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import type { PatientHeader as PatientHeaderData } from "./draft-api.ts";
import { PatientHeader } from "./PatientHeader.tsx";
import { PatientHistoryModal } from "./PatientHistoryModal.tsx";
import { VisitAddenda } from "./VisitAddenda.tsx";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const ADDENDUM = { id: "ad1", body: "Culture negative; antibiotics stopped.", authorName: "د. هشام", createdAt: "2026-11-20T10:00:00.000Z" };
const HISTORY = [
  { id: "v1", appointmentId: "a-old", visitDate: "2026-10-01", doctorId: "d1", doctorName: "د. هشام", serviceName: "كشف", status: "COMPLETED", followUpDate: null },
  { id: "v0", appointmentId: "a-now", visitDate: "2026-11-26", doctorId: "d1", doctorName: "د. هشام", serviceName: "كشف", status: "DRAFT", followUpDate: null },
];
afterEach(cleanup);

describe("addenda under a visit", () => {
  test("listed with author and date, and a completed visit takes a new one, saved and shown with the box cleared", async () => {
    let saved = [ADDENDUM];
    const authFetch = vi.fn(async (_path: string, init: RequestInit = {}) => {
      if (init.method === "POST") { saved = [...saved, { ...ADDENDUM, id: "ad2", body: JSON.parse(String(init.body)).body }]; return json(saved, 201); }
      return json(saved);
    });
    render(<LocaleProvider><VisitAddenda authFetch={authFetch} appointmentId="a-old" visitId="v1" canAdd /></LocaleProvider>);
    const first = await screen.findByTestId("addendum-ad1");
    expect(first.textContent).toContain("Culture negative; antibiotics stopped.");
    expect(first.textContent).toContain("د. هشام");
    expect(first.textContent).toContain("2026");
    fireEvent.change(screen.getByTestId("addendum-body"), { target: { value: "Seen again; settled." } });
    fireEvent.click(screen.getByTestId("addendum-save"));
    expect((await screen.findByTestId("addendum-ad2")).textContent).toContain("Seen again; settled.");
    const post = authFetch.mock.calls.find(([, init]) => init?.method === "POST")!;
    expect(post[0]).toBe("/api/appointments/a-old/visit/v1/addenda");
    expect((screen.getByTestId("addendum-body") as HTMLTextAreaElement).value).toBe("");
  });

  test("a visit not completed, or a reader who may not write, gets the list and no box", async () => {
    render(<LocaleProvider><VisitAddenda authFetch={async () => json([ADDENDUM])} appointmentId="a-old" visitId="v1" canAdd={false} /></LocaleProvider>);
    await screen.findByTestId("addendum-ad1");
    expect(screen.queryByTestId("addendum-body")).toBeNull();
  });
});

describe("the patient's previous visits", () => {
  test("listed without the visit in progress; opening one shows it in full, and «إغلاق» closes the dialog", async () => {
    const onClose = vi.fn();
    const authFetch = vi.fn(async (_path: string) => json(HISTORY));
    render(<LocaleProvider><PatientHistoryModal authFetch={authFetch} patientId="p1" patientName="مريم حسن" currentAppointmentId="a-now" onClose={onClose}
      renderVisit={(appointmentId) => <p data-testid="full-visit">{appointmentId}</p>} /></LocaleProvider>);
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("مريم حسن");
    const rows = await within(dialog).findAllByTestId(/^history-visit-/);
    expect(rows.map((row) => row.getAttribute("data-testid"))).toEqual(["history-visit-v1"]);
    expect(authFetch.mock.calls.map(([path]) => path)).toEqual(["/api/patients/p1/visits"]);
    fireEvent.click(rows[0]!);
    expect((await screen.findByTestId("full-visit")).textContent).toBe("a-old");
    const close = within(dialog).getByTestId("history-close");
    expect(close.textContent).toBe("إغلاق");
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalled();
  });

  test("the patient's name on the visit screen is the link that opens them", async () => {
    const header = { patientId: "p1", fullNameAr: "مريم حسن", fullNameEn: null, dateOfBirth: "1990-04-02", gender: "FEMALE", phoneE164: "+201000000000", allergies: [],
      allergiesReviewedAt: null, coverage: { standing: "NONE" }, visitCount: 2, lastVisitAt: null, missingIntakeFields: [] } as unknown as PatientHeaderData;
    const onOpenHistory = vi.fn();
    render(<LocaleProvider><PatientHeader authFetch={vi.fn(async () => json([]))} appointmentId="a-now" header={header} onReload={vi.fn()} status="IN_CONSULTATION"
      visitDate={new Date("2026-11-26T09:00:00Z")} onOpenHistory={onOpenHistory} /></LocaleProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "مريم حسن" }));
    await waitFor(() => expect(onOpenHistory).toHaveBeenCalledTimes(1));
  });
});

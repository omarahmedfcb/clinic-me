// DESIGN-SYSTEM.md v2 stage 3a: the patients list and the patient file in the v2 language: a banded table with initials and paging,
// an empty state whose action only a writer sees, status pills in the history, and the edit form's save in the sticky action bar.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const PATIENT = {
  id: "p1", fullNameAr: "Mona Adel", fullNameEn: null, phoneE164: "+201000000000", dateOfBirth: "1986-01-01", dateOfBirthEstimated: false,
  status: "ACTIVE", secondaryPhone: null, gender: "FEMALE", nationalId: null, nationality: null, passportNumber: null, governorate: null,
  referralSource: null, email: null, address: null, notes: null, relationshipToContact: "SELF", mergedIntoPatientId: null,
  createdAt: "2026-01-01T00:00:00.000Z", missingIntakeFields: [],
};
const recent = (index: number) => ({ ...PATIENT, id: `p${index}`, fullNameAr: `Mona Adel ${index}`, insurance: null, lastSeenAt: null });
let book: { patients: unknown[]; total: number } = { patients: [], total: 0 };
let permissions: Record<string, string> = {};
const authFetch = vi.fn(async (path: string): Promise<Response> => {
  if (path.startsWith("/api/patients/recent")) return json(book);
  if (path.includes("/household")) return json({ household: null });
  if (path.includes("/balance")) return json({ outstandingMinor: 0, paymentCount: 0 });
  if (path.includes("/appointments")) return json([{ id: "a1", scheduledStart: "2026-11-01T08:00:00Z", status: "COMPLETED", source: "RECEPTION", doctorId: "d1", doctorName: "Dr. Amal", serviceName: null }]);
  if (path.includes("/visits")) return json([]);
  if (path.includes("/insurance")) return json({}, 403);
  return json(PATIENT);
});

vi.mock("../auth/session.tsx", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("../auth/session.tsx");
  return { ...actual, useSession: () => ({ me: { permissions, currency: "EGP" }, authFetch }) };
});
const { PatientsPage } = await import("./PatientsPage.tsx");
const { PatientDetailPage } = await import("./PatientDetailPage.tsx");

afterEach(() => { cleanup(); permissions = {}; });
const withLocale = (node: React.ReactNode) => render(<LocaleProvider>{node}</LocaleProvider>);

describe("the patients list, v2", () => {
  test("is a banded table whose rows carry the patient's initials, paged by the v2 pagination", async () => {
    book = { patients: [recent(1), recent(2)], total: 60 };
    permissions = { "patients.write": "full" };
    withLocale(<PatientsPage onOpen={() => {}} />);
    await screen.findByText("Mona Adel 1");
    const table = screen.getByRole("table");
    expect(table.querySelector("thead tr")?.className).toContain("bg-surface-sunken");
    expect(within(table).getAllByTestId("avatar-initials").map((node) => node.textContent)).toEqual(["M1", "M2"]);
    expect(within(screen.getByTestId("patients-pagination")).getByTestId("pagination-summary").textContent).toContain("60");
  });

  test("an empty book offers a writer its action and a reader none", async () => {
    book = { patients: [], total: 0 };
    permissions = { "patients.write": "full" };
    withLocale(<PatientsPage onOpen={() => {}} />);
    expect(await screen.findByTestId("patients-new-empty")).toBeTruthy();
    expect(screen.getByTestId("empty-state-icon")).toBeTruthy();
    cleanup();
    permissions = { "patients.write": "none" };
    withLocale(<PatientsPage onOpen={() => {}} />);
    await screen.findByTestId("empty-state-icon");
    expect(screen.queryByTestId("patients-new-empty")).toBeNull();
  });
});

describe("the patient file, v2", () => {
  test("opens on an identity card with initials, beside a history whose statuses are pills", async () => {
    withLocale(<PatientDetailPage patientId="p1" onBack={() => {}} />);
    const identity = await screen.findByTestId("patient-identity");
    expect(within(identity).getByTestId("avatar-initials").textContent).toBe("MA");
    expect((await screen.findByTestId("status-pill")).getAttribute("data-status")).toBe("COMPLETED");
    expect(screen.getByTestId("patient-file-columns")).toBeTruthy();
  });

  test("the edit form saves from the sticky action bar", async () => {
    permissions = { "patients.write": "full" };
    withLocale(<PatientDetailPage patientId="p1" onBack={() => {}} />);
    fireEvent.click(await screen.findByTestId("edit-patient-button"));
    expect(within(await screen.findByTestId("action-bar")).getByTestId("save-patient")).toBeTruthy();
  });
});

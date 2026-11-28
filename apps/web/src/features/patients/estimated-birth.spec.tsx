// Ruled 2026-11-28: a birth date derived from an age shows «تاريخ ميلاد تقديري» beside it until a real date is entered, and saving
// the patient's other fields does not count as entering one: the form sends the date only when it changed.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { EditPatientCard } from "./EditPatientCard.tsx";
import type { PatientProfile } from "./patients-api.ts";

const PATIENT = {
  id: "p1", fullNameAr: "هالة يوسف", fullNameEn: null, phoneE164: "+201000000000", dateOfBirth: "1986-01-01", dateOfBirthEstimated: true,
  status: "ACTIVE", secondaryPhone: null, gender: "FEMALE", nationalId: null, nationality: null, passportNumber: null, governorate: null,
  referralSource: null, email: null, address: null, notes: null, relationshipToContact: "SELF", mergedIntoPatientId: null,
  createdAt: "2026-01-01T00:00:00.000Z", missingIntakeFields: ["nationality"],
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
let patient: Record<string, unknown> = PATIENT;
const authFetch = vi.fn(async (path: string, _init?: RequestInit): Promise<Response> => {
  if (path.includes("/household")) return json({ household: null });
  if (path.includes("/balance")) return json({ outstandingMinor: 0, paymentCount: 0 });
  if (path.includes("/appointments") || path.includes("/visits")) return json([]);
  if (path.includes("/insurance")) return json({}, 403);
  return json(patient);
});

vi.mock("../auth/session.tsx", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("../auth/session.tsx");
  return { ...actual, useSession: () => ({ me: { permissions: {} }, authFetch }) };
});
const { PatientDetailPage } = await import("./PatientDetailPage.tsx");

afterEach(() => { cleanup(); authFetch.mockClear(); patient = PATIENT; });

describe("an estimated birth date", () => {
  test("is marked «تاريخ ميلاد تقديري» on the patient card", async () => {
    render(<LocaleProvider><PatientDetailPage patientId="p1" onBack={() => {}} /></LocaleProvider>);
    expect((await screen.findByTestId("birth-date-estimated")).textContent).toBe("تاريخ ميلاد تقديري");
  });

  test("a real birth date carries no mark", async () => {
    patient = { ...PATIENT, dateOfBirth: "1986-05-12", dateOfBirthEstimated: false };
    render(<LocaleProvider><PatientDetailPage patientId="p1" onBack={() => {}} /></LocaleProvider>);
    await screen.findByText("هالة يوسف");
    expect(screen.queryByTestId("birth-date-estimated")).toBeNull();
  });

  test("saving the patient without touching the date does not send it, so the mark stays", async () => {
    const save = vi.fn(async (_path: string, _init?: RequestInit) => json(PATIENT));
    render(<LocaleProvider><EditPatientCard authFetch={save} patient={PATIENT as unknown as PatientProfile} onSaved={() => {}} onCancel={() => {}} /></LocaleProvider>);
    fireEvent.click(screen.getByTestId("save-patient"));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(JSON.parse(String(save.mock.calls[0]?.[1]?.body))).not.toHaveProperty("dateOfBirth");
  });
});

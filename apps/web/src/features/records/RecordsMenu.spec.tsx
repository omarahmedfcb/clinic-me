// CHARTS-DESIGN §11.0, ruled 2026-11-18: one gate, the specialties assigned to the doctor; a button for each such record, for any patient;
// no «other records». The founder's cases: an obstetrician with any patient, an ophthalmologist, a doctor assigned two specialties.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";

let me: { role: string; membershipId: string; permissions: Record<string, string> } = { role: "DOCTOR", membershipId: "m1", permissions: { "visits.readContent": "full" } };
vi.mock("../auth/session.tsx", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("../auth/session.tsx");
  const session = () => ({ me, authFetch: async () => new Response("{}") });
  return { ...actual, useSession: session, useOptionalSession: session };
});
const { RecordsMenu } = await import("./RecordsMenu.tsx");

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

// Waits for the expected buttons rather than a fixed time: CI's first render is slower than a laptop's (a 30 ms sleep failed there).
async function header(specialties: string[], patient: { gender: string; dateOfBirth: string }, expected: string[]): Promise<void> {
  const authFetch = vi.fn(async (path: string) => (path === "/api/doctors"
    ? json([{ id: "d1", membershipId: "m1", specialties }, { id: "d2", membershipId: "m2", specialties: ["OBGYN", "PAEDIATRICS", "OPHTHALMOLOGY"] }])
    : json({ id: "p1", fullNameAr: "مريض", ...patient, patientId: "p1", rows: [], overdueCount: 0 })));
  render(<LocaleProvider><RecordsMenu authFetch={authFetch} patientId="p1" /></LocaleProvider>);
  const shown = () => [...document.querySelectorAll("[data-testid$='-open']")].map((element) => element.getAttribute("data-testid") ?? "");
  await waitFor(() => expect(shown()).toEqual(expected));
}

afterEach(() => { cleanup(); me = { role: "DOCTOR", membershipId: "m1", permissions: { "visits.readContent": "full" } }; });

describe("the records in the patient header", () => {
  test("an obstetrician sees the pregnancy button for any patient, a man of 24 included", async () => {
    await header(["OBGYN"], { gender: "MALE", dateOfBirth: "2002-05-01" }, ["record-pregnancy-open"]);
  });

  test("an ophthalmologist sees only the eye button", async () => {
    await header(["OPHTHALMOLOGY"], { gender: "FEMALE", dateOfBirth: "1996-03-02" }, ["record-eyes-open"]);
  });

  test("a doctor assigned two specialties sees two buttons", async () => {
    await header(["OBGYN", "OPHTHALMOLOGY"], { gender: "FEMALE", dateOfBirth: "1996-03-02" }, ["record-pregnancy-open", "record-eyes-open"]);
  });

  test("reception, holding no clinical read, sees no record button and asks for nothing", async () => {
    me = { role: "RECEPTIONIST", membershipId: "m3", permissions: { "visits.readContent": "none" } };
    const authFetch = vi.fn(async () => json([]));
    render(<LocaleProvider><RecordsMenu authFetch={authFetch} patientId="p1" /></LocaleProvider>);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByTestId("records-menu")).toBeNull();
    expect(authFetch).not.toHaveBeenCalled();
  });
});

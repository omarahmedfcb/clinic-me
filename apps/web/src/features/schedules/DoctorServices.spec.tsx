// Ruled 2026-11-19: the booking dialog asks for the chosen doctor's services only, and the doctor's record saves ticked services,
// all ticked as "every service".
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { DoctorServicesSection } from "./DoctorServicesSection.tsx";

vi.mock("../auth/session.tsx", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("../auth/session.tsx");
  return { ...actual, useSession: () => ({ me: { permissions: {} }, authFetch: async () => new Response("[]") }) };
});
const { BookAppointmentDialog } = await import("../booking/BookAppointmentDialog.tsx");

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const service = (id: string) => ({ id, nameAr: `svc ${id}`, nameEn: `svc ${id}`, type: "CONSULTATION", durationMinutes: 20, priceMinor: 100, isActive: true });

afterEach(cleanup);

describe("the booking dialog lists only the chosen doctor's services", () => {
  test("it asks the API for the pinned doctor's services and offers exactly those", async () => {
    const authFetch = vi.fn(async (path: string) => (path.startsWith("/api/services") ? json([service("s1")]) : json([])));
    render(
      <LocaleProvider>
        <BookAppointmentDialog open onOpenChange={() => {}} doctors={[{ id: "d1", fullName: "Dr One", isActive: true } as never]}
          pinnedDoctorId="d1" busy={false} authFetch={authFetch} onBook={() => {}} />
      </LocaleProvider>,
    );
    await waitFor(() => expect(authFetch).toHaveBeenCalledWith("/api/services?doctorId=d1"));
    expect(authFetch).not.toHaveBeenCalledWith("/api/services");
    expect(await screen.findByRole("option", { name: /svc s1/ })).toBeTruthy();
  });
});

describe("the services this doctor offers, on their record", () => {
  const services = [service("s1"), service("s2")].map(({ id, nameAr, nameEn }) => ({ id, nameAr, nameEn }));
  const harness = (view: { offersAll: boolean; serviceIds: string[] }) => {
    const sent: unknown[] = [];
    const authFetch = vi.fn(async (_path: string, init?: RequestInit) => {
      if (init?.method === "PUT") {
        const body = JSON.parse(String(init.body)) as { serviceIds: string[] };
        sent.push(body);
        return json({ offersAll: body.serviceIds.length === 0, serviceIds: body.serviceIds.length === 0 ? services.map((s) => s.id) : body.serviceIds, services });
      }
      return json({ ...view, services });
    });
    render(<LocaleProvider><DoctorServicesSection authFetch={authFetch} doctorId="d1" readOnly={false} /></LocaleProvider>);
    return { sent, authFetch };
  };

  test("an un-narrowed doctor shows every service ticked, and saving that sends the empty set, meaning all", async () => {
    const { sent } = harness({ offersAll: true, serviceIds: ["s1", "s2"] });
    expect((await screen.findByTestId("doctor-service-s1") as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByTestId("doctor-services-save"));
    await waitFor(() => expect(sent).toEqual([{ serviceIds: [] }]));
  });

  test("unticking a service saves only the ticked ones; unticking every one cannot be saved", async () => {
    const { sent } = harness({ offersAll: true, serviceIds: ["s1", "s2"] });
    fireEvent.click(await screen.findByTestId("doctor-service-s2"));
    fireEvent.click(screen.getByTestId("doctor-services-save"));
    await waitFor(() => expect(sent).toEqual([{ serviceIds: ["s1"] }]));
    fireEvent.click(screen.getByTestId("doctor-service-s1"));
    expect((screen.getByTestId("doctor-services-save") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("doctor-services-none")).toBeTruthy();
  });
});

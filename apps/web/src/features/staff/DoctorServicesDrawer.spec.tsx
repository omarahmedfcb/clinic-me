// The founder's path from the #305 preview (2026-11-20): the admin ticks a doctor's services in the staff drawer and presses the drawer's
// own «حفظ»; reception's booking dialog, opened next, lists exactly the new set. One fake server holds the doctor's set for both screens.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { SessionProvider, type CurrentUser } from "../auth/session.tsx";
import { SlotDialog } from "../appointments/SlotDialog.tsx";
import { StaffPage } from "./StaffPage.tsx";

const ADMIN: CurrentUser = {
  user: { id: "u1", fullName: "Admin", phoneE164: "+201000000000", email: null, locale: null },
  membershipId: "m1", tenantId: "t1", currency: "EGP", role: "ADMIN", memberships: [],
  permissions: { "users.manage": "full", "doctorSchedules.manage": "full" },
};
const DESK: CurrentUser = { ...ADMIN, membershipId: "m2", role: "RECEPTIONIST", permissions: { "appointments.write": "full", "appointments.read": "full" } };

const DINA = {
  membershipId: "m3", userId: "u3", fullName: "Dina", phoneE164: "+201222222222", role: "DOCTOR", status: "ACTIVE", lastLoginAt: null,
  mustChangePassword: false, canResetPassword: true, doctorId: "d1", hasPhoto: false, isHumanSupport: false,
};
const DINA_RECORD = {
  id: "d1", membershipId: "m3", fullName: "Dina", title: "Dr.", specialty: "Paediatrics", specialties: [], licenseNumber: "L1", licenseExpiry: null, roomNumber: null,
  printedName: null, hasPhoto: false, printedNameEn: null, profileLinesAr: [], profileLinesEn: [], syndicateNumber: null, mayAdjustPrices: false,
  priceAdjustmentCapPercent: null, priceAdjustmentCapMinor: null, collectsPayments: false, hasSignature: false, hasStamp: false, isActive: true, futureAppointmentCount: 0,
};
const ALL = ["consult", "followup", "vaccine", "chronic"].map((id) => ({
  id, nameAr: `svc-${id}`, nameEn: `svc-${id}`, type: "CONSULTATION", durationMinutes: 20, bufferMinutes: 0, priceMinor: 100, isActive: true, futureAppointmentCount: 0,
}));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function server() {
  let offered: string[] = ["consult", "vaccine"];
  const puts: unknown[] = [];
  const view = () => ({ offersAll: false, serviceIds: offered, services: ALL.map(({ id, nameAr, nameEn }) => ({ id, nameAr, nameEn })) });
  const handle = async (input: string, init?: RequestInit): Promise<Response> => {
    const path = String(input);
    if (path === "/api/staff") return json([DINA]);
    if (path === "/api/doctors/d1") return json(DINA_RECORD);
    if (path === "/api/doctors/d1/schedule/services" && init?.method === "PUT") {
      const body = JSON.parse(String(init.body)) as { serviceIds: string[] };
      puts.push(body);
      offered = body.serviceIds.length === 0 ? ALL.map((s) => s.id) : body.serviceIds;
      return json(view());
    }
    if (path === "/api/doctors/d1/schedule/services") return json(view());
    if (path === "/api/services?doctorId=d1") return json(ALL.filter((s) => offered.includes(s.id)));
    if (path.startsWith("/api/availability")) return json({ slots: [] });
    return json([]);
  };
  return { handle, puts };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the admin edits a doctor's services from the staff drawer (ruled 2026-11-20)", () => {
  test("the drawer's own save sends them, and reception's booking dialog lists the new set on its next open", async () => {
    const backend = server();
    vi.stubGlobal("fetch", vi.fn(backend.handle));
    render(
      <LocaleProvider>
        <SessionProvider initialToken="token" initialMe={ADMIN} onSignedOut={() => {}}>
          <StaffPage />
        </SessionProvider>
      </LocaleProvider>,
    );
    fireEvent.click(await screen.findByTestId("edit-m3"));
    const followUp = (await screen.findByTestId("doctor-service-followup")) as HTMLInputElement;
    expect(followUp.checked).toBe(false);
    fireEvent.click(followUp);
    fireEvent.click(screen.getByTestId("person-save"));
    await waitFor(() => expect(backend.puts).toEqual([{ serviceIds: ["consult", "vaccine", "followup"] }]));
    cleanup();

    render(
      <LocaleProvider>
        <SessionProvider initialToken="token" initialMe={DESK} onSignedOut={() => {}}>
          <SlotDialog authFetch={(path, init) => backend.handle(path, init)} date="2026-12-01" doctors={[{ id: "d1", name: "Dina" }]}
            moving={null} onClose={() => {}} onDone={() => {}} />
        </SessionProvider>
      </LocaleProvider>,
    );
    await waitFor(() => {
      const options = [...screen.getByTestId("slot-service").querySelectorAll("option")].map((o) => o.value).filter(Boolean);
      expect(options.sort()).toEqual(["consult", "followup", "vaccine"]);
    });
  });

  test("the drawer cannot be saved with every service unticked", async () => {
    vi.stubGlobal("fetch", vi.fn(server().handle));
    render(
      <LocaleProvider>
        <SessionProvider initialToken="token" initialMe={ADMIN} onSignedOut={() => {}}>
          <StaffPage />
        </SessionProvider>
      </LocaleProvider>,
    );
    fireEvent.click(await screen.findByTestId("edit-m3"));
    fireEvent.click(await screen.findByTestId("doctor-service-consult"));
    fireEvent.click(screen.getByTestId("doctor-service-vaccine"));
    expect((screen.getByTestId("person-save") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("doctor-services-none")).toBeTruthy();
  });
});

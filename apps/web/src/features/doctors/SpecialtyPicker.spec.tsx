// Release F1: the picker offers all eleven, keeps the order picked, says when none is picked, and the drawer saves the list in order.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { SessionProvider, type CurrentUser } from "../auth/session.tsx";
import { DoctorDetailDrawer } from "./DoctorDetailDrawer.tsx";
import type { Doctor } from "./doctors-api.ts";
import { SPECIALTY_CODES, SpecialtyPicker } from "./SpecialtyPicker.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Harness({ onChange }: { onChange: (next: string[]) => void }) {
  const [selected, setSelected] = useState<string[]>([]);
  return <SpecialtyPicker selected={selected} disabled={false} onChange={(next) => { setSelected(next); onChange(next); }} />;
}

describe("the specialty picker (release F1)", () => {
  test("offers all eleven, says when none is picked, and keeps the order picked", () => {
    const onChange = vi.fn();
    render(<LocaleProvider><Harness onChange={onChange} /></LocaleProvider>);
    for (const code of SPECIALTY_CODES) expect(screen.getByTestId(`specialty-${code}`)).toBeDefined();
    expect(screen.getByTestId("specialty-none")).toBeDefined();
    fireEvent.click(screen.getByTestId("specialty-ENT"));
    fireEvent.click(screen.getByTestId("specialty-DERMATOLOGY"));
    expect(onChange).toHaveBeenLastCalledWith(["ENT", "DERMATOLOGY"]);
    expect(screen.queryByTestId("specialty-none")).toBeNull();
    fireEvent.click(screen.getByTestId("specialty-ENT"));
    expect(onChange).toHaveBeenLastCalledWith(["DERMATOLOGY"]);
  });

  test("the drawer saves the list in the order picked", async () => {
    const me: CurrentUser = {
      user: { id: "u1", fullName: "Admin", phoneE164: "+201000000000", email: null, locale: null },
      membershipId: "m1", tenantId: "t1", currency: "EGP", role: "ADMIN", memberships: [], permissions: { "users.manage": "full" },
    };
    const doctor = {
      id: "d1", membershipId: "m3", fullName: "Hesham", title: "Dr.", specialty: "جلدية وتجميل", licenseNumber: "L1", licenseExpiry: null, roomNumber: null,
      printedName: null, hasPhoto: false, printedNameEn: null, syndicateNumber: null, specialties: [], mayAdjustPrices: false,
      priceAdjustmentCapPercent: null, priceAdjustmentCapMinor: null, collectsPayments: false, hasSignature: false, hasStamp: false, isActive: true, futureAppointmentCount: 0,
    } as unknown as Doctor;
    const fetchMock = vi.fn(async (_path: string, init?: RequestInit) =>
      new Response(JSON.stringify(init?.method === "PATCH" ? doctor : {}), { status: init?.method === "PATCH" ? 200 : 404, headers: { "content-type": "application/json" } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(
      <LocaleProvider>
        <SessionProvider initialToken="token" initialMe={me} onSignedOut={() => {}}>
          <DoctorDetailDrawer doctor={doctor} onClose={() => {}} onSaved={() => {}} canManage />
        </SessionProvider>
      </LocaleProvider>,
    );
    fireEvent.click(await screen.findByTestId("specialty-DERMATOLOGY"));
    fireEvent.click(screen.getByTestId("specialty-PAEDIATRICS"));
    fireEvent.click(screen.getByRole("button", { name: /حفظ|Save/ }));
    await waitFor(() => {
      const patch = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH");
      expect(JSON.parse((patch as [string, RequestInit])[1].body as string)).toEqual({ specialties: ["DERMATOLOGY", "PAEDIATRICS"] });
    });
  });
});

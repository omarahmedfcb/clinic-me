// Release C: the doctor drawer edits the free lines printed under the name, one per row, at most five per language.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { SessionProvider, type CurrentUser } from "../auth/session.tsx";
import { DoctorDetailDrawer } from "./DoctorDetailDrawer.tsx";
import type { Doctor } from "./doctors-api.ts";

const ME: CurrentUser = {
  user: { id: "u1", fullName: "Admin", phoneE164: "+201000000000", email: null, locale: null },
  membershipId: "m1", tenantId: "t1", currency: "EGP", role: "ADMIN", memberships: [], permissions: { "users.manage": "full", "doctorProfile.manage": "full" },
};

const DOCTOR: Doctor = {
  id: "d1", membershipId: "m3", fullName: "Hesham", title: "Dr.", specialty: "Dermatology", licenseNumber: "L1", licenseExpiry: null, roomNumber: null,
  printedName: null, hasPhoto: false, printedNameEn: null, profileLinesAr: [], profileLinesEn: ["Consultant Dermatologist"], syndicateNumber: null,
  mayAdjustPrices: false, priceAdjustmentCapPercent: null, priceAdjustmentCapMinor: null, collectsPayments: false, hasSignature: false, hasStamp: false,
  isActive: true, futureAppointmentCount: 0, specialties: [],
};

function renderDrawer() {
  const fetchMock = vi.fn(async (_path: string, init?: RequestInit) =>
    new Response(JSON.stringify(init?.method === "PATCH" ? DOCTOR : {}), { status: init?.method === "PATCH" ? 200 : 404, headers: { "content-type": "application/json" } }),
  );
  vi.stubGlobal("fetch", fetchMock);
  render(
    <LocaleProvider>
      <SessionProvider initialToken="token" initialMe={ME} onSignedOut={() => {}}>
        <DoctorDetailDrawer doctor={DOCTOR} onClose={() => {}} onSaved={() => {}} canManage />
      </SessionProvider>
    </LocaleProvider>,
  );
  return fetchMock;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the doctor's profile lines in the drawer", () => {
  test("open on what is stored, and save the rows as lines, blank rows dropped", async () => {
    const fetchMock = renderDrawer();
    const en = (await screen.findByTestId("doctor-profile-lines-en")) as HTMLTextAreaElement;
    expect(en.value).toBe("Consultant Dermatologist");

    fireEvent.change(en, { target: { value: "Consultant Dermatologist\n\n  MD, Cairo University  " } });
    fireEvent.click(screen.getByTestId("doctor-save"));
    await waitFor(() => {
      const patch = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH");
      expect(JSON.parse((patch as [string, RequestInit])[1].body as string)).toEqual({ profileLinesEn: ["Consultant Dermatologist", "MD, Cairo University"] });
    });
  });

  test("a sixth line says so and the save is blocked", async () => {
    renderDrawer();
    fireEvent.change(await screen.findByTestId("doctor-profile-lines-ar"), { target: { value: "1\n2\n3\n4\n5\n6" } });
    expect((screen.getByTestId("doctor-save") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("doctor-profile-lines-ar").getAttribute("aria-invalid")).toBe("true");
  });
});

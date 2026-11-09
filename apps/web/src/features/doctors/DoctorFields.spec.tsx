// The doctor record's fields on the person screen: only what changed is patched, specialties in the order picked, profile
// lines as lines with blanks dropped, and a sixth line blocks the save.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { SessionProvider, type CurrentUser } from "../auth/session.tsx";
import { DoctorFields, useDoctorForm, type DoctorPatch } from "./DoctorFields.tsx";
import type { Doctor } from "./doctors-api.ts";

const ME: CurrentUser = {
  user: { id: "u1", fullName: "Admin", phoneE164: "+201000000000", email: null, locale: null },
  membershipId: "m1", tenantId: "t1", currency: "EGP", role: "ADMIN", memberships: [], permissions: { "users.manage": "full" },
};

const DOCTOR: Doctor = {
  id: "d1", membershipId: "m3", fullName: "Hesham", title: "Dr.", specialty: "Dermatology", licenseNumber: "L1", licenseExpiry: null, roomNumber: null,
  printedName: null, hasPhoto: false, printedNameEn: null, profileLinesAr: [], profileLinesEn: ["Consultant Dermatologist"], syndicateNumber: null,
  mayAdjustPrices: false, priceAdjustmentCapPercent: null, priceAdjustmentCapMinor: null, collectsPayments: false, hasSignature: false, hasStamp: false,
  isActive: true, futureAppointmentCount: 0, specialties: [],
};

function Harness({ onPatch }: { onPatch: (patch: DoctorPatch, valid: boolean) => void }) {
  const form = useDoctorForm(DOCTOR);
  return (
    <>
      <DoctorFields doctor={DOCTOR} form={form} canManage onImagesChanged={() => {}} />
      <button type="button" data-testid="take" onClick={() => onPatch(form.patch(), form.valid)}>take</button>
    </>
  );
}

function renderFields() {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
  const onPatch = vi.fn();
  render(
    <LocaleProvider>
      <SessionProvider initialToken="token" initialMe={ME} onSignedOut={() => {}}>
        <Harness onPatch={onPatch} />
      </SessionProvider>
    </LocaleProvider>,
  );
  return onPatch;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the doctor record's fields", () => {
  test("nothing changed is an empty patch", async () => {
    const onPatch = renderFields();
    await screen.findByTestId("doctor-fields");
    fireEvent.click(screen.getByTestId("take"));
    expect(onPatch).toHaveBeenLastCalledWith({}, true);
  });

  test("specialties are patched in the order picked", async () => {
    const onPatch = renderFields();
    fireEvent.click(await screen.findByTestId("specialty-DERMATOLOGY"));
    fireEvent.click(screen.getByTestId("specialty-PAEDIATRICS"));
    fireEvent.click(screen.getByTestId("take"));
    expect(onPatch).toHaveBeenLastCalledWith({ specialties: ["DERMATOLOGY", "PAEDIATRICS"] }, true);
  });

  test("profile lines open on what is stored, and are patched as lines, blank rows dropped", async () => {
    const onPatch = renderFields();
    const en = (await screen.findByTestId("doctor-profile-lines-en")) as HTMLTextAreaElement;
    expect(en.value).toBe("Consultant Dermatologist");
    fireEvent.change(en, { target: { value: "Consultant Dermatologist\n\n  MD, Cairo University  " } });
    fireEvent.click(screen.getByTestId("take"));
    expect(onPatch).toHaveBeenLastCalledWith({ profileLinesEn: ["Consultant Dermatologist", "MD, Cairo University"] }, true);
  });

  test("a sixth line says so and the form is not valid", async () => {
    const onPatch = renderFields();
    fireEvent.change(await screen.findByTestId("doctor-profile-lines-ar"), { target: { value: "1\n2\n3\n4\n5\n6" } });
    expect(screen.getByTestId("doctor-profile-lines-ar").getAttribute("aria-invalid")).toBe("true");
    fireEvent.click(screen.getByTestId("take"));
    expect(onPatch.mock.calls.at(-1)?.[1]).toBe(false);
  });
});

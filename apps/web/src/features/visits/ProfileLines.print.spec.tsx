// Release C: a doctor's free lines print under their name on the letterhead and above the signature — English when any were
// written, Arabic otherwise — and a doctor with none prints exactly as before.
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { ClinicIdentity, DoctorPrintIdentity } from "./clinic-identity-api.ts";
import { Letterhead, SignatureBlock } from "./print-blocks.tsx";

const CLINIC = { name: "Nile", address: "Cairo", phone: "+20222222222", secondaryPhone: null, taxRegistrationNumber: null, commercialRegisterNumber: null, email: null, whatsappPhone: null, printedWorkingHours: null, tagline: null, nameEn: "Nile Clinic", addressEn: null, hasLogo: false, printBranch: null } as ClinicIdentity;

const DOCTOR: DoctorPrintIdentity = {
  doctorId: "d1", printedName: "Hesham", printedNameEn: "Dr. Hesham Fawzy", title: "Dr.", syndicateNumber: null, licenseNumber: "L1",
  hasSignature: false, hasStamp: false, profileLinesEn: ["Consultant Dermatologist", "MD, Cairo University"], profileLinesAr: ["Arabic line"],
};

afterEach(cleanup);

describe("the doctor's profile lines on the sheets", () => {
  test("print under the name on the letterhead and the signature, in English when English was written", () => {
    render(<><Letterhead clinic={CLINIC} logo={null} doctor={DOCTOR} /><SignatureBlock doctor={DOCTOR} signature={null} stamp={null} /></>);
    for (const id of ["letterhead-profile-lines", "signature-profile-lines"]) {
      const lines = screen.getByTestId(id).textContent ?? "";
      expect(lines).toContain("Consultant Dermatologist");
      expect(lines).toContain("MD, Cairo University");
      expect(lines).not.toContain("Arabic line");
    }
    expect(screen.getByTestId("letterhead-profile-lines").previousElementSibling?.textContent).toBe("Dr. Hesham Fawzy");
  });

  test("print the Arabic lines when no English line was written", () => {
    render(<SignatureBlock doctor={{ ...DOCTOR, profileLinesEn: [] }} signature={null} stamp={null} />);
    expect(screen.getByTestId("signature-profile-lines").textContent).toBe("Arabic line");
  });

  test("a doctor with no lines prints as before: nothing under the name, no name added to the letterhead", () => {
    const plain = { ...DOCTOR, profileLinesEn: [], profileLinesAr: [] };
    render(<><Letterhead clinic={CLINIC} logo={null} doctor={plain} /><SignatureBlock doctor={plain} signature={null} stamp={null} /></>);
    expect(screen.queryByTestId("letterhead-profile-lines")).toBeNull();
    expect(screen.queryByTestId("signature-profile-lines")).toBeNull();
    expect(screen.getByText("Nile Clinic").closest("#print-letterhead")!.textContent).not.toContain("Dr. Hesham Fawzy");
  });
});

// Q3 (ruled 2026-11-01): a single-branch clinic's letterhead prints its own address, phones and hours, exactly as before; a
// multi-branch clinic's prints the selected branch's, under the clinic's own name and legal identity.
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { ClinicIdentity } from "./clinic-identity-api.ts";
import { Letterhead } from "./print-blocks.tsx";

const CLINIC: ClinicIdentity = {
  name: "عيادة النيل",
  address: "١٠ شارع النيل",
  phone: "+20222222222",
  secondaryPhone: null,
  taxRegistrationNumber: "123-456-789",
  commercialRegisterNumber: null,
  email: null,
  whatsappPhone: null,
  printedWorkingHours: "Sat–Thu 10–6",
  tagline: null,
  nameEn: "Nile Clinic",
  addressEn: "10 Nile St, Cairo",
  hasLogo: false,
};

afterEach(cleanup);

describe("the letterhead and the branch", () => {
  test("with no branch to print (a single-branch clinic), it prints the clinic's own address, phone and hours", () => {
    render(<Letterhead clinic={{ ...CLINIC, printBranch: null }} logo={null} />);
    const sheet = screen.getByText("Nile Clinic").closest("#print-letterhead")!;
    expect(sheet.textContent).toContain("10 Nile St, Cairo");
    expect(sheet.textContent).toContain("+20222222222");
    expect(sheet.textContent).toContain("Sat–Thu 10–6");
  });

  test("with a branch to print, it prints that branch's address, phones and hours under the clinic's name", () => {
    const printBranch = { name: "فرع الزمالك", nameEn: "Zamalek", address: "٥ شارع ٢٦ يوليو", addressEn: "5 26th of July St, Zamalek", phone: "+20233333333", secondaryPhone: "+20244444444", printedWorkingHours: "Sun–Thu 12–9" };
    render(<Letterhead clinic={{ ...CLINIC, printBranch }} logo={null} />);
    const sheet = screen.getByText("Nile Clinic").closest("#print-letterhead")!;
    expect(sheet.textContent).toContain("5 26th of July St, Zamalek");
    expect(sheet.textContent).toContain("+20233333333");
    expect(sheet.textContent).toContain("+20244444444");
    expect(sheet.textContent).toContain("Sun–Thu 12–9");
    expect(sheet.textContent).not.toContain("10 Nile St, Cairo");
    expect(sheet.textContent).not.toContain("+20222222222");
    expect(sheet.textContent).not.toContain("Sat–Thu 10–6");
  });
});

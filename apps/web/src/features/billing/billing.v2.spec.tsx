// DESIGN-SYSTEM.md v2 stage 3a: payments, the desk, reports and sign-in in the v2 language; layout only, every behaviour as before.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { t } from "../../i18n/strings.ts";
import { BRAND } from "../../brand/brand.ts";
import { LoginPage } from "../auth/LoginPage.tsx";
import { DeskPage } from "./DeskPage.tsx";
import { PaymentsPage } from "./PaymentsPage.tsx";
import { ReportsPage } from "./ReportsPage.tsx";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const OVERVIEW = {
  day: "2026-09-11", byMethod: [{ method: "CASH", totalMinor: 40_000 }], collectedTodayMinor: 40_000, outstandingMinor: 60_000,
  charges: [{ chargeId: "c1", visitId: "v1", patientId: "p1", patientName: "مريم حسن", doctorName: "د. هشام", status: "OPEN", subtotalMinor: 100_000, discountMinor: 0, paidMinor: 40_000, balanceMinor: 60_000, today: true }],
  receipts: [], adjustments: [], aboveCeiling: [], mayCollect: true,
};
const REPORT = {
  period: "MONTH", on: "2026-09", from: "2026-09-01", to: "2026-09-30", collectedMinor: 90_000, byMethod: [], scope: "ALL",
  byDoctor: [], outstandingMinor: 60_000, outstanding: [{ chargeId: "c1", patientName: "مريم حسن", doctorName: "د. منى", issuedOn: "2026-09-13", balanceMinor: 60_000 }],
  adjustments: [], aboveCeiling: [],
};
const CHARGE = {
  chargeId: "c1", visitId: "v1", patientId: "p1", patientName: "مريم حسن", patientFileNumber: 42, issuedOn: "2026-09-11", status: "OPEN",
  subtotalMinor: 100_000, discountMinor: 0, discountReason: null, payerShareMinor: 0, patientShareMinor: 100_000, paidMinor: 0, balanceMinor: 100_000,
  discountCeilingMinor: 5_000, receipts: [], lines: [{ id: "l1", nameSnapshot: "كشف", unitPriceMinor: 100_000, quantity: 1, source: "CATALOGUE", adjustedBy: null, adjustmentReason: null }],
};

const payments = (respond: () => Response) =>
  render(<LocaleProvider><PaymentsPage authFetch={vi.fn(async () => respond())} currency="EGP" onOpenCharge={vi.fn()} /></LocaleProvider>);

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("payments, the desk, reports and sign-in in the v2 language", () => {
  test("the payments screen draws its invoices as a banded table with the patient's initials and the desk button inline", async () => {
    payments(() => json(OVERVIEW));
    const charges = await screen.findByTestId("payments-charges");
    expect(charges.querySelector("thead tr")?.className).toContain("bg-surface-sunken");
    expect(within(charges).getByTestId("avatar-initials").textContent).toBe("مح");
    expect(within(charges).getByTestId("open-c1")).toBeTruthy();
    expect(screen.getByTestId("payments-summary").contains(screen.getByTestId("collected-today"))).toBe(true);
  });

  test("an empty day is an empty state with its icon and one sentence, not a bare line", async () => {
    payments(() => json({ ...OVERVIEW, charges: [] }));
    const charges = await screen.findByTestId("payments-charges");
    expect(within(charges).getByTestId("empty-state-icon")).toBeTruthy();
    expect(charges.textContent).toContain(t("payments.noCharges"));
  });

  test("a failed read says the figures could not load, never zero", async () => {
    payments(() => json({}, 500));
    const collected = await screen.findByTestId("collected-today-value");
    expect(collected.textContent).toBe(t("home.couldNotLoad"));
    expect(screen.getByTestId("outstanding-value").textContent).toBe(t("home.couldNotLoad"));
    expect(screen.getByText(t("payments.loadFailed"))).toBeTruthy();
  });

  test("the report's totals are a stat strip, its period is pills, and its patients carry initials", async () => {
    render(<LocaleProvider><ReportsPage authFetch={vi.fn(async () => json(REPORT))} currency="EGP" embedded /></LocaleProvider>);
    const strip = await screen.findByTestId("report-summary");
    expect(within(strip).getByTestId("report-collected").textContent).toContain("900");
    expect(screen.getByTestId("report-period").contains(screen.getByTestId("report-period-MONTH"))).toBe(true);
    const list = screen.getByTestId("report-outstanding-list");
    expect(list.querySelector("thead tr")?.className).toContain("bg-surface-sunken");
    expect(within(list).getByTestId("avatar-initials")).toBeTruthy();
  });

  test("the desk names the patient with initials under its title and puts the actions beside the bill", async () => {
    const authFetch = vi.fn(async (path: string) => path.includes("/split") ? json({ chargeId: "c1", payerName: null, payerShareMinor: 0 })
      : path.includes("/credit") ? json({ patientId: "p1", balanceMinor: 0, creditedMinor: 0, appliedMinor: 0, refundedMinor: 0, movements: [] }) : json(CHARGE));
    render(<LocaleProvider><DeskPage authFetch={authFetch} chargeId="c1" currency="EGP" /></LocaleProvider>);
    const heading = await screen.findByRole("heading", { level: 1 });
    expect(heading.className).toContain("font-heading");
    expect(screen.getByTestId("desk-page").querySelector("header [data-testid='avatar-initials']")).toBeTruthy();
    expect(screen.getByTestId("desk-actions").textContent).toContain(t("desk.paymentTitle"));
  });

  test("sign-in is one centred card on the page background, with the logo, the fields and their errors inside it", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
    render(<LocaleProvider><LoginPage onSignedIn={() => {}} onMustChangePassword={() => {}} /></LocaleProvider>);
    const card = screen.getByTestId("login-panel");
    const page = screen.getByTestId("login-page");
    expect(page.className).toContain("bg-surface-page");
    expect(page.className).toContain("justify-center");
    expect(card.className).toContain("shadow-card");
    expect(within(card).getByRole("img", { name: BRAND.name })).toBeTruthy();
    fireEvent.submit(card.querySelector("form")!);
    expect(within(card).getByText(t("login.error.phoneRequired"))).toBeTruthy();
  });
});

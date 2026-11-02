// BRANCHES-DESIGN §5 on the desk: a charge in another branch the caller may select is offered as a switch, naming the branch;
// the plain 404 offers nothing. The API decides which one a caller gets (branch-record-elsewhere.integration.spec.ts).
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { SessionProvider, type CurrentUser } from "../auth/session.tsx";
import { DeskPage } from "./DeskPage.tsx";

const MAADI = { id: "11111111-1111-4111-8111-111111111111", name: "فرع المعادي", nameEn: "Maadi", isDefault: true, status: "ACTIVE" as const };
const ZAMALEK = { id: "22222222-2222-4222-8222-222222222222", name: "فرع الزمالك", nameEn: "Zamalek", isDefault: false, status: "ACTIVE" as const };
const ME: CurrentUser = {
  user: { id: "u1", fullName: "منى", phoneE164: "+201000000000", email: null, locale: null },
  membershipId: "m1", tenantId: "t1", currency: "EGP", role: "RECEPTIONIST", memberships: [], permissions: { "payments.read": "full" },
  branches: [MAADI, ZAMALEK], isMultiBranch: true,
};

function renderDesk(chargeAnswer: () => Response) {
  vi.stubGlobal("fetch", vi.fn(async (path: string) => new Response(JSON.stringify(path === "/api/auth/me" ? ME : {}), { status: 200 })));
  const authFetch = vi.fn(async (path: string) => {
    if (path === "/api/charges/c1") return chargeAnswer();
    if (path.includes("/split")) return new Response(JSON.stringify({ chargeId: "c1", payerName: null, payerShareMinor: 0 }), { status: 200 });
    return new Response("{}", { status: 200 });
  });
  render(
    <LocaleProvider>
      <SessionProvider initialToken="t" initialMe={ME} onSignedOut={() => {}}>
        <DeskPage authFetch={authFetch} chargeId="c1" currency="EGP" />
      </SessionProvider>
    </LocaleProvider>,
  );
}
const notFound = (body: unknown) => () => new Response(JSON.stringify(body), { status: 404, headers: { "content-type": "application/json" } });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("the desk and a charge in another branch", () => {
  test("RECORD_IN_OTHER_BRANCH names the branch and switches to it", async () => {
    renderDesk(notFound({ code: "RECORD_IN_OTHER_BRANCH", params: { resource: "visit", branchId: ZAMALEK.id } }));
    const offer = await screen.findByTestId("other-branch-offer");
    expect(offer.textContent).toContain(ZAMALEK.name);
    fireEvent.click(offer.querySelector("button")!);
    expect(window.localStorage.getItem("clinic-os.branch.m1")).toBe(ZAMALEK.id);
  });

  test("in a suspended branch the charge and its receipts read and print, and nothing that writes is offered (Q9)", async () => {
    const charge = { chargeId: "c1", visitId: "v1", patientId: "p1", patientName: "مريم", patientFileNumber: 42, issuedOn: "2026-11-01", status: "OPEN",
      subtotalMinor: 1_000, discountMinor: 0, discountReason: null, payerShareMinor: 0, patientShareMinor: 1_000, paidMinor: 400, balanceMinor: 600, discountCeilingMinor: 50,
      lines: [], receipts: [{ paymentId: "pay1", receiptNumber: 3, receiptNumberPrinted: "H-3", receiptDate: "2026-10-01", amountMinor: 400, method: "CASH", collectedBy: null }] };
    vi.stubGlobal("fetch", vi.fn(async (path: string) => new Response(JSON.stringify(path === "/api/auth/me" ? ME : {}), { status: 200 })));
    const authFetch = vi.fn(async (path: string) =>
      new Response(JSON.stringify(path === "/api/charges/c1" ? charge : { chargeId: "c1", payerName: null, payerShareMinor: 0 }), { status: 200 }));
    render(
      <LocaleProvider>
        <SessionProvider initialToken="t" initialMe={ME} onSignedOut={() => {}}>
          <DeskPage authFetch={authFetch} chargeId="c1" currency="EGP" readOnly />
        </SessionProvider>
      </LocaleProvider>,
    );
    expect((await screen.findByTestId("receipts")).textContent).toContain("H-3");
    expect(screen.getByTestId("print-pay1")).toBeTruthy();
    expect(screen.queryByTestId("record-payment")).toBeNull();
    expect(screen.queryByTestId("payment-amount")).toBeNull();
    expect(screen.queryByTestId("apply-discount")).toBeNull();
    expect(screen.queryByTestId("credit-panel")).toBeNull();
  });

  test("the plain 404 offers no switch", async () => {
    renderDesk(notFound({ code: "NOT_FOUND", params: { resource: "visit" } }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByTestId("other-branch-offer")).toBeNull();
  });
});

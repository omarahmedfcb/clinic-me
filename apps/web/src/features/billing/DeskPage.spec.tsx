import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { DeskPage } from "./DeskPage.tsx";
import { ReviewQueuePage } from "./ReviewQueuePage.tsx";

/**
 * The desk and the review queue — Phase 5 PR 8 and PR 9.
 *
 * The backend guards live in `desk-and-review.integration.spec.ts`; these are about what the screen
 * does with the answer. Two of them matter more than the rest:
 *
 *   - a refusal is rendered as a **sentence with its numbers in it**, not as a code. The ceiling
 *     refusal carries `limit`, and a message that drops it tells a receptionist they cannot do
 *     something without saying what they can do.
 *   - the printed receipt is **English, on the letterhead**, like every other printed sheet (Q45).
 */

const CHARGE = {
  chargeId: "c1",
  visitId: "v1",
  patientId: "p1",
  patientName: "مريم حسن",
  status: "OPEN",
  subtotalMinor: 100_000,
  discountMinor: 0,
  discountReason: null,
  payerShareMinor: 0,
  patientShareMinor: 100_000,
  paidMinor: 0,
  balanceMinor: 100_000,
  discountCeilingMinor: 5_000,
  lines: [
    {
      id: "l1",
      nameSnapshot: "كشف جديد",
      unitPriceMinor: 100_000,
      quantity: 1,
      source: "CATALOGUE",
      needsReview: false,
    },
  ],
  receipts: [],
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function renderDesk(inner: (path: string, init?: RequestInit) => Promise<Response>) {
  const authFetch = vi.fn(async (path: string, init?: RequestInit) => {
    if (path.includes("/split")) return json({ chargeId: "c1", payerName: null, payerShareMinor: 0 });
    if (path.includes("/clinic-identity")) return json({ name: "عيادة", hasLogo: false });
    return inner(path, init);
  });
  render(
    <LocaleProvider>
      <DeskPage authFetch={authFetch} chargeId="c1" currency="EGP" />
    </LocaleProvider>,
  );
  return authFetch;
}

afterEach(cleanup);

describe("the desk", () => {
  test("shows the lines and the balance", async () => {
    renderDesk(async () => json(CHARGE));
    await screen.findByTestId("charge-lines");
    expect(screen.getByTestId("balance").textContent).toContain("1,000");
  });

  test("tells reception what it may discount before it tries", async () => {
    renderDesk(async () => json(CHARGE));
    const hint = await screen.findByTestId("ceiling-hint");
    // The ceiling is a number a receptionist can act on; a screen that only refuses afterwards
    // makes them guess.
    expect(hint.textContent).toContain("50");
  });

  test("a ceiling refusal is rendered as a sentence carrying the limit", async () => {
    renderDesk(async (path, init) => {
      if (init?.method === "PUT" && path.includes("/discount")) {
        return json({ code: "DISCOUNT_ABOVE_CEILING", params: { limit: 5_000, actual: 20_000 } }, 403);
      }
      return json(CHARGE);
    });
    await screen.findByTestId("apply-discount");

    fireEvent.change(screen.getByLabelText(/قيمة الخصم|Discount amount/), { target: { value: "20000" } });
    fireEvent.change(screen.getByLabelText(/سبب الخصم|Reason/), { target: { value: "goodwill" } });
    fireEvent.click(screen.getByTestId("apply-discount"));

    const alert = await screen.findByTestId("desk-failure");
    // Never the bare code, and the limit is interpolated as money rather than left as `{limit}`.
    expect(alert.textContent).not.toContain("DISCOUNT_ABOVE_CEILING");
    expect(alert.textContent).not.toContain("{limit}");
    expect(alert.textContent).toContain("50");
  });

  test("recording a payment sends the amount and method, then prints a receipt", async () => {
    const authFetch = renderDesk(async (path, init) => {
      if (init?.method === "POST" && path === "/api/payments") {
        return json({
          paymentId: "pay1",
          receiptNumber: 41,
          receiptDate: "2026-09-11",
          amountMinor: 40_000,
          method: "CASH",
          collectedBy: "شيماء",
        });
      }
      return json(CHARGE);
    });
    await screen.findByTestId("record-payment");

    fireEvent.change(screen.getByLabelText(/المبلغ|Amount/), { target: { value: "40000" } });
    fireEvent.click(screen.getByTestId("record-payment"));

    await waitFor(() => {
      const post = authFetch.mock.calls.find(([path, init]) => path === "/api/payments" && init?.method === "POST");
      expect(post).toBeDefined();
      const body = JSON.parse((post as [string, RequestInit])[1].body as string) as Record<string, unknown>;
      expect(body).toMatchObject({ amountMinor: 40_000, method: "CASH", chargeId: "c1" });
    });

    // The sheet is printed straight away: a receipt the patient has to ask for is one half of them
    // leave without.
    const root = await screen.findByTestId("print-root");
    expect(root.textContent).toContain("RECEIPT");
  });

  test("the receipt sheet is English and left-to-right, whatever the interface is", async () => {
    renderDesk(async (path, init) => {
      if (init?.method === "POST" && path === "/api/payments") {
        return json({
          paymentId: "pay1",
          receiptNumber: 41,
          receiptDate: "2026-09-11",
          amountMinor: 40_000,
          method: "CASH",
          collectedBy: null,
        });
      }
      return json(CHARGE);
    });
    await screen.findByTestId("record-payment");
    fireEvent.change(screen.getByLabelText(/المبلغ|Amount/), { target: { value: "40000" } });
    fireEvent.click(screen.getByTestId("record-payment"));

    await screen.findByTestId("print-root");
    const sheet = document.querySelector(".print-sheet");
    expect(sheet).not.toBeNull();
    // Q45 applies to every printed sheet, and this is one.
    expect({ dir: sheet?.getAttribute("dir"), lang: sheet?.getAttribute("lang") }).toEqual({
      dir: "ltr",
      lang: "en",
    });
    expect(sheet?.textContent).toContain("Receipt No.");
    expect(sheet?.textContent).toContain("41");
  });
});

describe("the review queue", () => {
  const ENTRY = {
    lineId: "l9",
    chargeId: "c9",
    visitId: "v9",
    patientName: "مريم حسن",
    doctorName: "د. هشام",
    nameSnapshot: "خياطة جرح",
    unitPriceMinor: 70_000,
    quantity: 1,
    recordedAt: "2026-09-11T08:00:00.000Z",
  };

  function renderQueue(inner: (path: string, init?: RequestInit) => Promise<Response>, onOpen = () => {}) {
    const authFetch = vi.fn(inner);
    render(
      <LocaleProvider>
        <ReviewQueuePage authFetch={authFetch} currency="EGP" onOpenCharge={onOpen} />
      </LocaleProvider>,
    );
    return authFetch;
  }

  test("lists the lines a doctor priced", async () => {
    renderQueue(async () => json([ENTRY]));
    await screen.findByTestId("review-queue");
    expect(screen.getByText("خياطة جرح")).toBeTruthy();
  });

  test("correcting needs a figure; approving does not", async () => {
    renderQueue(async () => json([ENTRY]));
    await screen.findByTestId(`review-line-${ENTRY.lineId}`);
    // A "correct" button with no figure in the box would send `NaN` — the only honest action
    // without one is approve.
    expect(screen.getByTestId(`correct-${ENTRY.lineId}`)).toHaveProperty("disabled", true);
    expect(screen.getByTestId(`approve-${ENTRY.lineId}`)).toHaveProperty("disabled", false);
  });

  test("approving posts a null correction, which is what approve means", async () => {
    const authFetch = renderQueue(async (_path, init) => {
      if (init?.method === "POST") return json({ lineId: "l9" });
      return json([ENTRY]);
    });
    await screen.findByTestId(`approve-${ENTRY.lineId}`);
    fireEvent.click(screen.getByTestId(`approve-${ENTRY.lineId}`));

    await waitFor(() => {
      const post = authFetch.mock.calls.find(([, init]) => init?.method === "POST");
      expect(post).toBeDefined();
      const body = JSON.parse((post as [string, RequestInit])[1].body as string) as Record<string, unknown>;
      expect(body).toEqual({ correctedPriceMinor: null });
    });
  });

  test("an empty queue says so rather than flashing it while loading", () => {
    renderQueue(() => new Promise(() => {}));
    expect(screen.queryByTestId("review-queue-empty")).toBeNull();
  });
});

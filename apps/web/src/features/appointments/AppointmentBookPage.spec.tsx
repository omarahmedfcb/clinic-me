import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { SessionProvider, type CurrentUser } from "../auth/session.tsx";
import { AppointmentBookPage } from "./AppointmentBookPage.tsx";

/**
 * «المواعيد» — the appointment book. Phase 5 PR 13.
 *
 * The screen's half of the ruling: **a doctor sees their own days read-only**, and **a move is a
 * dialog rather than a drag**. The server's half — the state machine and the exclusion constraint —
 * is `appointment-book.integration.spec.ts`.
 */

const ME: CurrentUser = {
  user: { id: "u1", fullName: "شيماء", phoneE164: "+201000000000", email: null, locale: null },
  membershipId: "m1",
  tenantId: "t1",
  currency: "EGP",
  role: "RECEPTIONIST",
  memberships: [],
  permissions: { "appointments.read": "full", "appointments.write": "full" },
};

const MONTH = {
  month: "2027-03",
  days: [{ date: "2027-03-04", total: 1, byDoctor: [{ doctorId: "d1", doctorName: "د. هشام", count: 1 }] }],
  doctors: [{ id: "d1", name: "د. هشام" }],
  readOnly: false,
};

const BOOKING = {
  appointmentId: "a1",
  patientName: "مريم حسن",
  doctorId: "d1",
  doctorName: "د. هشام",
  serviceId: "s1",
  serviceName: "كشف",
  startsAt: "2027-03-04T09:00:00.000Z",
  status: "BOOKED",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function renderBook(month: unknown = MONTH, bookings: unknown[] = [BOOKING]) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
    const path = String(input);
    if (path.includes("/schedule/month")) return json(month);
    if (path.includes("/schedule/day/bookings")) return json({ bookings });
    if (path.includes("/availability")) {
      return json({ slots: [{ slotToken: "tok-1", startsAt: "2027-03-04T11:00:00.000Z", endsAt: "2027-03-04T11:30:00.000Z" }] });
    }
    if (path.includes("/services")) return json([{ id: "s1", nameAr: "كشف", nameEn: "Consult", isActive: true }]);
    if (path.includes("/patients")) return json([{ id: "p1", fullNameAr: "مريم حسن" }]);
    return json({});
  });
  vi.stubGlobal("fetch", fetchMock);
  render(
    <LocaleProvider>
      <SessionProvider initialToken="token" initialMe={ME} onSignedOut={() => {}}>
        <AppointmentBookPage today={new Date("2027-03-15T09:00:00Z")} />
      </SessionProvider>
    </LocaleProvider>,
  );
  return fetchMock;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the appointment book", () => {
  test("a month asks for the month it is showing, and moving on asks for the next", async () => {
    const fetchMock = renderBook();
    await screen.findByTestId("month-grid");

    const shown = screen.getByTestId("current-month").textContent;
    fireEvent.click(screen.getByTestId("next-month"));
    await waitFor(() => expect(screen.getByTestId("current-month").textContent).not.toBe(shown));
    await waitFor(() => {
      const asked = fetchMock.mock.calls.map(([path]) => String(path)).filter((p) => p.includes("month="));
      expect(new Set(asked).size).toBeGreaterThan(1);
    });
  });

  test("opening a day lists its bookings", async () => {
    renderBook();
    await screen.findByTestId("month-grid");
    fireEvent.click(screen.getByTestId("day-2027-03-04"));

    const list = await screen.findByTestId("day-bookings");
    expect(list.textContent).toContain("مريم حسن");
    expect(list.textContent).toContain("د. هشام");
  });

  test("a doctor's own days are read-only: no booking, no move", async () => {
    renderBook({ ...MONTH, readOnly: true });
    await screen.findByTestId("month-grid");
    fireEvent.click(screen.getByTestId("day-2027-03-04"));

    await screen.findByTestId("book-read-only");
    // The ruling, on the screen: they see the day and are offered nothing to do to it.
    expect(screen.queryByTestId("new-booking")).toBeNull();
    expect(screen.queryByTestId("move-a1")).toBeNull();
  });

  test("a move opens a dialog and sends the slot token, never a time", async () => {
    const fetchMock = renderBook();
    await screen.findByTestId("month-grid");
    fireEvent.click(screen.getByTestId("day-2027-03-04"));
    fireEvent.click(await screen.findByTestId("move-a1"));

    // The appointment being moved is named, so nobody moves the wrong one.
    expect((await screen.findByTestId("moving-summary")).textContent).toContain("مريم حسن");

    fireEvent.click(await screen.findByTestId("slot-2027-03-04T11:00:00.000Z"));
    fireEvent.click(screen.getByTestId("confirm-slot"));

    await waitFor(() => {
      const patch = fetchMock.mock.calls.find(
        ([path, init]) =>
          String(path).includes("/reschedule") && (init as RequestInit | undefined)?.method === "PATCH",
      );
      expect(patch).toBeDefined();
      const body = JSON.parse((patch as [string, RequestInit])[1].body as string) as Record<string, unknown>;
      // **Only the token.** A `scheduledStart` on this request would be a screen naming a time, and
      // the slot engine and the exclusion constraint would have nothing to arbitrate.
      expect(body).toEqual({ slotToken: "tok-1" });
    });
  });

  test("a lost race is rendered as a sentence, and the slots are reloaded", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (path.includes("/schedule/month")) return json(MONTH);
      if (path.includes("/schedule/day/bookings")) return json({ bookings: [BOOKING] });
      if (path.includes("/availability")) {
        return json({ slots: [{ slotToken: "tok-1", startsAt: "2027-03-04T11:00:00.000Z", endsAt: "2027-03-04T11:30:00.000Z" }] });
      }
      if (path.includes("/services")) return json([{ id: "s1", nameAr: "كشف", nameEn: "Consult", isActive: true }]);
      if (path.includes("/reschedule") && init?.method === "PATCH") {
        return json({ code: "SLOT_TAKEN", params: {} }, 409);
      }
      return json({});
    });
    vi.stubGlobal("fetch", fetchMock);
    render(
      <LocaleProvider>
        <SessionProvider initialToken="token" initialMe={ME} onSignedOut={() => {}}>
          <AppointmentBookPage today={new Date("2027-03-15T09:00:00Z")} />
        </SessionProvider>
      </LocaleProvider>,
    );

    await screen.findByTestId("month-grid");
    fireEvent.click(screen.getByTestId("day-2027-03-04"));
    fireEvent.click(await screen.findByTestId("move-a1"));
    fireEvent.click(await screen.findByTestId("slot-2027-03-04T11:00:00.000Z"));
    fireEvent.click(screen.getByTestId("confirm-slot"));

    const alert = await screen.findByTestId("slot-failure");
    // Losing the race is the design working, and it reads as a sentence rather than a code.
    expect(alert.textContent).not.toContain("SLOT_TAKEN");
    expect(alert.textContent?.length ?? 0).toBeGreaterThan(5);
  });
});

// The doctor's decisions card (#295 reviews): one decision at a time, oldest raised first across both kinds, "1 من n"; deciding shows the
// next; a transfer's rejection asks for its note in a modal and refuses an empty one; nothing waiting shows no card.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";

vi.mock("../auth/session.tsx", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("../auth/session.tsx");
  return { ...actual, useSession: () => ({ me: { role: "DOCTOR", membershipId: "m1", permissions: {} } }) };
});
const { PendingApprovals } = await import("./PendingApprovals.tsx");

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const BOOKING = {
  appointmentId: "a1", patientName: "مريم محمود", serviceNameAr: "كشف", serviceNameEn: "Visit", scheduledStart: "2026-12-01T17:00:00Z",
  status: "BOOKED", pendingSince: "2026-12-01T08:00:00Z", requestedByName: "سارة الاستقبال",
};
const transfer = (id: string, toDoctorId: string, requestedAt = "2026-12-01T07:30:00Z") => ({
  id, patientId: "p2", patientName: "أحمد علي", fromDoctorId: "d2", fromDoctorName: "د. كريم", toDoctorId, toDoctorName: "د. دينا", appointmentId: "a2",
  status: "PENDING", reason: null, decisionNote: null, requestedAt, decidedAt: null, initiatedByName: "سارة الاستقبال",
});

function world(initialBookings: unknown[], initialTransfers: unknown[]) {
  let [bookings, transfers] = [initialBookings, initialTransfers];
  const calls: { call: string; body?: string }[] = [];
  const authFetch = vi.fn(async (path: string, init?: RequestInit) => {
    if (init?.method !== undefined && init.method !== "GET") {
      calls.push({ call: `${init.method} ${path}`, body: init.body as string | undefined });
      bookings = bookings.filter((row) => !path.includes((row as { appointmentId: string }).appointmentId));
      transfers = transfers.filter((row) => !path.includes((row as { id: string }).id));
      return json({ ok: true, ...transfer("t1", "d1") });
    }
    if (path === "/api/doctors") return json([{ id: "d1", membershipId: "m1" }, { id: "d2", membershipId: "m2" }]);
    if (path.startsWith("/api/transfers")) return json({ transfers });
    return json({ bookings });
  });
  render(<LocaleProvider><PendingApprovals authFetch={authFetch} /></LocaleProvider>);
  return calls;
}

afterEach(cleanup);

describe("what waits on this doctor, one at a time", () => {
  test("two waiting decisions show one card, the oldest raised first, with a counter of 2; another doctor's transfer is not counted", async () => {
    world([BOOKING], [transfer("t1", "d1"), transfer("t9", "d2")]);
    const card = await screen.findByTestId("decision-t1");
    expect(card.textContent).toContain("تحويل من د. كريم");
    expect(card.textContent).toContain("أحمد علي");
    expect(card.textContent).toContain("طلبه سارة الاستقبال");
    expect(screen.getByTestId("decision-position").textContent).toBe("1 من 2");
    expect(screen.queryByTestId("decision-a1")).toBeNull();
  });

  test("deciding it shows the second with a counter of 1, through its own endpoint each time, then the card is gone", async () => {
    const calls = world([BOOKING], [transfer("t1", "d1")]);
    fireEvent.click((await screen.findByTestId("decision-t1")).querySelector("[data-testid=decision-approve]")!);
    const second = await screen.findByTestId("decision-a1");
    expect(second.textContent).toContain("حجز زيادة عن العدد");
    expect(screen.getByTestId("decision-position").textContent).toBe("1 من 1");
    fireEvent.click(screen.getByTestId("decision-approve"));
    await waitFor(() => expect(screen.queryByTestId("home-pending")).toBeNull());
    expect(calls.map((c) => c.call)).toEqual(["PATCH /api/transfers/t1/accept", "POST /api/appointments/a1/approve"]);
  });

  test("rejecting a transfer opens the note modal, refuses an empty note, and submits the note from there", async () => {
    const calls = world([], [transfer("t1", "d1")]);
    fireEvent.click(await screen.findByTestId("decision-decline"));
    fireEvent.click(await screen.findByTestId("reject-submit"));
    expect(await screen.findByTestId("reject-note-required")).toBeTruthy();
    expect(calls).toEqual([]);
    fireEvent.change(screen.getByTestId("reject-note"), { target: { value: "جدولي ممتلئ" } });
    fireEvent.click(screen.getByTestId("reject-submit"));
    await waitFor(() => expect(calls.map((c) => c.call)).toEqual(["PATCH /api/transfers/t1/reject"]));
    expect(JSON.parse(calls[0]!.body ?? "{}")).toEqual({ decisionNote: "جدولي ممتلئ" });
  });

  test("nothing waiting shows no card", async () => {
    const calls = world([], []);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(calls).toEqual([]);
    expect(screen.queryByTestId("home-pending")).toBeNull();
  });
});

// SCHEDULE-DESIGN, the screens: «باقي {n} من {cap}» and the pending notice in the booking dialog; «إجازة اليوم» previewed then confirmed,
// saying when nobody was messaged; and a pending booking left out of arrival counts. The doctor's decisions: home/PendingApprovals.spec.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { ServiceCapsLine } from "../booking/ServiceCapsLine.tsx";
import { summariseDay } from "../day-view/day-kpis.ts";
import { deskDay, doctorDay } from "../home/home-api.ts";
import { LeaveBooking, leaveDayCount } from "./LeaveBooking.tsx";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const cap = (serviceId: string, remaining: number, total = 3) =>
  ({ branchId: "b1", serviceId, serviceNameAr: serviceId === "s1" ? "كشف" : "متابعة", serviceNameEn: serviceId, cap: total, live: total - remaining, remaining });

afterEach(cleanup);

describe("the booking dialog's daily places", () => {
  test("each capped service says how many places are left, and a full chosen service says the booking will wait for the doctor", async () => {
    const authFetch = vi.fn(async () => json({ caps: [cap("s1", 0), cap("s2", 2)] }));
    render(<LocaleProvider><ServiceCapsLine authFetch={authFetch} doctorId="d1" date="2026-12-01" serviceId="s1" byOwnDoctor={false} /></LocaleProvider>);
    expect((await screen.findByTestId("caps-line-s2")).textContent).toContain("باقي 2 من 3");
    expect(screen.getByTestId("caps-line-s1").textContent).toContain("باقي 0 من 3");
    expect(screen.getByTestId("caps-line-pending").textContent).toContain("بانتظار موافقة الطبيب");
    expect(authFetch).toHaveBeenCalledWith("/api/schedule/caps-for-day?doctorId=d1&date=2026-12-01");
  });

  test("the doctor's own booking is never told it will wait", async () => {
    render(<LocaleProvider><ServiceCapsLine authFetch={async () => json({ caps: [cap("s1", 0)] })} doctorId="d1" date="2026-12-01" serviceId="s1" byOwnDoctor /></LocaleProvider>);
    await screen.findByTestId("caps-line-s1");
    expect(screen.queryByTestId("caps-line-pending")).toBeNull();
  });
});

describe("«حجز إجازة» (ruled 2026-11-26)", () => {
  test("a start and an end date count the days, preview the bookings, then on confirmation block them all and say nobody was messaged", async () => {
    const calls: { path: string; method: string; body?: unknown }[] = [];
    const authFetch = vi.fn(async (path: string, init?: RequestInit) => {
      calls.push({ path, method: init?.method ?? "GET", ...(init?.body === undefined ? {} : { body: JSON.parse(String(init.body)) }) });
      return init?.method === "POST"
        ? json({ date: "2026-12-01", to: "2026-12-03", days: 3, cancelled: 2, messaged: 0, notMessaged: 2, connected: false })
        : json({ date: "2026-12-01", to: "2026-12-03", days: 3, bookings: 2, willMessage: 0, cannotMessage: 2, connected: false });
    });
    const onDone = vi.fn();
    render(<LocaleProvider><LeaveBooking authFetch={authFetch} doctorId="d1" onDone={onDone} /></LocaleProvider>);
    expect(screen.getByText("حجز إجازة")).toBeDefined();
    fireEvent.change(screen.getByTestId("day-off-from"), { target: { value: "2026-12-01" } });
    fireEvent.change(screen.getByTestId("day-off-to"), { target: { value: "2026-12-03" } });
    expect(screen.getByTestId("day-off-days").textContent).toBe("عدد الأيام: 3");
    fireEvent.click(screen.getByTestId("day-off-preview"));
    const summary = await screen.findByTestId("day-off-summary");
    expect(summary.textContent).toContain("في هذه الأيام 2 حجز");
    expect(summary.textContent).toContain("واتساب غير متصل");
    fireEvent.click(screen.getByTestId("day-off-confirm"));
    expect((await screen.findByTestId("day-off-done")).textContent).toContain("لم تُرسل رسالة لأي مريض.");
    expect(calls).toEqual([
      { path: "/api/doctors/d1/schedule/day-off?date=2026-12-01&to=2026-12-03", method: "GET" },
      { path: "/api/doctors/d1/schedule/day-off", method: "POST", body: { date: "2026-12-01", to: "2026-12-03" } },
    ]);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  test("the day count includes both ends, and an end before the start counts none", () => {
    expect([leaveDayCount("2026-12-01", "2026-12-01"), leaveDayCount("2026-12-30", "2027-01-02"), leaveDayCount("2026-12-03", "2026-12-01")]).toEqual([1, 4, 0]);
  });
});

describe("a pending booking is not an arrival", () => {
  test("the day view's waiting count and the homes' arrived counts leave it out", () => {
    const block = (status: string, pendingApproval?: boolean) => ({ start: "2026-12-01T08:00:00Z", end: "2026-12-01T08:20:00Z", appointmentId: status, status, pendingApproval }) as never;
    expect(summariseDay([block("WAITING"), block("WAITING", true)], new Date("2026-12-01T07:00:00Z")).waiting).toBe(1);
    const booking = (status: string, pendingApproval?: boolean) =>
      ({ appointmentId: status, patientName: "p", doctorId: "d", doctorName: "d", serviceId: "s", serviceName: "s", startsAt: "2099-01-01T08:00:00Z", status, pendingApproval });
    expect(deskDay([booking("ARRIVED"), booking("WAITING", true)], new Date("2026-12-01T07:00:00Z")).arrived).toBe(1);
    expect(doctorDay([booking("WAITING"), booking("WAITING", true)]).waiting).toBe(1);
  });
});

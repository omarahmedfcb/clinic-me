// ATTENDANCE-DESIGN v2 §4-6: the timesheet's share. Letters in their tones with overtime and face marks; the header's holiday, any state,
// an empty day's times and a corrected check-in each a row; a paid month offers no edit; requests decided; salary for its holder only.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ToastProvider } from "../../design-system/Toast.tsx";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { clinicOffsetMinutes } from "../../lib/clinic-clock.ts";
import { instantOf, type Cell, type MarkView, type StaffMonth } from "./attendance-api.ts";
import { TimesheetPage } from "./TimesheetPage.tsx";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const cell = (date: string, extra: Partial<Cell> = {}): Cell => ({ date, letter: "", branchOpen: true, overridden: false, workedMinutes: 0, lateMinutes: 0, excused: false, excusedMinutes: 0,
  overtimeMinutes: 0, open: false, faceMismatch: false, sessions: [], ...extra });
const SESSION = { id: "x1", inAt: "2026-10-05T07:20:00Z", outAt: "2026-10-05T16:30:00Z", recordedInAt: "2026-10-05T07:20:00Z", recordedOutAt: "2026-10-05T16:30:00Z",
  inMode: "LINK", outMode: "LINK", inFace: "MISMATCH", outFace: "MATCHED", inDistanceM: 40, outDistanceM: 52, inSelfie: false, outSelfie: false };
const HOLIDAY: MarkView = { id: "m-hol", staffMemberId: null, kind: "HOLIDAY", state: null, clinicDate: "2026-10-06", at: null, withdrawsMarkId: null, requestId: null, note: null, by: "سارة", createdAt: "2026-10-05T16:00:00Z" };
const row = (over: Partial<StaffMonth> = {}): StaffMonth => ({
  staffMemberId: "s1", fullName: "منى", shiftStart: "09:00", shiftEnd: "17:00", shiftMinutes: 480, restWeekday: 5, locked: false, payment: null, marks: [HOLIDAY],
  cells: [cell("2026-10-05", { letter: "L", lateMinutes: 20, overtimeMinutes: 90, faceMismatch: true, sessions: [SESSION] }), cell("2026-10-06", { letter: "H", branchOpen: false }),
    cell("2026-10-07", { letter: "A" })], ...over,
});
const FIGURES = { salaryMinor: 520000, workingDays: 26, dayWageMinor: 20000, hourlyRateMinor: 2500, lateMinutes: 20, absentDays: 1, overtimeMinutes: 90, multiplier: 1,
  overtimeMinor: 3750, absenceMinor: 20000, latenessMinor: 833, computedMinor: 502917, locked: false };
const REQUEST = { id: "q1", staffMemberId: "s1", fullName: "منى", branchName: "الفرع", kind: "LEAVE", clinicDate: "2026-10-20", expectedTime: null, note: "سفر",
  createdAt: "2026-10-01T10:00:00Z", status: "PENDING", decisionNote: null, decidedBy: null };

function renderSheet(options: { rows?: StaffMonth[]; canPay?: boolean; isOwner?: boolean } = {}) {
  const posts: { path: string; body: Record<string, unknown> }[] = [];
  const authFetch = vi.fn(async (path: string, init?: RequestInit) => {
    if (init?.method === "POST") { posts.push({ path, body: JSON.parse(String(init.body ?? "{}")) as Record<string, unknown> }); return json({ id: "new", paymentId: "p1", voided: true, decided: true }, 201); }
    if (path === "/api/attendance/branches") return json([{ branchId: "b1", name: "الفرع الرئيسي", latitude: null, longitude: null, radiusM: 200, mapLatitude: 30.04, mapLongitude: 31.23, weekDays: 6, closedWeekdays: [5] }]);
    if (path.startsWith("/api/attendance/timesheet")) return json(options.rows ?? [row()]);
    if (path.startsWith("/api/attendance/salary/preview")) return json(FIGURES);
    if (path.startsWith("/api/attendance/requests")) return json([REQUEST]);
    return json([]);
  });
  render(<LocaleProvider><ToastProvider>
    <TimesheetPage authFetch={authFetch} currency="EGP" canPay={options.canPay ?? true} isOwner={options.isOwner ?? false} readOnly={false} now={new Date("2026-10-15T10:00:00Z")} />
  </ToastProvider></LocaleProvider>);
  return { authFetch, posts };
}

afterEach(cleanup);

describe("the timesheet", () => {
  test("each cell is one letter in its tone, with overtime as a badge and a face that did not match marked", async () => {
    renderSheet();
    const late = await screen.findByTestId("cell-s1-2026-10-05");
    expect(late.querySelector("[data-testid=cell-letter]")?.textContent).toBe("L");
    expect(late.className).toContain("bg-warning-soft");
    expect(late.querySelector("[data-testid=cell-overtime]")?.textContent).toBe("1.5");
    expect(late.querySelector("[data-testid=cell-face]")).not.toBeNull();
    expect(screen.getByTestId("cell-s1-2026-10-07").className).toContain("bg-danger-soft");
    expect(screen.getByTestId("cell-s1-2026-10-06").className).toContain("bg-primary-soft");
  });

  test("a column header marks the branch's holiday, and a marked one is unmarked by withdrawing its row", async () => {
    const { posts } = renderSheet();
    fireEvent.click(await screen.findByTestId("day-2026-10-07"));
    fireEvent.click(screen.getByTestId("day-2026-10-06"));
    await waitFor(() => expect(posts.map((p) => p.body)).toEqual([
      { branchId: "b1", clinicDate: "2026-10-07", kind: "HOLIDAY" },
      { branchId: "b1", clinicDate: "2026-10-06", kind: "WITHDRAW", withdrawsMarkId: "m-hol" },
    ]));
  });

  test("the admin sets a cell to any state; it is a STATE row", async () => {
    const { posts } = renderSheet();
    fireEvent.click(await screen.findByTestId("cell-s1-2026-10-07"));
    fireEvent.click(await screen.findByTestId("state-V"));
    await waitFor(() => expect(posts[0]).toMatchObject({ path: "/api/attendance/marks", body: { kind: "STATE", state: "LEAVE", staffMemberId: "s1", clinicDate: "2026-10-07" } }));
  });

  test("an empty day takes a check-in and check-out, prefilled with the shift", async () => {
    const { posts } = renderSheet();
    fireEvent.click(await screen.findByTestId("cell-s1-2026-10-07"));
    fireEvent.click(await screen.findByTestId("add-save"));
    await waitFor(() => expect(posts[0]).toMatchObject({ path: "/api/attendance/sessions", body: { staffMemberId: "s1", clinicDate: "2026-10-07", checkIn: "09:00", checkOut: "17:00" } }));
  });

  test("a corrected check-in is a CHECK_IN_SET row at the clinic's instant; the face flag shows on the session", async () => {
    const { posts } = renderSheet();
    fireEvent.click(await screen.findByTestId("cell-s1-2026-10-05"));
    expect(await screen.findByTestId("face-flag")).toBeTruthy();
    fireEvent.change(screen.getByTestId("session-in"), { target: { value: "09:00" } });
    fireEvent.click(screen.getByTestId("session-save"));
    await waitFor(() => expect(posts[0]?.body).toMatchObject({ kind: "CHECK_IN_SET", sessionId: "x1",
      at: instantOf("2026-10-05", "09:00", clinicOffsetMinutes(new Date("2026-10-05T12:00:00Z"))) }));
  });

  test("a paid month offers no edit in its cells", async () => {
    renderSheet({ rows: [row({ locked: true, payment: { id: "p1", paidMinor: 500000, issuedAt: "2026-10-31T10:00:00Z", salaryMinor: 520000, overtimeMinor: 0, deductionsMinor: 20000, computedMinor: 500000 } })] });
    fireEvent.click(await screen.findByTestId("cell-s1-2026-10-07"));
    await screen.findByTestId("cell-drawer");
    expect(screen.queryByTestId("state-buttons")).toBeNull();
    expect(screen.queryByTestId("add-times")).toBeNull();
  });

  test("the calculator shows the day wage and pays the amount typed, prefilled with the computed figure", async () => {
    const { posts } = renderSheet();
    fireEvent.change(await screen.findByTestId("salary-input"), { target: { value: "5200" } });
    expect((await screen.findByTestId("salary-day-wage")).textContent).toContain("200.00");
    fireEvent.click(await screen.findByTestId("salary-pay"));
    await waitFor(() => expect(posts.find((p) => p.path === "/api/attendance/salary/pay")?.body).toEqual({ staffMemberId: "s1", month: "2026-10", salaryMinor: 520000, multiplier: 1, paidMinor: 502917 }));
  });

  test("a paid month offers the void to the owner only", async () => {
    const paid = [row({ locked: true, payment: { id: "p1", paidMinor: 500000, issuedAt: "2026-10-31T10:00:00Z", salaryMinor: 520000, overtimeMinor: 0, deductionsMinor: 20000, computedMinor: 500000 } })];
    renderSheet({ rows: paid });
    await screen.findByTestId("salary-paid");
    expect(screen.queryByTestId("salary-void")).toBeNull();
    cleanup();
    renderSheet({ rows: paid, isOwner: true });
    expect(await screen.findByTestId("salary-void")).toBeTruthy();
  });

  test("without salaries.pay there is no calculator and no salary request", async () => {
    const { authFetch } = renderSheet({ canPay: false });
    await screen.findByTestId("timesheet-grid");
    expect(screen.queryByTestId("salary-calculator")).toBeNull();
    expect(authFetch.mock.calls.some(([path]) => String(path).includes("/salary/"))).toBe(false);
  });

  test("the month prints on one Arabic sheet: the grid's letters and overtime, and each person's salary summary under it", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    const paid = { id: "p1", paidMinor: 500000, issuedAt: "2026-10-31T10:00:00Z", salaryMinor: 520000, overtimeMinor: 3750, deductionsMinor: 20833, computedMinor: 502917 };
    renderSheet({ rows: [row({ payment: paid }), row({ staffMemberId: "s2", fullName: "هالة" })] });
    fireEvent.click(await screen.findByTestId("sheet-print"));
    const sheet = await screen.findByTestId("month-sheet");
    expect(sheet.getAttribute("dir")).toBe("rtl");
    const cells = screen.getAllByTestId("month-sheet-cell").map((c) => c.textContent);
    expect(cells.slice(0, 3)).toEqual(["L+1.5", "H", "A"]);
    const salaries = screen.getAllByTestId("month-sheet-salary").map((r) => r.textContent ?? "");
    expect(salaries[0]).toContain("5,000.00");
    expect(salaries[1]).toContain("لم يُصرف");
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    print.mockRestore();
  });

  test("the month exports to Excel from the server, for the branch and month shown", async () => {
    const { authFetch } = renderSheet();
    fireEvent.click(await screen.findByTestId("sheet-export"));
    await waitFor(() => expect(authFetch.mock.calls.some(([path]) => path === "/api/attendance/timesheet/export?branchId=b1&month=2026-10")).toBe(true));
  });

  test("the requests tab approves, and a rejection needs its note", async () => {
    const { posts } = renderSheet();
    fireEvent.click(await screen.findByTestId("sheet-tab-requests"));
    fireEvent.click(await screen.findByTestId("approve-q1"));
    await waitFor(() => expect(posts[0]).toMatchObject({ path: "/api/attendance/requests/q1/decision", body: { decision: "APPROVED" } }));
    fireEvent.click(await screen.findByTestId("reject-q1"));
    expect((screen.getByTestId("reject-confirm") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId("reject-note"), { target: { value: "ضغط عمل" } });
    fireEvent.click(screen.getByTestId("reject-confirm"));
    await waitFor(() => expect(posts[1]).toMatchObject({ body: { decision: "REJECTED", note: "ضغط عمل" } }));
  });
});

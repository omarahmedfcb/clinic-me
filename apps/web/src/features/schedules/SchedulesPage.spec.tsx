// Characterises the schedule editor as it behaves today: who it loads, what it sends, what it hides.
// Written before splitting the file, so the split has something that can fail if behaviour moves.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { t } from "../../i18n/strings.ts";
import { downloadCsv, downloadFile } from "./download.ts";
import { SchedulesPage } from "./SchedulesPage.tsx";

vi.mock("./download.ts", () => ({ downloadCsv: vi.fn(), downloadFile: vi.fn() }));

const DOCTORS = [
  { id: "d1", membershipId: "m1", fullName: "Amal Hassan", title: "Dr.", specialty: "Dermatology", licenseNumber: "1", isActive: true },
  { id: "d2", membershipId: "m2", fullName: "Omar Said", title: "Dr.", specialty: "Paediatrics", licenseNumber: "2", isActive: true },
];

const template = (weekday: number) => ({
  id: `t${weekday}`,
  weekday,
  startTime: "09:00",
  endTime: "17:00",
  validFrom: "2026-01-01",
  validTo: null,
  breaks: [],
});

const SCHEDULES: Record<string, unknown> = {
  d1: {
    doctorId: "d1",
    templates: [6, 0, 1, 2, 3, 4].map(template),
    exceptions: [
      { id: "e1", doctorId: "d1", date: "2026-11-02", type: "BLOCKED", startTime: "10:00", endTime: "11:00", reason: "meeting" },
    ],
  },
  d2: { doctorId: "d2", templates: [], exceptions: [] },
};

const weekFrom = (from: string) =>
  [0, 1, 2, 3, 4, 5, 6].map((offset) => {
    const at = new Date(`${from}T12:00:00Z`);
    at.setUTCDate(at.getUTCDate() + offset);
    return { date: at.toISOString().slice(0, 10), working: [], busy: [], free: [], fullyBooked: false };
  });

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

type Call = { path: string; method: string; body: unknown };
let calls: Call[] = [];
let overrides: Record<string, () => Response> = {};

async function api(path: string, init?: RequestInit): Promise<Response> {
  const method = init?.method ?? "GET";
  calls.push({ path, method, body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined });
  const override = overrides[`${method} ${path.split("?")[0]}`];
  if (override !== undefined) return override();
  if (path === "/api/doctors") return json(DOCTORS);
  const schedule = /^\/api\/doctors\/(\w+)\/schedule$/.exec(path);
  if (schedule !== null && method === "GET") return json(SCHEDULES[schedule[1] ?? ""]);
  if (path.startsWith("/api/schedule/range")) return json({ days: weekFrom(new URL(path, "http://x").searchParams.get("from") ?? "") });
  return json({}, 200);
}

const ADMIN = {
  user: { id: "u1", fullName: "Admin", phoneE164: "+201000000000", email: null, locale: null },
  membershipId: "m-admin",
  tenantId: "t1",
  currency: "EGP",
  role: "ADMIN",
  memberships: [{ membershipId: "m-admin", tenantId: "t1", tenantName: "Nile Clinic", tenantSlug: "nile", role: "ADMIN" }],
  permissions: { "doctorSchedules.manage": "full" },
};
let me: Record<string, unknown> = ADMIN;

vi.mock("../auth/session.tsx", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("../auth/session.tsx");
  return { ...actual, useSession: () => ({ authFetch: api, me }) };
});

const gets = (path: string) => calls.filter((call) => call.method === "GET" && call.path === path).length;
const doctorLine = (d: (typeof DOCTORS)[number]) => `${d.title} ${d.fullName} — ${d.specialty}`;

function renderPage() {
  return render(
    <LocaleProvider>
      <SchedulesPage />
    </LocaleProvider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-26T09:00:00Z"));
  calls = [];
  overrides = {};
  me = ADMIN;
  vi.mocked(downloadCsv).mockClear();
  vi.mocked(downloadFile).mockClear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the schedule editor, characterised before the split", () => {
  test("an admin gets a picker, the first doctor, and that doctor's week from Saturday", async () => {
    renderPage();
    await waitFor(() => expect(gets("/api/doctors/d1/schedule")).toBe(1));
    expect(gets("/api/schedule/range?doctorId=d1&from=2026-10-24&to=2026-10-30")).toBeGreaterThan(0);
    expect(screen.getByLabelText(t("schedules.doctor.label"))).toBeTruthy();
    expect(await screen.findByRole("button", { name: t("schedules.exceptions.remove") })).toBeTruthy();
  });

  test("ruled 2026-11-26: «حجز إجازة» comes first, outside the folds, then the five sections in order", async () => {
    renderPage();
    const order = ["day-off", "section-schedule-hours", "section-schedule-rest", "section-schedule-exceptional", "section-schedule-caps", "section-schedule-unavailable"];
    const nodes = await Promise.all(order.map((id) => screen.findByTestId(id)));
    for (let i = 1; i < nodes.length; i += 1) expect(nodes[i - 1]!.compareDocumentPosition(nodes[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(nodes[0]!.closest("[data-testid^='section-']")).toBeNull();
    expect(screen.getByTestId("section-schedule-hours-toggle").textContent).toContain("ساعات عمل الطبيب");
    expect(screen.getByTestId("section-schedule-rest-toggle").textContent).toContain("أيام الراحة");
    expect(screen.getByTestId("section-schedule-exceptional-toggle").textContent).toContain("مواعيد استثنائية");
    expect(screen.getByTestId("section-schedule-caps-toggle").textContent).toContain("الحد اليومي لكل خدمة");
    expect(screen.getByTestId("section-schedule-unavailable-toggle").textContent).toContain("أيام وأوقات غير متاحة");
  });

  test("a doctor is pinned to their own schedule, shown as a label, and a first-time doctor gets the settings open", async () => {
    me = { ...ADMIN, role: "DOCTOR", membershipId: "m2", permissions: { "doctorSchedules.manage": "own" } };
    renderPage();
    await waitFor(() => expect(gets("/api/doctors/d2/schedule")).toBe(1));
    expect(gets("/api/doctors/d1/schedule")).toBe(0);
    expect(screen.queryByLabelText(t("schedules.doctor.label"))).toBeNull();
    expect(screen.getAllByText(doctorLine(DOCTORS[1]!)).length).toBeGreaterThan(0);
    expect(await screen.findByText(t("schedules.settings.firstTime"))).toBeTruthy();
  });

  test("switching doctor loads the other schedule", async () => {
    renderPage();
    await waitFor(() => expect(gets("/api/doctors/d1/schedule")).toBe(1));
    fireEvent.change(screen.getByLabelText(t("schedules.doctor.label")), { target: { value: "d2" } });
    await waitFor(() => expect(gets("/api/doctors/d2/schedule")).toBe(1));
    expect(await screen.findByText(t("schedules.settings.firstTime"))).toBeTruthy();
  });

  test("turning Thursday into a rest day and saving sends the week without it, then reloads", async () => {
    renderPage();
    fireEvent.click(await screen.findByTestId("schedule-rest-4"));
    fireEvent.click(screen.getByTestId("schedule-rest-save"));
    await waitFor(() => expect(calls.some((call) => call.method === "PUT")).toBe(true));
    const put = calls.find((call) => call.method === "PUT")!;
    expect(put.path).toBe("/api/doctors/d1/schedule/templates");
    const sent = (put.body as { templates: { weekday: number; startTime: string; endTime: string }[] }).templates;
    expect(sent.map((row) => row.weekday).sort()).toEqual([0, 1, 2, 3, 6]);
    expect(new Set(sent.map((row) => `${row.startTime}-${row.endTime}`))).toEqual(new Set(["09:00-17:00"]));
    await waitFor(() => expect(gets("/api/doctors/d1/schedule")).toBe(2));
  });

  test("removing an exception deletes it and reloads", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: t("schedules.exceptions.remove") }));
    await waitFor(() =>
      expect(calls.some((call) => call.method === "DELETE" && call.path === "/api/doctors/d1/schedule/exceptions/e1")).toBe(true),
    );
    await waitFor(() => expect(gets("/api/doctors/d1/schedule")).toBe(2));
  });

  test("ruled 2026-11-26: schedule settings have no week view", async () => {
    renderPage();
    await screen.findByTestId("day-off");
    expect(screen.queryByText("الأسبوع")).toBeNull();
    expect(screen.queryByRole("button", { name: "الأسبوع التالي" })).toBeNull();
    expect(screen.queryByRole("button", { name: "هذا الأسبوع" })).toBeNull();
  });

  test("ruled 2026-11-26: two fixed breaks set once in the doctor's hours are saved on every working day", async () => {
    renderPage();
    fireEvent.click(await screen.findByTestId("schedule-fixed-break-add"));
    fireEvent.change(screen.getByTestId("schedule-fixed-break-0-to"), { target: { value: "13:45" } });
    fireEvent.click(screen.getByTestId("schedule-fixed-break-add"));
    fireEvent.change(screen.getByTestId("schedule-fixed-break-1-from"), { target: { value: "17:30" } });
    fireEvent.change(screen.getByTestId("schedule-fixed-break-1-to"), { target: { value: "17:45" } });
    fireEvent.click(screen.getByTestId("schedule-hours-save"));
    await waitFor(() => expect(calls.some((call) => call.method === "PUT")).toBe(true));
    const sent = (calls.find((call) => call.method === "PUT")!.body as { templates: { breaks: { startTime: string; endTime: string }[] }[] }).templates;
    expect(sent).toHaveLength(6);
    expect(sent.map((row) => row.breaks.map((b) => `${b.startTime}-${b.endTime}`))).toEqual(sent.map(() => ["13:00-13:45", "17:30-17:45"]));
  });

  test("ruled 2026-11-26: an exceptional row is a working weekday only, from, to and a kind, saved on that weekday alone", async () => {
    renderPage();
    fireEvent.click(await screen.findByTestId("section-schedule-exceptional-toggle"));
    fireEvent.click(screen.getByTestId("schedule-exceptional-add"));
    fireEvent.click(screen.getByTestId("schedule-exceptional-add"));
    const [hours, pause] = screen.getAllByTestId("schedule-exceptional-row");
    const days = [...(hours!.querySelector("[data-testid='exceptional-day']") as HTMLSelectElement).options].map((option) => option.value);
    expect(days).not.toContain("5");
    expect(days).toHaveLength(6);
    const field = (row: HTMLElement, id: string) => row.querySelector(`[data-testid='${id}']`) as HTMLElement;
    fireEvent.change(field(hours!, "exceptional-day"), { target: { value: "4" } });
    fireEvent.change(field(hours!, "exceptional-to"), { target: { value: "14:00" } });
    fireEvent.change(field(pause!, "exceptional-day"), { target: { value: "2" } });
    fireEvent.change(field(pause!, "exceptional-kind"), { target: { value: "break" } });
    fireEvent.change(field(pause!, "exceptional-from"), { target: { value: "11:00" } });
    fireEvent.change(field(pause!, "exceptional-to"), { target: { value: "11:15" } });
    fireEvent.click(screen.getByTestId("schedule-exceptional-save"));
    await waitFor(() => expect(calls.some((call) => call.method === "PUT")).toBe(true));
    type Sent = { weekday: number; startTime: string; endTime: string; breaks: { startTime: string; endTime: string }[] };
    const sent = (calls.find((call) => call.method === "PUT")!.body as { templates: Sent[] }).templates;
    const of = (weekday: number) => sent.find((row) => row.weekday === weekday)!;
    expect(`${of(4).startTime}-${of(4).endTime}`).toBe("09:00-14:00");
    expect(of(2).breaks.map((b) => `${b.startTime}-${b.endTime}`)).toEqual(["11:00-11:15"]);
    expect(sent.filter((row) => row.weekday !== 4).every((row) => `${row.startTime}-${row.endTime}` === "09:00-17:00")).toBe(true);
    expect(sent.filter((row) => row.weekday !== 2).every((row) => row.breaks.length === 0)).toBe(true);
  });

  test("ruled 2026-11-26: a daily cap is a row of day, service and cap; saving writes that day, and any service left out stays open", async () => {
    const capSettings = {
      caps: [{ branchId: "b1", weekday: 0, serviceId: "s1", cap: 3 }],
      services: [{ id: "s1", nameAr: "كشف", nameEn: "Consult" }, { id: "s2", nameAr: "متابعة", nameEn: "Follow-up" }],
      days: [{ branchId: "b1", weekday: 0, branchName: "Main" }, { branchId: "b1", weekday: 1, branchName: "Main" }],
    };
    overrides = { "GET /api/doctors/d1/schedule/caps": () => json(capSettings), "PUT /api/doctors/d1/schedule/caps": () => json(capSettings) };
    renderPage();
    const [first] = await screen.findAllByTestId("caps-row");
    expect((first!.querySelector("[data-testid='caps-row-cap']") as HTMLInputElement).value).toBe("3");
    fireEvent.click(screen.getByTestId("caps-add"));
    const added = screen.getAllByTestId("caps-row")[1]!;
    fireEvent.change(added.querySelector("[data-testid='caps-row-day']")!, { target: { value: "b1:1" } });
    fireEvent.change(added.querySelector("[data-testid='caps-row-service']")!, { target: { value: "s2" } });
    fireEvent.change(added.querySelector("[data-testid='caps-row-cap']")!, { target: { value: "2" } });
    fireEvent.click(added.querySelector("[data-testid='caps-row-save']")!);
    await waitFor(() => expect(calls.some((call) => call.method === "PUT" && call.path.endsWith("/caps"))).toBe(true));
    expect(calls.find((call) => call.method === "PUT" && call.path.endsWith("/caps"))!.body)
      .toEqual({ branchId: "b1", weekday: 1, caps: [{ serviceId: "s1", cap: null }, { serviceId: "s2", cap: 2 }] });
  });

  test("ruled 2026-11-26: the five sections each fold with a title and an arrow, and the choice is remembered", async () => {
    const ids = ["schedule-hours", "schedule-rest", "schedule-exceptional", "schedule-caps", "schedule-unavailable"];
    const first = renderPage();
    await screen.findByTestId("section-schedule-unavailable");
    const flipped: Record<string, string | null> = {};
    for (const id of ids) {
      const section = screen.getByTestId(`section-${id}`);
      const before = section.getAttribute("data-open");
      fireEvent.click(screen.getByTestId(`section-${id}-toggle`));
      flipped[id] = section.getAttribute("data-open");
      expect(flipped[id]).toBe(before === "true" ? "false" : "true");
      expect(screen.getByTestId(`section-${id}-toggle`).querySelector("svg")).not.toBeNull();
    }
    first.unmount();
    renderPage();
    await screen.findByTestId("section-schedule-unavailable");
    for (const id of ids) expect(screen.getByTestId(`section-${id}`).getAttribute("data-open")).toBe(flipped[id]);
  });

  test("a schedule the caller may not read renders read-only: no exceptions, no spreadsheet", async () => {
    overrides = { "GET /api/doctors/d1/schedule": () => json({ code: "NOT_FOUND" }, 404) };
    renderPage();
    await waitFor(() => expect(gets("/api/doctors/d1/schedule")).toBe(1));
    await waitFor(() => expect(screen.getByRole("button", { name: t("schedules.export.spreadsheet") }).hasAttribute("disabled")).toBe(true));
    expect(screen.queryByText(t("schedules.exceptions.title"))).toBeNull();
  });

  test("the spreadsheet and calendar exports name the doctor, the hours and the week", async () => {
    renderPage();
    const spreadsheet = await screen.findByRole("button", { name: t("schedules.export.spreadsheet") });
    await waitFor(() => expect(spreadsheet.hasAttribute("disabled")).toBe(false));
    fireEvent.click(spreadsheet);
    const [csvName, csv] = vi.mocked(downloadCsv).mock.calls[0]!;
    expect(csvName).toBe(`${t("schedules.export.filename")}-Amal Hassan-2026-10-26.csv`);
    expect(csv).toContain("09:00");
    expect(csv).toContain("Nile Clinic");

    fireEvent.click(screen.getByRole("button", { name: t("schedules.export.calendarFile") }));
    const [icsName, , type] = vi.mocked(downloadFile).mock.calls[0]!;
    expect(icsName).toBe(`${t("schedules.export.filename")}-2026-10-24.ics`);
    expect(type).toBe("text/calendar;charset=utf-8");
  });

  test("a failed doctor list says so, and an empty one says there are no doctors", async () => {
    overrides = { "GET /api/doctors": () => json({}, 500) };
    const failed = renderPage();
    expect((await screen.findAllByText(t("schedules.loadFailed"))).length).toBeGreaterThan(0);
    failed.unmount();

    overrides = { "GET /api/doctors": () => json([]) };
    renderPage();
    expect(await screen.findByText(t("schedules.noDoctors.title"))).toBeTruthy();
  });
});

// DESIGN-SYSTEM.md v2 stage 3b: «الحضور» in the v2 language: the title in Cairo, tabs as a pill bar, the staff and the requests
// as banded tables in cards with initials (staff records have no login, so no photo), a request's status as a pill.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { ToastProvider } from "../../design-system/Toast.tsx";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { t } from "../../i18n/strings.ts";
import { RequestsPanel } from "./RequestsPanel.tsx";
import { StaffRecordsPanel } from "./StaffRecordsPanel.tsx";
import { TimesheetPage } from "./TimesheetPage.tsx";

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const BRANCH = { branchId: "b1", name: "Main", latitude: null, longitude: null, radiusM: 100, mapLatitude: null, mapLongitude: null, weekDays: 6 as const, closedWeekdays: [] };
const STAFF = { id: "s1", fullName: "Amal Fathy", branchId: "b1", branchName: "Main", whatsappE164: "+201001234567", shiftStart: "09:00", shiftEnd: "17:00",
  restWeekday: 5, active: true, enrolled: false, link: null };
const REQUEST = { id: "r1", staffMemberId: "s1", fullName: "Amal Fathy", branchName: "Main", kind: "LEAVE", clinicDate: "2026-12-03", expectedTime: null,
  note: null, createdAt: "2026-12-01T08:00:00Z", status: "PENDING", decisionNote: null, decidedBy: null };
const api = (routes: Record<string, unknown>) => vi.fn(async (path: string) => json(routes[path] ?? []));
const wrap = (node: React.ReactNode) => render(<LocaleProvider><ToastProvider>{node}</ToastProvider></LocaleProvider>);
afterEach(cleanup);

describe("«الحضور» in the v2 language (stage 3b)", () => {
  test("the timesheet's title is the screen's heading in Cairo, and its tabs are a pill bar", async () => {
    wrap(<TimesheetPage authFetch={api({ "/api/attendance/branches": [BRANCH] })} currency="EGP" canPay={false} isOwner={false} readOnly={false} />);
    expect(screen.getByRole("heading", { level: 1, name: t("attendance.timesheet") }).className).toContain("font-heading");
    expect(screen.getByTestId("sheet-tab-grid").className).toContain("bg-primary-soft");
  });

  test("the staff are a banded table in a card, each name with its initials", async () => {
    wrap(<StaffRecordsPanel authFetch={api({ "/api/attendance/staff": [STAFF] })} branches={[BRANCH]} />);
    const card = await screen.findByTestId("staff-card");
    await within(card).findByText("Amal Fathy");
    expect(card.querySelector("thead tr")?.className).toContain("bg-surface-sunken");
    expect(within(card).getByTestId("avatar-initials").textContent).toBe("AF");
  });

  test("a shift reads start to end in Arabic too: the bare time range is set left to right, or the page reverses it", async () => {
    wrap(<StaffRecordsPanel authFetch={api({ "/api/attendance/staff": [STAFF] })} branches={[BRANCH]} />);
    const shift = await screen.findByText("09:00 – 17:00");
    expect(shift.closest("[dir]")?.getAttribute("dir")).toBe("ltr");
  });

  test("a request is a row with initials and its status as a pill", async () => {
    wrap(<RequestsPanel authFetch={api({ "/api/attendance/requests?show=all": [REQUEST] })} onDecided={() => undefined} />);
    const card = await screen.findByTestId("requests-card");
    await within(card).findByText("Amal Fathy");
    expect(within(card).getByTestId("avatar-initials").textContent).toBe("AF");
    expect(within(card).getByTestId("request-status").className).toContain("rounded-full");
  });
});

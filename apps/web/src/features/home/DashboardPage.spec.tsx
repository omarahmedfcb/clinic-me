// HOME-DESIGN §8: «لوحة الإدارة» carries every owner block, each under the capability it already reads with.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { ToastProvider } from "../../design-system/Toast.tsx";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { DashboardPage } from "./DashboardPage.tsx";

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
let permissions: Record<string, string> = {};
const requested: string[] = [];
const ROUTES: Record<string, unknown> = {
  "/api/schedule/day/bookings": { bookings: [{ appointmentId: "1", patientName: "P", doctorId: "d", doctorName: "د. سارة", serviceId: "s", serviceName: "S", startsAt: "2099-01-01T08:00:00Z", status: "ARRIVED" }] },
  "/api/payments/overview": { outstandingMinor: 45_000, charges: [{ balanceMinor: 45_000 }] },
  "/api/whatsapp/outbound/failed-today": { failed: 2 },
  "/api/reports/payments?period=DAY": { collectedMinor: 120_000, byDoctor: [] },
  "/api/reports/payments?period=MONTH": { collectedMinor: 3_400_000, byDoctor: [] },
  "/api/reports/profit-and-loss": { netMinor: 2_500_000 },
  "/api/operator-messages/unread": { unread: 1 },
  "/api/team-threads": { threads: [], unread: 2 },
  "/api/doctor-limit-requests": { requests: [{ status: "PENDING" }] },
};
const api = vi.fn(async (path: string) => {
  requested.push(path);
  const match = Object.keys(ROUTES).find((prefix) => path.startsWith(prefix));
  return match === undefined ? new Response("{}", { status: 404 }) : json(ROUTES[match]);
});
vi.mock("../auth/session.tsx", async () => {
  const actual = await vi.importActual<typeof import("../auth/session.tsx")>("../auth/session.tsx");
  return { ...actual, useSession: () => ({ authFetch: api, me: { user: { fullName: "منى" }, role: "OWNER", currency: "EGP", permissions,
    subscriptionNotice: { endsOn: "2026-11-25", daysLeft: 10 } } }) };
});

afterEach(() => { cleanup(); requested.length = 0; });
const value = async (testId: string) => (await screen.findByTestId(`${testId}-value`)).textContent;

describe("the admin dashboard", () => {
  test("every owner block: revenue, net, unpaid, failed WhatsApp, per-doctor bookings, subscription, unread, limit requests", async () => {
    permissions = { "payments.read": "full", "reports.financial": "full", "expenses.read": "full", "clinicSettings.manage": "full" };
    render(<LocaleProvider><ToastProvider><DashboardPage onNavigate={vi.fn()} /></ToastProvider></LocaleProvider>);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("لوحة الإدارة");
    expect(await value("home-owner-revenue-today")).toContain("1,200");
    expect(await value("home-owner-revenue-month")).toContain("34,000");
    expect(await value("home-owner-net-month")).toContain("25,000");
    expect(await value("home-desk-unpaid")).toContain("1");
    expect(await value("home-desk-failed")).toBe("2");
    expect(screen.getByTestId("home-desk-per-doctor").textContent).toContain("د. سارة");
    expect(screen.getByTestId("home-owner-subscription").textContent).toContain("10");
    expect([await value("home-owner-unread"), await value("home-owner-limit-requests")]).toEqual(["3", "1"]);
  });

  test("the desk's check-in action is not on the dashboard, and its counts are (the #317 preview)", async () => {
    permissions = { "payments.read": "full", "reports.financial": "full", "expenses.read": "full", "clinicSettings.manage": "full" };
    render(<LocaleProvider><ToastProvider><DashboardPage onNavigate={vi.fn()} /></ToastProvider></LocaleProvider>);
    expect(await value("home-desk-bookings")).toBe("1");
    expect(await value("home-desk-arrived")).toBe("1");
    expect(screen.queryByTestId("home-check-in")).toBeNull();
    expect(screen.queryByText("تسجيل الوصول")).toBeNull();
  });

  test("a block the caller may not read is neither fetched nor shown", async () => {
    permissions = { "clinicSettings.manage": "full" };
    render(<LocaleProvider><ToastProvider><DashboardPage onNavigate={vi.fn()} /></ToastProvider></LocaleProvider>);
    await value("home-owner-limit-requests");
    expect(screen.queryByTestId("home-owner-revenue")).toBeNull();
    expect(screen.queryByTestId("home-desk-unpaid")).toBeNull();
    expect(requested.some((path) => path.startsWith("/api/reports/") || path.startsWith("/api/payments/"))).toBe(false);
  });
});

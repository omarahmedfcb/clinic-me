// DESIGN-SYSTEM.md v2 stage 3a: the queue in the v2 language: the title in Cairo, each doctor a card with a count, each row a
// person's row with initials and a status pill, and an empty day offering its one action only to someone who may book.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { ToastProvider } from "../../design-system/Toast.tsx";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { t, type TranslationKey } from "../../i18n/strings.ts";
import { QueuePage } from "./QueuePage.tsx";

const json = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const DOCTORS = [{ id: "d1", membershipId: "m1", fullName: "Amal Hassan", title: "Dr.", specialty: "Dermatology", licenseNumber: "1", isActive: true }];
const entry = (id: string, patientName: string, status: string) => ({
  appointmentId: id, patientId: `p-${id}`, patientName, coverage: { standing: "NONE" }, doctorId: "d1", serviceId: "s1", status,
  scheduledStart: "2026-10-26T07:00:00Z", scheduledEnd: "2026-10-26T07:30:00Z", arrivedAt: null, waitingStartedAt: null,
  consultationStartedAt: null, waitedMs: null, isWalkIn: false, visitStatus: null,
});
let entries: unknown[] = [];
let granted: string[] = [];
const api = async (path: string): Promise<Response> =>
  path === "/api/doctors" ? json(DOCTORS)
    : path.startsWith("/api/queue/today") ? json({ date: "2026-10-26", entries })
      : path.startsWith("/api/no-shows/pending") ? json({ candidates: [] })
        : path.startsWith("/api/transfers") ? json({ transfers: [] }) : json({});

vi.mock("../auth/session.tsx", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("../auth/session.tsx");
  return { ...actual, useSession: () => ({ authFetch: api, me: {
    user: { id: "u1", fullName: "Staff", phoneE164: "+201000000000", email: null, locale: null }, membershipId: "m-desk", tenantId: "t1",
    currency: "EGP", role: "RECEPTIONIST", memberships: [],
    permissions: Object.fromEntries(["appointments.queueActions", "appointments.write"].map((key) => [key, granted.includes(key) ? "full" : "none"])),
  } }) };
});

const label = (key: string) => t(key as TranslationKey);
const renderPage = () => render(<LocaleProvider><ToastProvider><QueuePage /></ToastProvider></LocaleProvider>);
afterEach(() => cleanup());

describe("the queue in the v2 language (stage 3a)", () => {
  test("the title is the screen's heading in Cairo, and each doctor's card counts its patients", async () => {
    entries = [entry("e1", "Sara Ali", "BOOKED"), entry("e2", "Hany Fouad", "WAITING")];
    granted = ["appointments.queueActions", "appointments.write"];
    renderPage();
    await screen.findByRole("button", { name: "Sara Ali" });
    expect(screen.getByRole("heading", { level: 1, name: label("queue.title") }).className).toContain("font-heading");
    const card = screen.getByRole("heading", { name: "Dr. Amal Hassan" }).closest("section") as HTMLElement;
    expect(within(card).getByText("2")).toBeTruthy();
  });

  test("a row is a person's row: initials, the name, and the status as a pill", async () => {
    entries = [entry("e1", "Sara Ali", "BOOKED")];
    renderPage();
    const row = (await screen.findByRole("button", { name: "Sara Ali" })).closest("li") as HTMLElement;
    expect(within(row).getByTestId("avatar-initials").textContent).toBe("SA");
    expect(within(row).getByTestId("status-pill").getAttribute("data-status")).toBe("BOOKED");
  });

  test("an empty day offers booking to someone who may book, and nothing to someone who may not", async () => {
    entries = [];
    granted = ["appointments.queueActions", "appointments.write"];
    renderPage();
    await screen.findByText(label("queue.empty.title"));
    expect(screen.getAllByRole("button", { name: label("booking.action") })).toHaveLength(2);
    cleanup();
    granted = [];
    renderPage();
    await screen.findByText(label("queue.empty.title"));
    expect(screen.queryAllByRole("button", { name: label("booking.action") })).toHaveLength(0);
  });
});

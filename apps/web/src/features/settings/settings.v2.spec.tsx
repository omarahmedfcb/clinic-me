// DESIGN-SYSTEM.md v2 stage 3b: clinic settings, services, specialty fields and patient import in the v2 language: Cairo titles,
// the letterhead saving from its action bar, a banded services table whose empty state offers adding one, and an import preview table.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { t, type TranslationKey } from "../../i18n/strings.ts";
import { ImportPatientsDialog } from "../patients/import/ImportPatientsDialog.tsx";
import type { ImportReport } from "../patients/import/patient-import-api.ts";
import { ServicesPage } from "../services/ServicesPage.tsx";
import { ClinicSettingsPage } from "./ClinicSettingsPage.tsx";

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const label = (key: string) => t(key as TranslationKey);
const state = vi.hoisted(() => {
  const held = { services: [] as unknown[] };
  const authFetch = async () => new Response(JSON.stringify(held.services), { status: 200, headers: { "content-type": "application/json" } });
  return { held, session: { authFetch, me: { currency: "EGP", permissions: {} } } };
});
vi.mock("../auth/session.tsx", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("../auth/session.tsx");
  return { ...actual, useSession: () => state.session };
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("clinic settings, services, specialty fields and import in the v2 language (stage 3b)", () => {
  test("the clinic settings title is the screen's heading in Cairo, and the letterhead saves from its action bar", async () => {
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => "blob:stub");
    const identity = { name: "Nile Clinic", address: "Cairo", phone: "+201001234567", secondaryPhone: null, hasLogo: false };
    const authFetch = vi.fn(async (_path: string, init?: RequestInit) => json(init?.method === "PUT" ? identity : identity));
    render(<LocaleProvider><ClinicSettingsPage authFetch={authFetch} /></LocaleProvider>);
    await screen.findByDisplayValue("Nile Clinic");
    expect(screen.getByRole("heading", { level: 1, name: label("settings.clinic.title") }).className).toContain("font-heading");
    const bar = within(screen.getByTestId("clinic-letterhead")).getByTestId("action-bar");
    fireEvent.click(within(bar).getByTestId("save-clinic"));
    expect((await within(bar).findByTestId("clinic-save-state")).textContent).toBe(label("settings.saved"));
  });

  test("services are a banded table, and an empty catalogue offers adding the first service", async () => {
    state.held.services = [{ id: "s1", nameAr: "كشف", nameEn: "Consultation", type: "NEW", durationMinutes: 30, bufferMinutes: 0, priceMinor: 30000, isActive: true, futureAppointmentCount: 0 }];
    render(<LocaleProvider><ServicesPage /></LocaleProvider>);
    const table = (await screen.findByText("Consultation")).closest("table") as HTMLElement;
    expect(table.querySelector("thead tr")?.className).toContain("bg-surface-sunken");
    expect(within(table).getByTestId("service-status").textContent).toBe(label("services.active"));
    cleanup();
    state.held.services = [];
    render(<LocaleProvider><ServicesPage /></LocaleProvider>);
    await screen.findByText(label("services.empty.title"));
    expect(screen.getAllByRole("button", { name: label("services.add") })).toHaveLength(2);
  });

  test("the import preview is a table per section with each patient's initials, and its counts are tinted tiles", async () => {
    const report: ImportReport = {
      counts: { create: 1, skipped: 0, errors: 1 },
      create: [{ row: 2, fullName: "Sara Mahmoud", fileNumber: null, oldFileNumber: null, fileNumberNote: null }],
      skipped: [], errors: [{ row: 3, fullName: "Mona Said", reason: "INVALID_PHONE" }],
    } as ImportReport;
    render(<LocaleProvider><ImportPatientsDialog authFetch={async () => json({ preview: report, alreadyImported: null })} onClose={() => undefined} /></LocaleProvider>);
    fireEvent.change(screen.getByTestId("import-file"), { target: { files: [new File(["x"], "p.xlsx")] } });
    const created = await screen.findByTestId("import-create");
    expect(within(created).getByRole("table")).toBeTruthy();
    expect(within(created).getByTestId("avatar-initials").textContent).toBe("SM");
    const tiles = within(screen.getByTestId("import-counts")).getAllByRole("definition").map((dd) => dd.parentElement?.getAttribute("data-tone"));
    expect(tiles).toEqual(["0", "plain", "2"]);
  });
});

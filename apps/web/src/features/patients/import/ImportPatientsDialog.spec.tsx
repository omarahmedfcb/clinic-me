// PATIENT-IMPORT-DESIGN on the screen: the template first, a preview naming each row and reason before anything is saved, the
// import's summary with its report of rows not added, and the file refusals in words.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LocaleProvider } from "../../../i18n/locale-context.tsx";
import { translate } from "../../../i18n/strings.ts";
import { SessionProvider, type CurrentUser } from "../../auth/session.tsx";
import { ConsultationsPage } from "../../visits/ConsultationsPage.tsx";
import { PatientsPage } from "../PatientsPage.tsx";
import { ImportPatientsDialog } from "./ImportPatientsDialog.tsx";
import { errorReportCsv, type ImportReport } from "./patient-import-api.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const REPORT: ImportReport = {
  counts: { create: 2, skipped: 2, errors: 1 },
  create: [{ row: 2, fullName: "سارة محمود", fileNumber: 1024, oldFileNumber: 1024, fileNumberNote: null },
    { row: 5, fullName: "كريم عادل", fileNumber: null, oldFileNumber: 7, fileNumberNote: "FILE_NUMBER_TAKEN" }],
  skipped: [{ row: 3, fullName: "علي حسن", reason: "EXISTING_PATIENT" }, { row: 6, fullName: "احمد علي", reason: "REPEATED_ROW", sameAsRow: 4 }],
  errors: [{ row: 4, fullName: "منى سعيد", reason: "INVALID_PHONE" }],
};
const ar = (key: Parameters<typeof translate>[1]) => translate("ar", key);
const file = () => new File(["x"], "patients.xlsx");

function open(api: (path: string, init?: RequestInit) => Promise<Response>) {
  const authFetch = vi.fn(api);
  render(<LocaleProvider><ImportPatientsDialog authFetch={authFetch} onClose={() => undefined} /></LocaleProvider>);
  return authFetch;
}
const choose = () => fireEvent.change(screen.getByTestId("import-file"), { target: { files: [file()] } });

afterEach(cleanup);

describe("importing patients", () => {
  test("the dialog's first control is «تحميل القالب»", () => {
    open(async () => json({}));
    const controls = within(screen.getByTestId("import-dialog")).getAllByRole("button");
    expect(controls[0]?.textContent).toBe("تحميل القالب");
  });

  test("the preview names each row with its reason, writes nothing, and only «استيراد» sends the file to be saved", async () => {
    const authFetch = open(async (path) => (path.endsWith("/preview") ? json({ preview: REPORT, alreadyImported: null }) : json({ imported: { ...REPORT, importId: "imp-1" } })));
    choose();
    const errors = await screen.findByTestId("import-errors");
    expect(errors.textContent).toContain("الصف 4");
    expect(errors.textContent).toContain(ar("patientImport.error.INVALID_PHONE"));
    expect(screen.getByTestId("import-skipped").textContent).toContain("مكرر: نفس الاسم والرقم في الصف 4");
    expect(screen.getByTestId("import-create").textContent).toContain("رقم الملف 1024");
    expect(authFetch.mock.calls.map(([path]) => path)).toEqual(["/api/patients/import/preview"]);
    fireEvent.click(screen.getByTestId("import-confirm"));
    expect((await screen.findByTestId("import-done")).textContent).toContain("imp-1");
    expect(authFetch.mock.calls.map(([path]) => path)).toEqual(["/api/patients/import/preview", "/api/patients/import"]);
    expect(screen.getByTestId("import-report")).toBeTruthy();
  });

  test("nothing new to add leaves «استيراد» disabled", async () => {
    open(async () => json({ preview: { ...REPORT, counts: { create: 0, skipped: 2, errors: 1 }, create: [] }, alreadyImported: null }));
    choose();
    await screen.findByTestId("import-preview");
    expect((screen.getByTestId("import-confirm") as HTMLButtonElement).disabled).toBe(true);
  });

  test("5,001 rows are refused in words, with the count", async () => {
    open(async () => json({ refused: "TOO_MANY_ROWS", rows: 5001 }));
    choose();
    expect((await screen.findByTestId("import-refused")).textContent).toBe("الملف فيه 5001 صفًا، والحد الأقصى 5000. قسّمه إلى أكثر من ملف.");
  });

  test("a file imported before says so at the preview, and the import adds nothing", async () => {
    const already = { importId: "imp-0", importedAt: "2026-11-20T10:00:00.000Z", created: 40, skipped: 0, errors: 0 };
    open(async (path) => (path.endsWith("/preview") ? json({ preview: { ...REPORT, counts: { create: 1, skipped: 0, errors: 0 }, skipped: [], errors: [] }, alreadyImported: already }) : json({ alreadyImported: already })));
    choose();
    expect(await screen.findByTestId("import-already-hint")).toBeTruthy();
    fireEvent.click(screen.getByTestId("import-confirm"));
    expect((await screen.findByTestId("import-already")).textContent).toContain("40");
  });
});

describe("the report of rows not added", () => {
  test("a CSV with a byte-order mark, one line per row not added or renumbered, in row order, reasons in words", () => {
    const csv = errorReportCsv(REPORT, ar);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const lines = csv.slice(1).trim().split("\r\n");
    expect(lines[0]).toBe("الصف,الاسم,النتيجة,السبب");
    expect(lines.slice(1).map((line) => line.split(",")[0])).toEqual(["3", "4", "5", "6"]);
    expect(lines[2]).toBe(`4,منى سعيد,${ar("patientImport.outcome.error")},${ar("patientImport.error.INVALID_PHONE")}`);
    expect(lines[3]).toContain("رقم الملف القديم 7 مستخدم لمريض آخر");
  });
});

const member = (role: CurrentUser["role"], write: "full" | "none"): CurrentUser => ({
  user: { id: "u1", fullName: "شيماء", phoneE164: "+201000000000", email: null, locale: null },
  membershipId: "m1", tenantId: "t1", currency: "EGP", role, memberships: [],
  permissions: { "patients.write": write, "patients.read": "full", "patients.browse": "full" },
});

describe("where «استيراد المرضى» is offered", () => {
  test.each([["RECEPTIONIST", "full", true], ["ADMIN", "full", true], ["OWNER", "none", false]] as const)(
    "on «المرضى» for %s: %s", async (role, write, shown) => {
      vi.stubGlobal("fetch", vi.fn(async () => json({ patients: [], total: 0 })));
      render(<LocaleProvider><SessionProvider initialToken="token" initialMe={member(role, write)} onSignedOut={() => {}}><PatientsPage onOpen={() => undefined} /></SessionProvider></LocaleProvider>);
      await screen.findByText(ar("patients.title"));
      expect(screen.queryByTestId("patients-import") !== null).toBe(shown);
      vi.unstubAllGlobals();
    });

  test("on «مرضاي» for a doctor holding patients.write, and not without it", async () => {
    const authFetch = async () => json([]);
    const view = render(<LocaleProvider><ConsultationsPage authFetch={authFetch} onGoToQueue={() => undefined} tab="MINE" canImport /></LocaleProvider>);
    expect(await screen.findByTestId("patients-import")).toBeTruthy();
    view.unmount();
    render(<LocaleProvider><ConsultationsPage authFetch={authFetch} onGoToQueue={() => undefined} tab="MINE" /></LocaleProvider>);
    await waitFor(() => expect(screen.queryByTestId("patients-import")).toBeNull());
  });
});

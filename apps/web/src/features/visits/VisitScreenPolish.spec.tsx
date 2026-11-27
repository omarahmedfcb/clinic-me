// Ruled 2026-11-21 (the #304 preview): sections fold under remembered headers that still carry their marks; the vitals section follows the
// template versions; a drug the database lacks is added inline to the clinic's list and fills the line.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { t } from "../../i18n/strings.ts";
import { CollapsibleSection, SectionMemory, memoryKey } from "./CollapsibleSection.tsx";
import { DrugNameField } from "./DrugNameField.tsx";
import { sectionsShowVitals, vitalsShown } from "./vitals-visibility.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function Sections({ doctor, content, marks = {} }: { doctor: string | null; content: boolean; marks?: { required?: boolean; unsaved?: boolean } }) {
  return (
    <LocaleProvider>
      <SectionMemory.Provider value={doctor}>
        <CollapsibleSection id="filled" title="Filled" defaultOpen>{<p data-testid="filled-body">body</p>}</CollapsibleSection>
        <CollapsibleSection id="empty" title="Empty" defaultOpen={content} {...marks}>{<p data-testid="empty-body">body</p>}</CollapsibleSection>
      </SectionMemory.Provider>
    </LocaleProvider>
  );
}

beforeEach(() => window.localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("every visit-screen section folds", () => {
  test("with nothing remembered a section follows its default, open or closed", () => {
    render(<Sections doctor="d1" content={false} />);
    expect(screen.getByTestId("filled-body")).toBeTruthy();
    expect(screen.queryByTestId("empty-body")).toBeNull();
    expect(screen.getByTestId("section-empty-toggle").getAttribute("aria-expanded")).toBe("false");
  });

  test("the doctor's choice is remembered per doctor across a reopen, and another doctor starts from the default", () => {
    render(<Sections doctor="d1" content={false} />);
    fireEvent.click(screen.getByTestId("section-empty-toggle"));
    fireEvent.click(screen.getByTestId("section-filled-toggle"));
    cleanup();
    render(<Sections doctor="d1" content={false} />);
    expect(screen.getByTestId("empty-body")).toBeTruthy();
    expect(screen.queryByTestId("filled-body")).toBeNull();
    cleanup();
    render(<Sections doctor="d2" content={false} />);
    expect(screen.queryByTestId("empty-body")).toBeNull();
    expect(screen.getByTestId("filled-body")).toBeTruthy();
    expect(JSON.parse(window.localStorage.getItem(memoryKey("d1")) ?? "{}")).toEqual({ empty: true, filled: false });
  });

  test("blocked storage still folds and unfolds; it is only not remembered", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    render(<Sections doctor="d1" content={false} />);
    fireEvent.click(screen.getByTestId("section-empty-toggle"));
    expect(screen.getByTestId("empty-body")).toBeTruthy();
  });

  test("a folded header still shows the required and unsaved marks", () => {
    render(<Sections doctor="d1" content={false} marks={{ required: true, unsaved: true }} />);
    expect(screen.queryByTestId("empty-body")).toBeNull();
    expect(screen.getByTestId("section-empty-required").textContent).toBe(t("sections.requiredMark"));
    expect(screen.getByTestId("section-empty-unsaved").textContent).toBe(t("sections.unsavedMark"));
  });
});

describe("the vitals section follows the template versions", () => {
  test("hidden only when every specialty section's version hides it; shown with no section; never hidden over a measurement", () => {
    expect(sectionsShowVitals([])).toBe(true);
    expect(sectionsShowVitals([{ showVitals: false }])).toBe(false);
    expect(sectionsShowVitals([{ showVitals: false }, { showVitals: true }])).toBe(true);
    expect(sectionsShowVitals([{}])).toBe(true);
    expect(vitalsShown(false, {})).toBe(false);
    expect(vitalsShown(false, { pulseBpm: 80 })).toBe(true);
  });
});

describe("a drug the database lacks", () => {
  function renderField(api: (path: string, init?: RequestInit) => Promise<Response>) {
    const onChange = vi.fn();
    const authFetch = vi.fn(api);
    render(<LocaleProvider><DrugNameField label="Drug" value="" authFetch={authFetch} appointmentId="a1" onChange={onChange} /></LocaleProvider>);
    return { onChange, authFetch };
  }

  test("is offered for adding when nothing matches, saved with a name and a strength, and fills the line", async () => {
    const { onChange, authFetch } = renderField(async (_path, init) =>
      init?.method === "POST" ? json({ name: "Zentrocal", arabic: "", scientific: null, strength: "500 mg", clinicAdded: true }) : json([]));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "Zentrocal" } });
    fireEvent.mouseDown(await screen.findByTestId("drug-add-offer"));
    fireEvent.change(screen.getByTestId("drug-add-strength"), { target: { value: "500 mg" } });
    fireEvent.click(screen.getByTestId("drug-add-save"));
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith("Zentrocal", "500 mg"));
    const post = authFetch.mock.calls.find(([, init]) => init?.method === "POST")!;
    expect([post[0], JSON.parse(String(post[1]!.body))]).toEqual(["/api/appointments/a1/drugs", { name: "Zentrocal", strength: "500 mg" }]);
  });

  test("a clinic-added drug is listed marked, and choosing it fills its strength too", async () => {
    const { onChange } = renderField(async (path) =>
      path.includes("/drugs?") ? json([{ name: "Zentrocal", arabic: "", scientific: null, strength: "500 mg", clinicAdded: true }]) : json([]));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "Zen" } });
    const option = await screen.findByTestId("drug-option-clinic");
    expect(option.textContent).toContain(t("prescription.clinicAdded"));
    fireEvent.mouseDown(option);
    expect(onChange).toHaveBeenLastCalledWith("Zentrocal", "500 mg");
  });
});

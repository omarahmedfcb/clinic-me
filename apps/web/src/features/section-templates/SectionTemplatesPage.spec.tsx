// Release F3b: the doctor's own-copy screen. Only the caller's own copies are ever requested; default fields are hidden or
// moved, never renamed or removed; own fields are Latin-labelled and at most twenty; a refusal is its sentence.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { t } from "../../i18n/strings.ts";
import { SectionTemplatesPage } from "./SectionTemplatesPage.tsx";
import type { CopyField, SpecialtyTemplateView } from "./section-templates-api.ts";

const DEFAULTS = [
  { key: "lesion_site", label: "Lesion site", type: "text" as const },
  { key: "itch", label: "Itch", type: "yesno" as const },
];
const COPY_FIELDS: CopyField[] = DEFAULTS.map((field) => ({ ...field, source: "default", hidden: false }));
type Copy = Omit<NonNullable<SpecialtyTemplateView["copy"]>, "showVitals"> & { showVitals?: boolean };
const view = (copy: Copy | null, latestShowVitals = true): SpecialtyTemplateView =>
  ({ code: "DERMATOLOGY", position: 1, latestVersion: 1, latestShowVitals, defaults: DEFAULTS, copy: copy === null ? null : { showVitals: true, ...copy }, removalNotes: {} });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function renderPage(handler: (path: string, init?: RequestInit) => Promise<Response>) {
  const fetchMock = vi.fn(handler);
  render(<LocaleProvider><SectionTemplatesPage authFetch={(path, init) => fetchMock(path, init)} /></LocaleProvider>);
  return fetchMock;
}

afterEach(() => cleanup());

describe("my specialty fields (F3b)", () => {
  test("a doctor with no specialty is told so, and no other doctor's copy is ever asked for", async () => {
    const fetchMock = renderPage(async () => json([]));
    await screen.findByTestId("no-specialty");
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(["/api/me/section-templates"]);
  });

  test("ruled 2026-11-26: each specialty is titled in the screen's language and each field shows its Arabic label alone", async () => {
    const arabic = DEFAULTS.map((field) => ({ ...field, labelAr: field.key === "itch" ? "الحكة" : "موضع الآفة" }));
    renderPage(async () => json([{ ...view(null), defaults: arabic }]));
    const defaults = await screen.findByTestId("defaults-DERMATOLOGY");
    expect(defaults.textContent).toContain("موضع الآفة");
    expect(defaults.textContent).not.toContain("Lesion site");
    expect(screen.getByText("الأمراض الجلدية")).toBeDefined();
  });

  test("a field's type reads as its label, never the stored code, on the defaults and in the copy", async () => {
    renderPage(async () => json([view(null)]));
    const defaults = await screen.findByTestId("defaults-DERMATOLOGY");
    expect(defaults.textContent).toContain(t("sectionTemplates.type.text"));
    expect(defaults.textContent).toContain(t("sectionTemplates.type.yesno"));
    expect(defaults.textContent).not.toMatch(/\btext\b|\byesno\b/);
    cleanup();
    renderPage(async () => json([view({ id: "c1", basedOnVersion: 1, fields: COPY_FIELDS })]));
    const copy = await screen.findByTestId("copy-fields");
    expect(copy.textContent).toContain(t("sectionTemplates.type.yesno"));
    expect(copy.textContent).not.toMatch(/\byesno\b/);
  });

  test("with no copy yet the default is shown, and customising makes the copy for that specialty", async () => {
    let made = false;
    const fetchMock = renderPage(async (_path, init) => {
      if (init?.method === "POST") { made = true; return json({ id: "c1", basedOnVersion: 1, fields: COPY_FIELDS }, 201); }
      return json([view(made ? { id: "c1", basedOnVersion: 1, fields: COPY_FIELDS } : null)]);
    });
    expect((await screen.findByTestId("defaults-DERMATOLOGY")).textContent).toContain("Lesion site");
    fireEvent.click(screen.getByTestId("customise-DERMATOLOGY"));
    await screen.findByTestId("copy-fields");
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST") as [string, RequestInit];
    expect([post[0], JSON.parse(String(post[1].body))]).toEqual(["/api/me/section-templates", { code: "DERMATOLOGY" }]);
  });

  test("hiding, reordering and adding an own field saves the whole list: defaults by key, the new field whole", async () => {
    const fetchMock = renderPage(async (_path, init) => (init?.method === "PATCH" ? json({ id: "c1", basedOnVersion: 1, fields: COPY_FIELDS }) : json([view({ id: "c1", basedOnVersion: 1, fields: COPY_FIELDS })])));
    await screen.findByTestId("copy-fields");
    expect(screen.queryByTestId("copy-remove-0")).toBeNull();
    fireEvent.click(screen.getByTestId("copy-hide-1"));
    fireEvent.click(screen.getByTestId("copy-up-1"));
    fireEvent.change(screen.getByTestId("own-label"), { target: { value: "Dermoscopy" } });
    fireEvent.change(screen.getByTestId("own-type"), { target: { value: "long" } });
    fireEvent.click(screen.getByTestId("own-add"));
    fireEvent.click(screen.getByTestId("copy-save"));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(true));
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH") as [string, RequestInit];
    expect(patch[0]).toBe("/api/section-templates/c1");
    expect(JSON.parse(String(patch[1].body))).toEqual({
      fields: [{ key: "itch", hidden: true }, { key: "lesion_site", hidden: false }, { hidden: false, label: "Dermoscopy", type: "long" }],
    });
  });

  test("an own label that is not Latin cannot be added, and says why", async () => {
    renderPage(async () => json([view({ id: "c1", basedOnVersion: 1, fields: COPY_FIELDS })]));
    fireEvent.change(await screen.findByTestId("own-label"), { target: { value: "فروة الرأس" } });
    expect((screen.getByTestId("own-add") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("own-field-form").textContent).toContain("بالحروف الإنجليزية والأرقام والمسافات فقط");
  });

  test("the twentieth own field is the last one that can be added", async () => {
    const own: CopyField[] = Array.from({ length: 20 }, (_, i) => ({ key: `own_${i}`, label: `Own ${i}`, type: "text", source: "own", hidden: false }));
    renderPage(async () => json([view({ id: "c1", basedOnVersion: 1, fields: [...COPY_FIELDS, ...own] })]));
    fireEvent.change(await screen.findByTestId("own-label"), { target: { value: "One more" } });
    expect((screen.getByTestId("own-add") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("own-count").textContent).toContain("20");
  });

  test("a default field the server refuses to change is its sentence, naming the field, never the code", async () => {
    renderPage(async (_path, init) => (init?.method === "PATCH" ? json({ code: "DEFAULT_FIELD_FIXED", params: { name: "lesion_site" } }, 422) : json([view({ id: "c1", basedOnVersion: 1, fields: COPY_FIELDS })])));
    fireEvent.click(await screen.findByTestId("copy-save"));
    const message = await screen.findByTestId("copy-message");
    expect(message.textContent).toContain("lesion_site");
    expect(message.textContent).not.toContain("DEFAULT_FIELD_FIXED");
  });

  test("an own field cannot be a chart: the type picker never offers it", async () => {
    renderPage(async () => json([view({ id: "c1", basedOnVersion: 1, fields: COPY_FIELDS })]));
    const options = Array.from((await screen.findByTestId("own-type")).querySelectorAll("option")).map((option) => option.getAttribute("value"));
    expect(options).toEqual(["text", "long", "number", "choice", "yesno", "date"]);
  });
});

describe("a newer default version (CHARTS-DESIGN §3)", () => {
  const V1: CopyField[] = [
    { key: "weight", label: "Weight", type: "number", unit: "kg", source: "default", hidden: false },
    { key: "feeding", label: "Feeding", type: "text", source: "default", hidden: true },
    { key: "own_1", label: "Sleep", type: "text", source: "own", hidden: false },
  ];
  const V2_DEFAULTS = [
    { key: "growth_chart", label: "Growth chart", type: "chart" as const, component: "growth" as const, componentVersion: 1 },
    { key: "feeding", label: "Feeding", type: "text" as const },
  ];
  const V2_COPY: CopyField[] = [{ ...V2_DEFAULTS[0]!, source: "default", hidden: false }, V1[1]!, V1[2]!];
  const NOTE = { en: "now read from the visit's vitals", ar: "تُقرأ الآن من العلامات الحيوية للزيارة" };
  const paeds = (copy: Copy | null, latestShowVitals = true): SpecialtyTemplateView =>
    ({ code: "PAEDIATRICS", position: 1, latestVersion: 2, latestShowVitals, defaults: V2_DEFAULTS, copy: copy === null ? null : { showVitals: true, ...copy }, removalNotes: { weight: NOTE } });

  test("ruled 2026-11-21: a version that hides the vitals section says so in its offer, and one that changes nothing there says nothing", async () => {
    renderPage(async () => json([paeds({ id: "c1", basedOnVersion: 1, fields: V1 }, false)]));
    expect((await screen.findByTestId("adoption-vitals-PAEDIATRICS")).textContent).toBe(t("sectionTemplates.vitalsHidden"));
    cleanup();
    renderPage(async () => json([paeds({ id: "c1", basedOnVersion: 1, fields: V1 })]));
    await screen.findByTestId("adoption-PAEDIATRICS");
    expect(screen.queryByTestId("adoption-vitals-PAEDIATRICS")).toBeNull();
  });

  test("is offered naming what it adds and what it removes, and adopting asks for this copy only", async () => {
    let adopted = false;
    const fetchMock = renderPage(async (_path, init) => {
      if (init?.method === "POST") { adopted = true; return json({ id: "c1", basedOnVersion: 2, fields: V2_COPY }, 201); }
      return json([paeds(adopted ? { id: "c1", basedOnVersion: 2, fields: V2_COPY } : { id: "c1", basedOnVersion: 1, fields: V1 })]);
    });
    expect((await screen.findByTestId("adoption-adds-PAEDIATRICS")).textContent).toContain("Growth chart");
    expect(screen.getByTestId("adoption-removed-weight").textContent).toContain("Weight");
    expect(screen.getByTestId("adoption-removed-weight").textContent).toContain(NOTE.ar);
    expect(screen.getByTestId("adoption-removes-PAEDIATRICS").textContent).not.toContain("Sleep");
    fireEvent.click(screen.getByTestId("adopt-PAEDIATRICS"));
    await waitFor(() => expect(screen.queryByTestId("adoption-PAEDIATRICS")).toBeNull());
    expect(screen.getByTestId("copy-field-0").textContent).toContain(`Growth chart${t("sectionTemplates.type.chart")}`);
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST") as [string, RequestInit];
    expect(post[0]).toBe("/api/section-templates/c1/adopt");
  });

  test("a copy already on the newest version is offered nothing", async () => {
    renderPage(async () => json([paeds({ id: "c1", basedOnVersion: 2, fields: V2_COPY })]));
    await screen.findByTestId("copy-fields");
    expect(screen.queryByTestId("adoption-PAEDIATRICS")).toBeNull();
  });
});

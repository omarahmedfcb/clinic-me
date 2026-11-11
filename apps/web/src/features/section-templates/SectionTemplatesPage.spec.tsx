// Release F3b: the doctor's own-copy screen. Only the caller's own copies are ever requested; default fields are hidden or
// moved, never renamed or removed; own fields are Latin-labelled and at most twenty; a refusal is its sentence.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { SectionTemplatesPage } from "./SectionTemplatesPage.tsx";
import type { CopyField, SpecialtyTemplateView } from "./section-templates-api.ts";

const DEFAULTS = [
  { key: "lesion_site", label: "Lesion site", type: "text" as const },
  { key: "itch", label: "Itch", type: "yesno" as const },
];
const COPY_FIELDS: CopyField[] = DEFAULTS.map((field) => ({ ...field, source: "default", hidden: false }));
const view = (copy: SpecialtyTemplateView["copy"]): SpecialtyTemplateView => ({ code: "DERMATOLOGY", position: 1, latestVersion: 1, defaults: DEFAULTS, copy });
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
});

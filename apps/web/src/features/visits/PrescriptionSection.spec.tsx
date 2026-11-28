// QA 2026-11-28 B4: the form will not save a line without its dose, frequency and duration with units, and says which line.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { translate, type TranslationKey } from "../../i18n/strings.ts";
import { PrescriptionSection } from "./PrescriptionSection.tsx";

const t = (key: string) => translate("ar", key as TranslationKey);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const BARE = { medicationName: "AMOXICID 500 MG 12 CAPS.", strength: null, form: null, quantity: null, dose: "", frequency: "", duration: "", instructions: null };

function renderForm(answer: (init?: RequestInit) => Response = () => json({ prescriptionId: "p1", notes: null, items: [], printedCount: 0 })) {
  const authFetch = vi.fn(async (path: string, init?: RequestInit) => {
    if (path.endsWith("/prescription") && init?.method === "PUT") return answer(init);
    if (path.endsWith("/prescription")) return json({ prescriptionId: "p1", notes: null, items: [BARE], printedCount: 0 });
    return json([]);
  });
  render(<LocaleProvider><PrescriptionSection authFetch={authFetch} appointmentId="a1" visitId="v1" /></LocaleProvider>);
  const puts = () => authFetch.mock.calls.filter(([path, init]) => path.endsWith("/prescription") && init?.method === "PUT");
  return { puts };
}

/** By its label, with or without the required marker that follows it. */
const field = (label: string): HTMLElement => {
  const owner = [...document.querySelectorAll("label")].find((node) => (node.firstChild?.textContent ?? "") === t(label));
  return document.getElementById(owner?.htmlFor ?? "") as HTMLElement;
};
const fill = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });

afterEach(cleanup);

describe("the prescription form", () => {
  test("the QA pass's line, a drug and nothing else, is not saved, and the form says which line and what is missing", async () => {
    const { puts } = renderForm();
    await screen.findByDisplayValue(BARE.medicationName);
    fireEvent.click(screen.getByRole("button", { name: t("prescription.save") }));
    expect((await screen.findByRole("alert")).textContent).toBe(t("refusal.PRESCRIPTION_DOSE_REQUIRED").replace("{line}", "1"));
    expect(puts()).toEqual([]);
  });

  test("a complete line saves with its three units", async () => {
    const { puts } = renderForm((init) => json({ prescriptionId: "p1", notes: null, items: JSON.parse(String(init?.body)).items, printedCount: 0 }));
    await screen.findByDisplayValue(BARE.medicationName);
    fill("prescription.dose", "1");
    fill("prescription.doseUnit", "TABLET");
    fill("prescription.frequency", "3");
    fill("prescription.frequencyUnit", "PER_DAY");
    fill("prescription.duration", "7");
    fill("prescription.durationUnit", "DAYS");
    fireEvent.click(screen.getByRole("button", { name: t("prescription.save") }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(JSON.parse(String(puts()[0]![1]?.body)).items[0]).toMatchObject({
      dose: "1", doseUnit: "TABLET", frequency: "3", frequencyUnit: "PER_DAY", duration: "7", durationUnit: "DAYS",
    });
    expect(await screen.findByText(t("prescription.saved"))).toBeTruthy();
  });

  test("a refusal from the API is said, not swallowed", async () => {
    renderForm(() => json({ code: "PRESCRIPTION_DOSE_REQUIRED", params: { line: 1, fields: ["dose"] } }, 422));
    await screen.findByDisplayValue(BARE.medicationName);
    fill("prescription.dose", "1");
    fill("prescription.doseUnit", "TABLET");
    fill("prescription.frequency", "");
    fill("prescription.frequencyUnit", "AS_NEEDED");
    fill("prescription.duration", "");
    fill("prescription.durationUnit", "ONGOING");
    fireEvent.click(screen.getByRole("button", { name: t("prescription.save") }));
    expect((await screen.findByRole("alert")).textContent).toBe(t("refusal.PRESCRIPTION_DOSE_REQUIRED").replace("{line}", "1"));
  });
});

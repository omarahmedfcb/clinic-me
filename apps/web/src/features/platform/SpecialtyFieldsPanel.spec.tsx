// Release F6: the console's read of the fields doctors added, grouped by specialty, labels and counts only.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { SpecialtyFieldsPanel } from "./SpecialtyFieldsPanel.tsx";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function renderPanel(body: unknown, status = 200) {
  const fetchMock = vi.fn(async () => json(body, status));
  vi.stubGlobal("fetch", fetchMock);
  render(<LocaleProvider><SpecialtyFieldsPanel /></LocaleProvider>);
  return fetchMock;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the console's specialty fields (F6)", () => {
  test("lists each specialty's added labels with their doctor and clinic counts, and asks only the platform route", async () => {
    const fetchMock = renderPanel({ fields: [
      { code: "DERMATOLOGY", label: "Dermoscopy", fieldType: "long", doctors: 3, clinics: 2 },
      { code: "PAEDIATRICS", label: "Sleep hours", fieldType: "number", doctors: 2, clinics: 1 },
    ] });
    const derm = await screen.findByTestId("specialty-fields-DERMATOLOGY");
    expect(derm.textContent).toContain("Dermoscopy");
    expect(derm.textContent).toContain("3");
    expect(derm.textContent).not.toContain("Sleep hours");
    expect(screen.getByTestId("specialty-fields-PAEDIATRICS").textContent).toContain("Sleep hours");
    expect(String((fetchMock.mock.calls[0] as unknown as [string])[0])).toContain("/platform/specialty-fields");
  });

  test("with nothing added by two doctors yet, says so", async () => {
    renderPanel({ fields: [] });
    expect((await screen.findByTestId("specialty-fields-panel")).textContent).toContain("طبيبان");
  });
});

// From #204: the renewal form sends the two days to the clinic's renewal route, and a refusal is a sentence, never a code.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { RenewSubscription } from "./RenewSubscription.tsx";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function renderForm(response: Response) {
  const fetchMock = vi.fn(async () => response);
  vi.stubGlobal("fetch", fetchMock);
  const onRenewed = vi.fn();
  render(<LocaleProvider><RenewSubscription tenantId="t1" startsOn="2099-01-01" endsOn="2099-12-31" onRenewed={onRenewed} /></LocaleProvider>);
  fireEvent.change(screen.getByTestId("renew-from"), { target: { value: "2100-01-01" } });
  fireEvent.change(screen.getByTestId("renew-to"), { target: { value: "2100-12-31" } });
  fireEvent.click(screen.getByTestId("renew-save"));
  return { fetchMock, onRenewed };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("recording a renewal", () => {
  test("posts both days to the clinic's renewal route", async () => {
    const { fetchMock, onRenewed } = renderForm(json({ subscriptionStartsOn: "2099-01-01", renewalOn: "2100-12-31" }));
    await waitFor(() => expect(onRenewed).toHaveBeenCalled());
    const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toContain("/platform/clinics/t1/renewal");
    expect(JSON.parse(init.body as string)).toEqual({ subscriptionStartsOn: "2100-01-01", renewalOn: "2100-12-31" });
  });

  test("a gap is refused with a sentence, and nothing is called renewed", async () => {
    const { onRenewed } = renderForm(json({ code: "SUBSCRIPTION_GAP", params: { field: "subscriptionStartsOn" } }, 422));
    const alert = await screen.findByTestId("renew-refusal");
    expect(alert.textContent).not.toContain("SUBSCRIPTION_GAP");
    expect(alert.textContent?.length ?? 0).toBeGreaterThan(20);
    expect(onRenewed).not.toHaveBeenCalled();
  });
});

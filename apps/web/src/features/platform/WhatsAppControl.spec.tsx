// Step 9 C: the operator's WhatsApp switch. Disabling shows what it ends before anything is sent, and needs a reason;
// enabling carries no warning; a refusal is a sentence and the dialog stays open.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import type { Clinic } from "./platform-api.ts";
import { WhatsAppControl } from "./WhatsAppControl.tsx";

const TENANT = "11111111-1111-4111-8111-111111111111";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function renderControl(whatsappEnabled: boolean, answer: Response = json({ enabled: !whatsappEnabled })) {
  const fetchMock = vi.fn(async () => answer);
  vi.stubGlobal("fetch", fetchMock);
  const onChanged = vi.fn();
  render(<LocaleProvider><WhatsAppControl clinic={{ tenantId: TENANT, name: "Shifa", whatsappEnabled } as Clinic} onChanged={onChanged} /></LocaleProvider>);
  return { fetchMock, onChanged };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the operator's WhatsApp switch", () => {
  test("disabling shows what it ends, sends nothing without a reason, then sends enabled: false with it", async () => {
    const { fetchMock, onChanged } = renderControl(true);
    fireEvent.click(screen.getByTestId(`whatsapp-enabled-${TENANT}`));
    expect(await screen.findByTestId("whatsapp-disable-warning")).toBeTruthy();
    expect((screen.getByTestId("whatsapp-confirm") as HTMLButtonElement).disabled).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByTestId("whatsapp-reason"), { target: { value: "contract ended" } });
    fireEvent.click(screen.getByTestId("whatsapp-confirm"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain(`/platform/clinics/${TENANT}/whatsapp-enabled`);
    expect(JSON.parse(String(init.body))).toEqual({ enabled: false, reason: "contract ended" });
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  test("enabling carries no disable warning and sends enabled: true", async () => {
    const { fetchMock } = renderControl(false);
    fireEvent.click(screen.getByTestId(`whatsapp-enabled-${TENANT}`));
    await screen.findByTestId("whatsapp-dialog");
    expect(screen.queryByTestId("whatsapp-disable-warning")).toBeNull();
    fireEvent.change(screen.getByTestId("whatsapp-reason"), { target: { value: "add-on bought" } });
    fireEvent.click(screen.getByTestId("whatsapp-confirm"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toEqual({ enabled: true, reason: "add-on bought" });
  });

  test("a refusal is shown as a sentence and the dialog stays open", async () => {
    const { onChanged } = renderControl(true, json({ code: "ALREADY_IN_THAT_STATE", params: { status: "DISABLED" } }, 422));
    fireEvent.click(screen.getByTestId(`whatsapp-enabled-${TENANT}`));
    fireEvent.change(await screen.findByTestId("whatsapp-reason"), { target: { value: "x" } });
    fireEvent.click(screen.getByTestId("whatsapp-confirm"));
    expect(await screen.findByTestId("whatsapp-refusal")).toBeTruthy();
    expect(screen.getByTestId("whatsapp-dialog")).toBeTruthy();
    expect(onChanged).not.toHaveBeenCalled();
  });
});

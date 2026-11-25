// INVENTORY-DESIGN §5, §7: the doctor's «المستلزمات» saves picked and scanned items with the draft; the receptionist's purchase grant
// on the staff drawer saves its change at once.
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { ConsumablesSection } from "./ConsumablesSection.tsx";
import { PurchaseGrant } from "./PurchaseGrant.tsx";

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
afterEach(cleanup);

test("a picked item and a scanned one are saved with the draft, a second scan adding one more; out-of-stock is said, never refused", async () => {
  const puts: unknown[] = [];
  const authFetch = vi.fn(async (_path: string, init?: RequestInit) => {
    if (init?.method === "PUT") { puts.push(JSON.parse(String(init.body))); return json({ saved: 1 }); }
    return json({ status: "DRAFT", lines: [], items: [
      { id: "gloves", name: "Gloves", unit: "pair", barcode: "111", inStock: true },
      { id: "gauze", name: "Gauze", unit: "pack", barcode: null, inStock: false },
    ] });
  });
  render(<LocaleProvider><ConsumablesSection authFetch={authFetch} appointmentId="a1" visitId="v1" /></LocaleProvider>);
  fireEvent.click(await screen.findByTestId("section-consumables-toggle"));
  const pick = (await screen.findByTestId("consumable-pick")) as HTMLSelectElement;
  expect([...pick.options].map((o) => o.textContent).join("|")).toContain("Gauze (pack) · ");
  fireEvent.change(pick, { target: { value: "gauze" } });
  await waitFor(() => expect(puts).toHaveLength(1));
  const field = screen.getByTestId("consumable-scan");
  for (const _ of [1, 2]) { fireEvent.change(field, { target: { value: "111" } }); fireEvent.keyDown(field, { key: "Enter" }); }
  await waitFor(() => expect(puts.at(-1)).toEqual({ lines: [{ itemId: "gauze", quantity: 1 }, { itemId: "gloves", quantity: 2 }] }));
  expect(authFetch.mock.calls.filter(([, init]) => init?.method === "PUT").every(([path]) => path === "/api/appointments/a1/visit/v1/consumables")).toBe(true);
});

test("a receptionist's purchase grant reads its state and saves each change at once", async () => {
  const puts: unknown[] = [];
  const authFetch = vi.fn(async (_path: string, init?: RequestInit) => {
    if (init?.method === "PUT") { const body = JSON.parse(String(init.body)) as { granted: boolean }; puts.push(body); return json(body); }
    return json([{ membershipId: "m-desk", fullName: "Desk", granted: false }]);
  });
  render(<LocaleProvider><PurchaseGrant authFetch={authFetch} membershipId="m-desk" /></LocaleProvider>);
  const box = (await screen.findByTestId("purchase-grant-toggle")) as HTMLInputElement;
  expect(box.checked).toBe(false);
  fireEvent.click(box);
  await waitFor(() => expect(box.checked).toBe(true));
  expect(puts).toEqual([{ granted: true }]);
  expect(authFetch.mock.calls.at(-1)?.[0]).toBe("/api/inventory/grants/purchase/m-desk");
});

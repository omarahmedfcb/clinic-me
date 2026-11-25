// INVENTORY-DESIGN §4, §10: a scanned code adds its item's line, an unknown one becomes a new-item line for a manager only, the desk is
// told to ask an administrator, and the saved invoice carries the supplier's trimmed number and its lines in minor units.
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { PurchaseForm } from "./PurchaseForm.tsx";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
afterEach(cleanup);

const GLOVES = { id: "item-gloves", name: "Gloves", unit: "box", brand: null, barcode: "6221234567890" };
function harness(canManage: boolean) {
  const posts: unknown[] = [];
  const authFetch = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === "/api/inventory/purchase/items") return json([GLOVES]);
    if (path.startsWith("/api/inventory/suppliers")) return json(["Nile Supplies"]);
    if (path === "/api/inventory/purchase/barcode/6221234567890") return json(GLOVES);
    if (path.startsWith("/api/inventory/purchase/barcode/")) return json({ code: "NOT_FOUND", params: { resource: "inventoryItem" } }, 404);
    if (path === "/api/inventory/invoices" && init?.method === "POST") { posts.push(JSON.parse(String(init.body))); return json({ id: "inv", totalMinor: 0 }, 201); }
    return json({});
  });
  const onSaved = vi.fn();
  render(<LocaleProvider><PurchaseForm open onOpenChange={() => undefined} authFetch={authFetch} currency="EGP" today="2026-11-24" branchId="branch-a" branchName="A"
    canManage={canManage} onSaved={onSaved} /></LocaleProvider>);
  return { posts, onSaved };
}
const scan = async (code: string) => {
  const field = await screen.findByTestId("invoice-scan");
  fireEvent.change(field, { target: { value: code } });
  fireEvent.keyDown(field, { key: "Enter" });
};

test("a scanned code adds its item's line, and scanning it again adds one more to the same line", async () => {
  const { posts } = harness(true);
  await scan("6221234567890");
  await waitFor(() => expect(screen.getAllByTestId("invoice-line")).toHaveLength(1));
  await scan("6221234567890");
  await waitFor(() => expect((screen.getByTestId("line-quantity") as HTMLInputElement).value).toBe("2"));
  fireEvent.change(screen.getByTestId("invoice-supplier"), { target: { value: "Nile Supplies" } });
  fireEvent.change(screen.getByTestId("line-price"), { target: { value: "12.50" } });
  fireEvent.blur(screen.getByTestId("line-price"));
  expect((screen.getByTestId("invoice-save") as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByTestId("invoice-number"), { target: { value: "   " } });
  expect((screen.getByTestId("invoice-save") as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByTestId("invoice-number"), { target: { value: " F-2041 " } });
  fireEvent.click(screen.getByTestId("invoice-save"));
  await waitFor(() => expect(posts).toEqual([{ branchId: "branch-a", supplierName: "Nile Supplies", supplierInvoiceNumber: "F-2041", purchasedOn: "2026-11-24",
    lines: [{ itemId: "item-gloves", quantity: 2, unitPriceMinor: 1250, expiryDate: null }] }]));
});

test("a manager's unknown code becomes a new-item line saved with the invoice, its barcode carried", async () => {
  const { posts } = harness(true);
  await scan("0000000000000");
  fireEvent.click(await screen.findByTestId("invoice-new-item"));
  expect(screen.getByTestId("line-new-item").textContent).toContain("0000000000000");
  fireEvent.change(screen.getByTestId("line-new-name"), { target: { value: " Cotton roll " } });
  fireEvent.change(screen.getByTestId("line-new-unit"), { target: { value: "roll" } });
  fireEvent.change(screen.getByTestId("line-quantity"), { target: { value: "10" } });
  fireEvent.change(screen.getByTestId("line-price"), { target: { value: "0.30" } });
  fireEvent.blur(screen.getByTestId("line-price"));
  fireEvent.change(screen.getByTestId("invoice-supplier"), { target: { value: "Nile Supplies" } });
  fireEvent.change(screen.getByTestId("invoice-number"), { target: { value: "F-7" } });
  fireEvent.click(screen.getByTestId("invoice-save"));
  await waitFor(() => expect(posts).toEqual([{ branchId: "branch-a", supplierName: "Nile Supplies", supplierInvoiceNumber: "F-7", purchasedOn: "2026-11-24",
    lines: [{ newItem: { name: "Cotton roll", unit: "roll", barcode: "0000000000000" }, quantity: 10, unitPriceMinor: 30, expiryDate: null }] }]));
});

test("a new-item line is offered to a manager without a scan, and never to the desk", () => {
  harness(true);
  fireEvent.click(screen.getByTestId("invoice-new-line"));
  expect(screen.getAllByTestId("line-new-name")).toHaveLength(1);
  cleanup();
  harness(false);
  expect(screen.queryByTestId("invoice-new-line")).toBeNull();
});

test("an unknown code offers a new item with that barcode to a manager, and only says to ask to the desk", async () => {
  harness(true);
  await scan("0000000000000");
  expect((await screen.findByTestId("invoice-unknown-code")).textContent).toContain("0000000000000");
  expect(screen.getByTestId("invoice-new-item").textContent).toBe("صنف جديد بهذا الباركود");
  cleanup();
  harness(false);
  await scan("0000000000000");
  await screen.findByTestId("invoice-unknown-code");
  expect(screen.queryByTestId("invoice-new-item")).toBeNull();
  expect(screen.getByTestId("invoice-ask-admin").textContent).toBe("اطلب من الإدارة إضافته أولًا.");
});

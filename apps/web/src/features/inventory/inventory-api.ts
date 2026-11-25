// INVENTORY-DESIGN: the inventory calls, mirroring apps/api/src/modules/inventory/. Quantities are whole units of the item's own unit
// and money is minor units of the clinic's currency; the barcode lookup is what a keyboard-wedge scan submits.
type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export type Outcome<T> = { ok: true; value: T } | { ok: false; code: string; params: Record<string, unknown> };
async function outcome<T>(response: Response): Promise<Outcome<T>> {
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (response.ok) return { ok: true, value: body as T };
  return { ok: false, code: typeof body["code"] === "string" ? body["code"] : "UNKNOWN", params: (body["params"] as Record<string, unknown>) ?? {} };
}
async function read<T>(response: Response): Promise<T> {
  if (!response.ok) throw new Error(`inventory ${response.status}`);
  return (await response.json()) as T;
}
const sent = (body: unknown) => ({ headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export interface BranchStock { branchId: string; branchName: string; onHand: number; reorderLevel: number | null; reorderSource: "SET" | "DEFAULT" | "NONE"; low: boolean;
  nearestExpiry: string | null; expiring: number; expired: number }
export interface Item { id: string; name: string; unit: string; brand: string | null; barcode: string | null; reorderLevel: number | null; expiryWarningDays: number; active: boolean;
  stock: BranchStock[] }
export interface PickItem { id: string; name: string; unit: string; brand?: string | null; barcode: string | null }
export interface ItemInput { name: string; unit: string; brand: string | null; barcode: string | null; reorderLevel: number | null; expiryWarningDays: number; active?: boolean }
export interface NewItem { name: string; unit: string; barcode: string | null }
export interface InvoiceLine { itemId?: string; newItem?: NewItem; quantity: number; unitPriceMinor: number; expiryDate?: string | null }
export interface Invoice { id: string; branchId: string; branchName: string; supplierName: string; supplierInvoiceNumber: string; purchasedOn: string; totalMinor: number; currency: string; enteredBy: string;
  file: { id: string; fileName: string } | null; used: boolean; void: { reason: string; by: string; at: string } | null;
  lines: { itemName: string; unit: string; quantity: number; unitPriceMinor: number; expiryDate: string | null }[] }
export interface History { item: { id: string; name: string; unit: string };
  batches: { id: string; branchId: string; branchName: string; quantity: number; remaining: number; unitPriceMinor: number; expiryDate: string | null; supplierName: string | null; purchasedOn: string | null }[];
  movements: { id: string; kind: "PURCHASE" | "CONSUMPTION" | "SHORTFALL" | "ADJUSTMENT" | "VOID"; quantity: number; batchId: string | null; branchName: string; reason: string | null; by: string; at: string }[] }
export interface Warnings {
  low: { itemId: string; name: string; unit: string; branchName: string; onHand: number; reorderLevel: number | null }[];
  expiring: { batchId: string; itemId: string; name: string; unit: string; branchName: string; remaining: number; expiryDate: string }[];
  expired: { batchId: string; itemId: string; name: string; unit: string; branchName: string; remaining: number; expiryDate: string }[];
}
export interface StockReport { currency: string; rows: { itemId: string; name: string; unit: string; onHand: number; valueMinor: number; nearestExpiry: string | null }[] }
export interface MovementRow { itemId: string; name: string; unit: string; branchId: string; branchName: string; opening: number; purchased: number; consumed: number; adjustedIn: number;
  adjustedOut: number; shortfall: number; closing: number; openingMinor: number; purchasedMinor: number; consumedMinor: number; adjustedInMinor: number; adjustedOutMinor: number; closingMinor: number }
export interface MovementReport { currency: string; month: string; rows: MovementRow[] }
export interface ConsumablesView { status: string; lines: { itemId: string; name: string; unit: string; quantity: number }[]; items: (PickItem & { inStock: boolean })[] }

export const loadItems = async (authFetch: AuthFetch) => read<Item[]>(await authFetch("/api/inventory/items"));
export const createItem = async (authFetch: AuthFetch, input: ItemInput) => outcome<{ id: string }>(await authFetch("/api/inventory/items", { method: "POST", ...sent(input) }));
export const updateItem = async (authFetch: AuthFetch, id: string, input: Partial<ItemInput>) => outcome<{ id: string }>(await authFetch(`/api/inventory/items/${id}`, { method: "PATCH", ...sent(input) }));
export const loadHistory = async (authFetch: AuthFetch, id: string) => read<History>(await authFetch(`/api/inventory/items/${id}/history`));
export const adjust = async (authFetch: AuthFetch, input: { itemId: string; branchId: string; quantity: number; reason: string; batchId?: string | null; newBatchExpiry?: string | null }) =>
  outcome<{ batchId: string }>(await authFetch("/api/inventory/adjustments", { method: "POST", ...sent(input) }));
export const loadWarnings = async (authFetch: AuthFetch) => read<Warnings>(await authFetch("/api/inventory/warnings"));
export const loadStockReport = async (authFetch: AuthFetch) => read<StockReport>(await authFetch("/api/inventory/reports/stock"));
export const loadMovementReport = async (authFetch: AuthFetch, month: string) =>
  read<MovementReport>(await authFetch(`/api/inventory/reports/movement?${new URLSearchParams({ month }).toString()}`));

export const loadPurchaseGrants = async (authFetch: AuthFetch) => read<{ membershipId: string; fullName: string; granted: boolean }[]>(await authFetch("/api/inventory/grants/purchase"));
export const setPurchaseGrant = async (authFetch: AuthFetch, membershipId: string, granted: boolean) =>
  outcome<{ granted: boolean }>(await authFetch(`/api/inventory/grants/purchase/${membershipId}`, { method: "PUT", ...sent({ granted }) }));

export const loadPurchaseItems = async (authFetch: AuthFetch) => read<PickItem[]>(await authFetch("/api/inventory/purchase/items"));
export const lookupBarcode = async (authFetch: AuthFetch, code: string) => outcome<PickItem>(await authFetch(`/api/inventory/purchase/barcode/${encodeURIComponent(code)}`));
export const loadSuppliers = async (authFetch: AuthFetch, q: string) => read<string[]>(await authFetch(`/api/inventory/suppliers?${new URLSearchParams({ q }).toString()}`));
export const loadInvoices = async (authFetch: AuthFetch, query: { month: string; supplier?: string }) => {
  const params = new URLSearchParams({ month: query.month });
  if (query.supplier) params.set("supplier", query.supplier);
  return read<Invoice[]>(await authFetch(`/api/inventory/invoices?${params.toString()}`));
};
export const saveInvoice = async (authFetch: AuthFetch, input: { branchId: string; supplierName: string; supplierInvoiceNumber: string; purchasedOn: string; officeFileId?: string; lines: InvoiceLine[] }) =>
  outcome<{ id: string; totalMinor: number }>(await authFetch("/api/inventory/invoices", { method: "POST", ...sent(input) }));
export const voidInvoice = async (authFetch: AuthFetch, id: string, reason: string) => outcome<{ voided: true }>(await authFetch(`/api/inventory/invoices/${id}/void`, { method: "POST", ...sent({ reason }) }));
export async function uploadInvoicePhoto(authFetch: AuthFetch, file: File): Promise<Outcome<{ id: string }>> {
  const form = new FormData();
  form.append("file", file);
  return outcome<{ id: string }>(await authFetch("/api/inventory/files", { method: "POST", body: form }));
}
export async function openInvoicePhoto(authFetch: AuthFetch, file: { id: string; fileName: string }): Promise<void> {
  const response = await authFetch(`/api/inventory/files/${file.id}/content`);
  if (!response.ok) throw new Error(`inventory ${response.status}`);
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = file.fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export const loadConsumables = async (authFetch: AuthFetch, appointmentId: string, visitId: string) =>
  read<ConsumablesView>(await authFetch(`/api/appointments/${appointmentId}/visit/${visitId}/consumables`));
export const saveConsumables = async (authFetch: AuthFetch, appointmentId: string, visitId: string, lines: { itemId: string; quantity: number }[]) =>
  outcome<{ saved: number }>(await authFetch(`/api/appointments/${appointmentId}/visit/${visitId}/consumables`, { method: "PUT", ...sent({ lines }) }));

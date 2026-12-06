// INVENTORY-DESIGN §8 screens 2-3: the month's purchase invoices, filtered by supplier text, each with its lines and photo. An invoice
// is never edited: an unused one is voided with a reason, and a used one says it is corrected by adjustments.
import { useCallback, useEffect, useState } from "react";
import { ReceiptText, ShoppingCart } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { Card, DataTable, EmptyState, type Column } from "../../design-system/display.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { Modal } from "../../design-system/overlays.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { useToast } from "../../design-system/Toast.tsx";
import { formatMinor } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../platform/refusal-text.ts";
import { loadInvoices, openInvoicePhoto, voidInvoice, type Invoice } from "./inventory-api.ts";
import { PurchaseForm } from "./PurchaseForm.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function InvoicesPanel({ authFetch, currency, today, branchId, branchName, canManage }: {
  authFetch: AuthFetch; currency: string; today: string; branchId: string | null; branchName: string | null; canManage: boolean;
}) {
  const { t, locale } = useLocale();
  const toast = useToast();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [supplier, setSupplier] = useState("");
  const [rows, setRows] = useState<Invoice[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [voiding, setVoiding] = useState<Invoice | null>(null);
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    try {
      setRows(await loadInvoices(authFetch, { month, supplier: supplier.trim() }));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [authFetch, month, supplier]);
  useEffect(() => { void load(); }, [load]);

  async function confirmVoid(): Promise<void> {
    if (voiding === null || reason.trim() === "") return;
    const result = await voidInvoice(authFetch, voiding.id, reason.trim());
    setVoiding(null);
    setReason("");
    toast.push(result.ok ? "success" : "error", result.ok ? t("inventory.invoice.voided") : refusalText(t, result.code, result.params));
    void load();
  }

  const money = (minor: number) => formatMinor(minor, currency, locale);
  const columns: Column<Invoice>[] = [
    { key: "date", header: t("inventory.invoice.date"), width: "8rem", render: (r) => <span className="numeric">{r.purchasedOn}</span> },
    {
      key: "supplier", header: t("inventory.supplier"),
      render: (r) => (
        <div className="flex flex-col">
          <span className="font-semibold">{r.supplierName} <span className="numeric font-normal text-ink-muted" dir="ltr" data-testid="invoice-number-cell">#{r.supplierInvoiceNumber}</span></span>
          <span className="text-xs text-ink-muted">{r.lines.map((l) => `${l.itemName} × ${l.quantity}`).join("، ")}</span>
          {r.void ? <span className="text-xs text-ink-muted" data-testid="invoice-voided">{t("inventory.invoice.voidedBy").replace("{name}", r.void.by).replace("{reason}", r.void.reason)}</span> : null}
        </div>
      ),
    },
    { key: "total", header: t("inventory.invoice.total"), align: "end", render: (r) => <span className={`numeric ${r.void ? "text-ink-muted line-through" : ""}`}>{money(r.totalMinor)}</span> },
    { key: "branch", header: t("inventory.branch"), render: (r) => r.branchName },
    { key: "by", header: t("inventory.by"), render: (r) => r.enteredBy },
    {
      key: "actions", header: "", align: "end",
      render: (r) => (
        <div className="flex justify-end gap-2">
          {r.file ? <Button size="sm" variant="secondary" onClick={() => void openInvoicePhoto(authFetch, r.file!).catch(() => toast.push("error", t("inventory.loadFailed")))}>{t("inventory.invoice.photo")}</Button> : null}
          {r.void === null && !r.used ? <Button size="sm" variant="ghost" onClick={() => setVoiding(r)} data-testid={`invoice-void-${r.id}`}>{t("inventory.invoice.void")}</Button> : null}
          {r.void === null && r.used ? <span className="text-xs text-ink-muted" data-testid="invoice-used">{t("inventory.invoice.used")}</span> : null}
        </div>
      ),
    },
  ];

  return (
    <Card title={t("inventory.tab.invoices")} icon={ReceiptText} order={0} padded={false} testId="inventory-invoices"
      actions={<Button icon={<ShoppingCart size={16} aria-hidden="true" />} onClick={() => setAdding(true)} data-testid="invoice-add">{t("inventory.purchase.open")}</Button>}>
      <div className="flex flex-wrap items-end gap-3 px-card-x py-card-y">
        <div className="w-44"><TextInput label={t("inventory.month")} type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></div>
        <div className="w-64 max-w-full"><TextInput label={t("inventory.supplier")} value={supplier} onChange={(e) => setSupplier(e.target.value)} data-testid="invoices-supplier" /></div>
      </div>
      {failed ? <EmptyState icon={ReceiptText} title={t("inventory.tab.invoices")} message={t("inventory.loadFailed")} /> : rows === null ? <Spinner /> : (
        <DataTable banded columns={columns} rows={rows} rowKey={(r) => r.id} caption={t("inventory.tab.invoices")}
          empty={<EmptyState icon={ReceiptText} title={t("inventory.invoice.empty")} message={t("inventory.invoice.emptyHint")}
          action={<Button onClick={() => setAdding(true)} data-testid="invoice-add-empty">{t("inventory.invoice.record")}</Button>} />} />
      )}
      <PurchaseForm open={adding} onOpenChange={setAdding} authFetch={authFetch} currency={currency} today={today} branchId={branchId} branchName={branchName} canManage={canManage}
        onSaved={() => { setAdding(false); toast.push("success", t("inventory.invoice.saved")); void load(); }} />
      <Modal open={voiding !== null} onOpenChange={(open) => { if (!open) { setVoiding(null); setReason(""); } }} title={t("inventory.invoice.void")}
        description={voiding ? `${voiding.supplierName} #${voiding.supplierInvoiceNumber} · ${money(voiding.totalMinor)}` : undefined}
        footer={<Button variant="danger" disabled={reason.trim() === ""} onClick={() => void confirmVoid()} data-testid="invoice-void-confirm">{t("inventory.invoice.void")}</Button>}>
        <TextInput label={t("inventory.reason")} required maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="invoice-void-reason" />
      </Modal>
    </Card>
  );
}

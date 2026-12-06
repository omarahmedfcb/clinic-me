// INVENTORY-DESIGN §4, §10: a purchase invoice under the supplier's own number. Each line is an item picked or scanned, or, for whoever
// manages items only, a new item saved with the invoice; a granted receptionist scanning an unknown code is told to ask an administrator.
import { useEffect, useState } from "react";
import { ActionBar } from "../../design-system/ActionBar.tsx";
import { Button } from "../../design-system/Button.tsx";
import { MoneyInput } from "../../design-system/MoneyInput.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { Drawer } from "../../design-system/overlays.tsx";
import { formatMinor } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../platform/refusal-text.ts";
import { BarcodeField } from "./BarcodeField.tsx";
import { loadPurchaseItems, loadSuppliers, lookupBarcode, saveInvoice, uploadInvoicePhoto, type NewItem, type PickItem } from "./inventory-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
interface Line { key: number; item: PickItem | null; newItem: NewItem | null; quantity: string; unitPriceMinor: number | null; expiryDate: string }
let nextKey = 0;
const blank = (fields: Pick<Line, "item" | "newItem">): Line => ({ key: nextKey++, ...fields, quantity: "1", unitPriceMinor: null, expiryDate: "" });

export function PurchaseForm({ open, onOpenChange, authFetch, currency, today, branchId, branchName, canManage, onSaved }: {
  open: boolean; onOpenChange: (open: boolean) => void; authFetch: AuthFetch; currency: string; today: string; branchId: string | null; branchName: string | null;
  canManage: boolean; onSaved: () => void;
}) {
  const { t, locale } = useLocale();
  const [items, setItems] = useState<PickItem[]>([]);
  const [supplier, setSupplier] = useState("");
  const [number, setNumber] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [purchasedOn, setPurchasedOn] = useState(today);
  const [photo, setPhoto] = useState<File | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [unknownCode, setUnknownCode] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) void loadPurchaseItems(authFetch).then(setItems, () => undefined);
  }, [authFetch, open]);
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => void loadSuppliers(authFetch, supplier).then(setSuggestions, () => undefined), 250);
    return () => clearTimeout(timer);
  }, [authFetch, open, supplier]);

  const bump = (line: Line) => ({ ...line, quantity: String((Number(line.quantity) || 0) + 1) });
  function addLine(item: PickItem): void {
    setUnknownCode(null);
    setLines((current) => (current.some((line) => line.item?.id === item.id) ? current.map((line) => (line.item?.id === item.id ? bump(line) : line)) : [...current, blank({ item, newItem: null })]));
  }
  function addNewItem(barcode: string | null): void {
    setUnknownCode(null);
    setLines((current) => [...current, blank({ item: null, newItem: { name: "", unit: "", barcode } })]);
  }
  async function scanned(code: string): Promise<void> {
    const found = await lookupBarcode(authFetch, code);
    if (found.ok) return addLine(found.value);
    if (found.code !== "NOT_FOUND") return setError(refusalText(t, found.code, found.params));
    if (lines.some((line) => line.newItem?.barcode === code)) return setLines((current) => current.map((line) => (line.newItem?.barcode === code ? bump(line) : line)));
    setUnknownCode(code);
  }
  const update = (key: number, patch: Partial<Line>) => setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  const rename = (line: Line, patch: Partial<NewItem>) => update(line.key, { newItem: { ...line.newItem!, ...patch } });
  const quantityOf = (line: Line) => (/^\d+$/.test(line.quantity.trim()) ? Number(line.quantity.trim()) : 0);
  const named = (line: Line) => line.newItem === null || (line.newItem.name.trim() !== "" && line.newItem.unit.trim() !== "");
  const total = lines.reduce((sum, line) => sum + quantityOf(line) * (line.unitPriceMinor ?? 0), 0);
  const dirty = supplier.trim() !== "" || number.trim() !== "" || lines.length > 0 || photo !== null;
  const valid = branchId !== null && supplier.trim() !== "" && number.trim() !== "" && lines.length > 0
    && lines.every((line) => quantityOf(line) > 0 && line.unitPriceMinor !== null && named(line));

  async function save(): Promise<void> {
    if (!valid || branchId === null) return;
    setSaving(true);
    setError(null);
    try {
      let officeFileId: string | undefined;
      if (photo !== null) {
        const uploaded = await uploadInvoicePhoto(authFetch, photo);
        if (!uploaded.ok) return setError(refusalText(t, uploaded.code, uploaded.params));
        officeFileId = uploaded.value.id;
      }
      const result = await saveInvoice(authFetch, { branchId, supplierName: supplier.trim(), supplierInvoiceNumber: number.trim(), purchasedOn, ...(officeFileId ? { officeFileId } : {}),
        lines: lines.map((line) => ({
          ...(line.item !== null ? { itemId: line.item.id } : { newItem: { name: line.newItem!.name.trim(), unit: line.newItem!.unit.trim(), barcode: line.newItem!.barcode } }),
          quantity: quantityOf(line), unitPriceMinor: line.unitPriceMinor ?? 0, expiryDate: line.expiryDate || null })) });
      if (!result.ok) return setError(refusalText(t, result.code, result.params));
      setSupplier("");
      setNumber("");
      setLines([]);
      setPhoto(null);
      onSaved();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange} title={t("inventory.invoice.new")}>
      <div className="flex flex-col gap-4" data-testid="purchase-form">
        <TextInput label={t("inventory.supplier")} required maxLength={120} list="supplier-suggestions" value={supplier} onChange={(e) => setSupplier(e.target.value)} data-testid="invoice-supplier" />
        <datalist id="supplier-suggestions">{suggestions.map((name) => <option key={name} value={name} />)}</datalist>
        <TextInput label={t("inventory.invoice.number")} required maxLength={60} dir="ltr" value={number} onChange={(e) => setNumber(e.target.value)} data-testid="invoice-number" />
        <TextInput label={t("inventory.invoice.date")} type="date" required value={purchasedOn} onChange={(e) => setPurchasedOn(e.target.value)} />
        <p className="text-sm" data-testid="invoice-branch">{branchId === null ? t("inventory.chooseBranch") : `${t("inventory.branch")}: ${branchName ?? ""}`}</p>
        <label className="flex flex-col gap-1 text-sm text-ink">
          {t("inventory.invoice.photo")}
          <input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} data-testid="invoice-photo" />
        </label>
        <BarcodeField label={t("inventory.scan")} onScan={(code) => void scanned(code)} testId="invoice-scan" autoFocus />
        {unknownCode === null ? null : (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber/40 bg-amber-soft p-3 text-sm text-amber-ink" data-testid="invoice-unknown-code">
            <span>{t("inventory.unknownCode").replace("{code}", unknownCode)}</span>
            {canManage ? <Button variant="secondary" onClick={() => addNewItem(unknownCode)} data-testid="invoice-new-item">{t("inventory.newItemWithCode")}</Button>
              : <span className="text-ink-muted" data-testid="invoice-ask-admin">{t("inventory.askAdminToAdd")}</span>}
          </div>
        )}
        <div className="flex items-end gap-2">
          <div className="grow">
            <Select label={t("inventory.invoice.pick")} value="" placeholder={t("inventory.invoice.pick")} onChange={(e) => { const item = items.find((i) => i.id === e.target.value); if (item) addLine(item); }}
              options={items.map((item) => ({ value: item.id, label: item.brand ? `${item.name} · ${item.brand}` : item.name }))} data-testid="invoice-pick" />
          </div>
          {canManage ? <Button variant="secondary" onClick={() => addNewItem(null)} data-testid="invoice-new-line">{t("inventory.invoice.newItemLine")}</Button> : null}
        </div>
        {lines.map((line) => (
          <div key={line.key} className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-surface p-3" data-testid="invoice-line">
            <div className="col-span-2 flex items-center justify-between text-sm font-semibold">
              {line.item !== null ? <span>{line.item.name} <span className="font-normal text-ink-muted">({line.item.unit})</span></span>
                : <span className="text-ink-muted" data-testid="line-new-item">{t("inventory.invoice.newItemBadge")}{line.newItem?.barcode ? ` · ${line.newItem.barcode}` : ""}</span>}
              <Button variant="ghost" onClick={() => setLines((current) => current.filter((l) => l.key !== line.key))}>{t("inventory.remove")}</Button>
            </div>
            {line.newItem === null ? null : (
              <>
                <TextInput label={t("inventory.item.name")} required maxLength={120} value={line.newItem.name} onChange={(e) => rename(line, { name: e.target.value })} data-testid="line-new-name" />
                <TextInput label={t("inventory.item.unit")} hint={t("inventory.item.unitHint")} required maxLength={30} value={line.newItem.unit} onChange={(e) => rename(line, { unit: e.target.value })} data-testid="line-new-unit" />
              </>
            )}
            <TextInput label={t("inventory.quantity")} numeric required value={line.quantity} onChange={(e) => update(line.key, { quantity: e.target.value })} data-testid="line-quantity" />
            <MoneyInput label={t("inventory.unitPrice")} required valueMinor={line.unitPriceMinor} onChangeMinor={(value) => update(line.key, { unitPriceMinor: value })} currency={currency} data-testid="line-price" />
            <TextInput label={t("inventory.expiry")} hint={t("inventory.expiryHint")} type="date" value={line.expiryDate} onChange={(e) => update(line.key, { expiryDate: e.target.value })} />
          </div>
        ))}
        {error === null ? null : <p role="alert" className="text-sm text-danger" data-testid="invoice-error">{error}</p>}
      </div>
      <ActionBar
        status={dirty ? { tone: "progress", label: t("inventory.unsaved"), testId: "invoice-unsaved", state: "dirty" } : undefined}
        summary={<span className="numeric font-semibold" data-testid="invoice-total">{t("inventory.invoice.total")} {formatMinor(total, currency, locale)}</span>}
        primary={<Button onClick={() => void save()} loading={saving} disabled={!valid} data-testid="invoice-save">{t("inventory.save")}</Button>} />
    </Drawer>
  );
}

// INVENTORY-DESIGN §2: adding or editing an item. The barcode takes a scan (Enter fills it, never saves the drawer); an empty reorder
// level means the default, 10% of the last purchase in each branch, and expiry warnings default to 60 days.
import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { Drawer } from "../../design-system/overlays.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../platform/refusal-text.ts";
import { BarcodeField } from "./BarcodeField.tsx";
import { createItem, updateItem, type Item } from "./inventory-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
const whole = (text: string): number | null => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : null);

export function ItemDrawer({ open, onOpenChange, authFetch, item, barcode, onSaved }: {
  open: boolean; onOpenChange: (open: boolean) => void; authFetch: AuthFetch; item: Item | null; barcode?: string; onSaved: (id: string) => void;
}) {
  const { t } = useLocale();
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("");
  const [brand, setBrand] = useState("");
  const [code, setCode] = useState("");
  const [reorder, setReorder] = useState("");
  const [warnDays, setWarnDays] = useState("60");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(item?.name ?? "");
    setUnit(item?.unit ?? "");
    setBrand(item?.brand ?? "");
    setCode(item?.barcode ?? barcode ?? "");
    setReorder(item?.reorderLevel == null ? "" : String(item.reorderLevel));
    setWarnDays(String(item?.expiryWarningDays ?? 60));
    setError(null);
  }, [open, item, barcode]);

  const valid = name.trim() !== "" && unit.trim() !== "" && whole(warnDays) !== null && (reorder.trim() === "" || whole(reorder) !== null);
  async function save(): Promise<void> {
    if (!valid) return;
    setSaving(true);
    const input = { name: name.trim(), unit: unit.trim(), brand: brand.trim() || null, barcode: code.trim() || null,
      reorderLevel: reorder.trim() === "" ? null : whole(reorder), expiryWarningDays: whole(warnDays) ?? 60 };
    const result = item === null ? await createItem(authFetch, input) : await updateItem(authFetch, item.id, input);
    setSaving(false);
    if (!result.ok) return setError(refusalText(t, result.code, result.params));
    onSaved(result.value.id);
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange} title={item === null ? t("inventory.item.add") : t("inventory.item.edit")}
      footer={<Button onClick={() => void save()} loading={saving} disabled={!valid} data-testid="item-save">{t("inventory.save")}</Button>}>
      <div className="flex flex-col gap-4">
        <TextInput label={t("inventory.item.name")} required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} data-testid="item-name" />
        <TextInput label={t("inventory.item.unit")} hint={t("inventory.item.unitHint")} required maxLength={30} value={unit} onChange={(e) => setUnit(e.target.value)} data-testid="item-unit" />
        <TextInput label={t("inventory.item.brand")} maxLength={80} value={brand} onChange={(e) => setBrand(e.target.value)} />
        <div className="flex flex-col gap-1">
          <BarcodeField label={t("inventory.item.barcode")} onScan={setCode} testId="item-barcode-scan" />
          {code === "" ? null : (
            <p className="flex items-center gap-2 text-sm" data-testid="item-barcode">
              <span className="numeric">{code}</span>
              <Button variant="ghost" onClick={() => setCode("")}>{t("inventory.item.clearBarcode")}</Button>
            </p>
          )}
        </div>
        <TextInput label={t("inventory.item.reorder")} hint={t("inventory.item.reorderHint")} numeric value={reorder} onChange={(e) => setReorder(e.target.value)} data-testid="item-reorder" />
        <TextInput label={t("inventory.item.warnDays")} numeric required value={warnDays} onChange={(e) => setWarnDays(e.target.value)} />
        {error === null ? null : <p role="alert" className="text-sm text-danger" data-testid="item-error">{error}</p>}
      </div>
    </Drawer>
  );
}

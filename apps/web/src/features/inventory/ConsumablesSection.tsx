// INVENTORY-DESIGN §5: «المستلزمات» on the doctor's visit: items picked by name or scanned, with quantities, saved with the draft and
// drawn from the visit's branch at completion. The picker says whether the branch has stock, never a price, and never refuses.
import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { CollapsibleSection } from "../visits/CollapsibleSection.tsx";
import { BarcodeField } from "./BarcodeField.tsx";
import { loadConsumables, saveConsumables, type ConsumablesView } from "./inventory-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
type Line = { itemId: string; name: string; unit: string; quantity: number };

export function ConsumablesSection({ authFetch, appointmentId, visitId }: { authFetch: AuthFetch; appointmentId: string; visitId: string }) {
  const { t } = useLocale();
  const [view, setView] = useState<ConsumablesView | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [unknown, setUnknown] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    loadConsumables(authFetch, appointmentId, visitId).then((value) => {
      if (live && Array.isArray(value?.lines) && Array.isArray(value?.items)) { setView(value); setLines(value.lines); }
    }, () => undefined);
    return () => { live = false; };
  }, [authFetch, appointmentId, visitId]);
  if (view === null) return null;

  async function store(next: Line[]): Promise<void> {
    const previous = lines;
    setLines(next);
    const result = await saveConsumables(authFetch, appointmentId, visitId, next.map((l) => ({ itemId: l.itemId, quantity: l.quantity })));
    setFailed(!result.ok);
    if (!result.ok) setLines(previous);
  }
  function add(itemId: string): void {
    const item = view?.items.find((i) => i.id === itemId);
    if (item === undefined) return;
    setUnknown(null);
    const existing = lines.find((l) => l.itemId === itemId);
    void store(existing ? lines.map((l) => (l === existing ? { ...l, quantity: l.quantity + 1 } : l)) : [...lines, { itemId, name: item.name, unit: item.unit, quantity: 1 }]);
  }
  const scanned = (code: string) => { const item = view.items.find((i) => i.barcode === code); if (item) add(item.id); else setUnknown(code); };
  const editable = view.status === "DRAFT";

  return (
    <CollapsibleSection id="consumables" title={t("inventory.consumables.title")} hasContent={lines.length > 0} testId="consumables">
      <div className="flex flex-col gap-3">
        {lines.map((line) => (
          <div key={line.itemId} className="flex items-end gap-2" data-testid="consumable-line">
            <span className="flex-1 text-sm">{line.name} <span className="text-ink-muted">({line.unit})</span></span>
            <TextInput label={t("inventory.quantity")} numeric disabled={!editable} value={String(line.quantity)} data-testid="consumable-quantity"
              onChange={(e) => { const q = Number(e.target.value); if (Number.isInteger(q) && q > 0) void store(lines.map((l) => (l.itemId === line.itemId ? { ...l, quantity: q } : l))); }} />
            {editable ? <Button variant="ghost" onClick={() => void store(lines.filter((l) => l.itemId !== line.itemId))}>{t("inventory.remove")}</Button> : null}
          </div>
        ))}
        {editable ? (
          <div className="grid gap-2 sm:grid-cols-2">
            <Select label={t("inventory.consumables.pick")} value="" placeholder={t("inventory.consumables.pick")} onChange={(e) => add(e.target.value)} data-testid="consumable-pick"
              options={view.items.map((i) => ({ value: i.id, label: `${i.name} (${i.unit})${i.inStock ? "" : ` · ${t("inventory.consumables.noStock")}`}` }))} />
            <BarcodeField label={t("inventory.scan")} onScan={scanned} testId="consumable-scan" />
          </div>
        ) : null}
        {unknown === null ? null : <p className="text-sm text-ink-muted" data-testid="consumable-unknown">{t("inventory.unknownCode").replace("{code}", unknown)}</p>}
        {failed ? <p role="alert" className="text-sm text-danger">{t("inventory.consumables.saveFailed")}</p> : null}
      </div>
    </CollapsibleSection>
  );
}

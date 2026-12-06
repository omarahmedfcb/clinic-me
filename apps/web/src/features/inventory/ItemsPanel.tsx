// INVENTORY-DESIGN §8 screen 1: the items, each with its stock in every branch the reader sees, its reorder level and where that level
// comes from, and a low badge; negative stock is a shortfall still to cover. Adding, editing and adjusting are inventory.manage.
import { useState } from "react";
import { Boxes, History, Package, Pencil, Plus, ShoppingCart } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { Card, DataTable, EmptyState, type Column } from "../../design-system/display.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { AdjustDialog } from "./AdjustDialog.tsx";
import { HistoryDrawer } from "./HistoryDrawer.tsx";
import type { BranchStock, Item } from "./inventory-api.ts";
import { ItemDrawer } from "./ItemDrawer.tsx";
import { PurchaseForm } from "./PurchaseForm.tsx";
import { useToast } from "../../design-system/Toast.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

function StockCell({ stock, unit }: { stock: BranchStock; unit: string }) {
  const { t } = useLocale();
  return (
    <div className="flex flex-col text-sm" data-testid={`stock-${stock.branchId}`}>
      <span className="flex items-center gap-2">
        <span className={`numeric ${stock.onHand < 0 ? "font-semibold text-danger" : ""}`} dir="ltr">{stock.onHand}</span>
        <span className="text-ink-muted">{unit}</span>
        {stock.low ? <span className="rounded-full bg-danger-soft px-2 py-0.5 text-xs font-semibold text-danger" data-testid="stock-low">{t(stock.onHand < 0 ? "inventory.shortfall" : "inventory.low")}</span> : null}
        {stock.expired > 0 ? <span className="rounded-full bg-danger-soft px-2 py-0.5 text-xs font-semibold text-danger">{t("inventory.expired")}</span> : null}
        {stock.expiring > 0 ? <span className="rounded-full bg-amber-soft px-2 py-0.5 text-xs font-semibold text-amber-ink">{t("inventory.expiring")}</span> : null}
      </span>
      <span className="text-xs text-ink-muted">
        {stock.reorderLevel === null ? t("inventory.reorder.NONE") : `${t("inventory.reorderLevel")} ${stock.reorderLevel} · ${t(`inventory.reorder.${stock.reorderSource}` as TranslationKey)}`}
      </span>
    </div>
  );
}

export interface PurchaseContext { today: string; branchId: string | null; branchName: string | null }

export function ItemsPanel({ authFetch, items, currency, canManage, isMultiBranch, purchase, onChanged }: {
  authFetch: AuthFetch; items: Item[]; currency: string; canManage: boolean; isMultiBranch: boolean; purchase: PurchaseContext | null; onChanged: () => void;
}) {
  const { t } = useLocale();
  const toast = useToast();
  const [buying, setBuying] = useState(false);
  const [editing, setEditing] = useState<Item | null | "new">(null);
  const [adjusting, setAdjusting] = useState<{ item: Item; branchId: string } | null>(null);
  const [historyOf, setHistoryOf] = useState<string | null>(null);

  const columns: Column<Item>[] = [
    {
      key: "name", header: t("inventory.item.name"),
      render: (item) => (
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary"><Package size={18} strokeWidth={1.75} /></span>
          <span className="flex min-w-0 flex-col">
            <span className={item.active ? "font-semibold" : "text-ink-muted line-through"}>{item.name}</span>
            <span className="text-xs text-ink-muted">{[item.brand, item.barcode].filter(Boolean).join(" · ")}</span>
          </span>
        </div>
      ),
    },
    {
      key: "stock", header: t("inventory.onHand"),
      render: (item) => (
        <div className="flex flex-col gap-2">
          {item.stock.map((stock) => (
            <div key={stock.branchId} className="flex items-start gap-2">
              {isMultiBranch ? <span className="w-20 shrink-0 text-xs text-ink-muted">{stock.branchName}</span> : null}
              <StockCell stock={stock} unit={item.unit} />
              {canManage ? <Button size="sm" variant="ghost" onClick={() => setAdjusting({ item, branchId: stock.branchId })} data-testid={`adjust-${item.id}`}>{t("inventory.adjust.open")}</Button> : null}
            </div>
          ))}
        </div>
      ),
    },
    {
      key: "actions", header: "", align: "end",
      render: (item) => (
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="secondary" icon={<History size={16} aria-hidden="true" />} onClick={() => setHistoryOf(item.id)} data-testid={`history-${item.id}`}>{t("inventory.history.open")}</Button>
          {canManage ? <Button size="sm" variant="secondary" icon={<Pencil size={16} aria-hidden="true" />} onClick={() => setEditing(item)}>{t("inventory.item.edit")}</Button> : null}
        </div>
      ),
    },
  ];

  return (
    <Card title={t("inventory.tab.items")} icon={Boxes} order={0} padded={false} testId="inventory-items" actions={canManage || purchase !== null ? (
      <div className="flex flex-wrap gap-2">
        {canManage ? <Button variant="secondary" icon={<Plus size={16} aria-hidden="true" />} onClick={() => setEditing("new")} data-testid="item-add">{t("inventory.item.add")}</Button> : null}
        {purchase !== null ? <Button icon={<ShoppingCart size={16} aria-hidden="true" />} onClick={() => setBuying(true)} data-testid="items-purchase">{t("inventory.purchase.open")}</Button> : null}
      </div>
    ) : undefined}>
      {purchase === null ? null : (
        <PurchaseForm open={buying} onOpenChange={setBuying} authFetch={authFetch} currency={currency} today={purchase.today} branchId={purchase.branchId} branchName={purchase.branchName}
          canManage={canManage} onSaved={() => { setBuying(false); toast.push("success", t("inventory.invoice.saved")); onChanged(); }} />
      )}
      <DataTable banded columns={columns} rows={items} rowKey={(item) => item.id} caption={t("inventory.tab.items")}
        empty={<EmptyState icon={Boxes} title={t("inventory.item.empty")} message={t("inventory.item.emptyHint")}
        action={canManage ? <Button onClick={() => setEditing("new")} data-testid="item-add-empty">{t("inventory.item.add")}</Button> : undefined} />} />
      <ItemDrawer open={editing !== null} onOpenChange={(open) => { if (!open) setEditing(null); }} authFetch={authFetch} item={editing === "new" ? null : editing}
        onSaved={() => { setEditing(null); onChanged(); }} />
      <AdjustDialog authFetch={authFetch} item={adjusting?.item ?? null} branchId={adjusting?.branchId ?? null} onClose={() => setAdjusting(null)}
        onSaved={() => { setAdjusting(null); onChanged(); }} />
      <HistoryDrawer authFetch={authFetch} itemId={historyOf} currency={currency} onClose={() => setHistoryOf(null)} />
    </Card>
  );
}

// INVENTORY-DESIGN §8 screen 5: an item's batches with their remaining quantity and expiry, and every movement, newest first, in the
// branches the reader may see. A shortfall has no batch, so it reads as one.
import { useEffect, useState } from "react";
import { ArrowLeftRight, Layers } from "lucide-react";
import { DataTable, EmptyState, type Column } from "../../design-system/display.tsx";
import { Drawer } from "../../design-system/overlays.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { formatMinor } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { formatDateTime } from "../../i18n/time.ts";
import { loadHistory, type History } from "./inventory-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
type Batch = History["batches"][number];
type Movement = History["movements"][number];

export function HistoryDrawer({ authFetch, itemId, currency, onClose }: { authFetch: AuthFetch; itemId: string | null; currency: string; onClose: () => void }) {
  const { t, locale } = useLocale();
  const [history, setHistory] = useState<History | null>(null);
  useEffect(() => {
    setHistory(null);
    if (itemId !== null) void loadHistory(authFetch, itemId).then(setHistory, () => undefined);
  }, [authFetch, itemId]);

  const batchColumns: Column<Batch>[] = [
    { key: "branch", header: t("inventory.branch"), render: (b) => b.branchName },
    { key: "remaining", header: t("inventory.remaining"), align: "end", render: (b) => <span className="numeric">{b.remaining} / {b.quantity}</span> },
    { key: "expiry", header: t("inventory.expiry"), render: (b) => <span className="numeric">{b.expiryDate ?? t("inventory.noExpiry")}</span> },
    { key: "price", header: t("inventory.unitPrice"), align: "end", render: (b) => <span className="numeric">{formatMinor(b.unitPriceMinor, currency, locale)}</span> },
    { key: "source", header: t("inventory.supplier"), render: (b) => b.supplierName ?? t("inventory.history.adjustmentBatch") },
  ];
  const movementColumns: Column<Movement>[] = [
    { key: "at", header: t("inventory.date"), render: (m) => <span className="numeric">{formatDateTime(m.at, locale)}</span> },
    { key: "kind", header: t("inventory.history.kind"), render: (m) => t(`inventory.kind.${m.kind}` as TranslationKey) },
    { key: "quantity", header: t("inventory.quantity"), align: "end", render: (m) => <span className={`numeric ${m.quantity < 0 ? "text-danger" : ""}`} dir="ltr">{m.quantity > 0 ? `+${m.quantity}` : m.quantity}</span> },
    { key: "branch", header: t("inventory.branch"), render: (m) => m.branchName },
    { key: "reason", header: t("inventory.reason"), render: (m) => m.reason ?? "" },
    { key: "by", header: t("inventory.by"), render: (m) => m.by },
  ];

  return (
    <Drawer open={itemId !== null} onOpenChange={(open) => { if (!open) onClose(); }} title={history === null ? t("inventory.history.title") : `${t("inventory.history.title")} · ${history.item.name}`}>
      {history === null ? <Spinner /> : (
        <div className="flex flex-col gap-4" data-testid="item-history">
          <h3 className="flex items-center gap-2 font-heading text-base font-bold text-ink"><Layers size={18} aria-hidden="true" className="text-primary" />{t("inventory.history.batches")}</h3>
          <div className="overflow-hidden rounded-xl border border-border">
            <DataTable banded columns={batchColumns} rows={history.batches} rowKey={(b) => b.id} empty={<EmptyState icon={Layers} title={t("inventory.history.noBatches")} message="" />} />
          </div>
          <h3 className="flex items-center gap-2 font-heading text-base font-bold text-ink"><ArrowLeftRight size={18} aria-hidden="true" className="text-primary" />{t("inventory.history.movements")}</h3>
          <div className="overflow-hidden rounded-xl border border-border">
            <DataTable banded columns={movementColumns} rows={history.movements} rowKey={(m) => m.id} empty={<EmptyState icon={ArrowLeftRight} title={t("inventory.history.noMovements")} message="" />} />
          </div>
        </div>
      )}
    </Drawer>
  );
}

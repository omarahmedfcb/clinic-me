// INVENTORY-DESIGN §10 (ruled 2026-11-26): «المخزون» holds items and reports for the owner and admin, and «فواتير الشراء» as a tab for whoever
// holds inventory.purchase, a granted receptionist seeing that tab alone. An invoice is entered in the branch chosen at the top of the shell.
import { useCallback, useEffect, useState } from "react";
import { Package } from "lucide-react";
import { Card, EmptyState } from "../../design-system/display.tsx";
import { PageHeader } from "../../design-system/PageHeader.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { clinicToday } from "../../lib/clinic-clock.ts";
import { useBranches } from "../auth/session.tsx";
import { loadItems, type Item } from "./inventory-api.ts";
import { InvoicesPanel } from "./InvoicesPanel.tsx";
import { ItemsPanel } from "./ItemsPanel.tsx";
import { ReportsPanel } from "./ReportsPanel.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
type Tab = "items" | "invoices" | "reports";

export function InventoryPage({ authFetch, currency, canRead, canManage, canPurchase, now = new Date() }: {
  authFetch: AuthFetch; currency: string; canRead: boolean; canManage: boolean; canPurchase: boolean; now?: Date;
}) {
  const { t } = useLocale();
  const { isMultiBranch, branches, selected } = useBranches();
  const branch = branches.find((b) => b.id === selected) ?? branches.find((b) => b.isDefault) ?? branches[0];
  const purchase = canPurchase ? { today: clinicToday(now), branchId: branch?.id ?? null, branchName: branch?.name ?? null } : null;
  const tabs: Tab[] = [...(canRead ? (["items"] as const) : []), ...(canPurchase ? (["invoices"] as const) : []), ...(canRead ? (["reports"] as const) : [])];
  const [tab, setTab] = useState<Tab>(tabs[0] ?? "items");
  const [items, setItems] = useState<Item[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    if (!canRead) return;
    try {
      setItems(await loadItems(authFetch));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [authFetch, canRead]);
  useEffect(() => { void load(); }, [load]);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader level={1} icon={Package} title={t("inventory.title")} />
      <div role="tablist" className="flex flex-wrap gap-1 rounded-card bg-surface-raised p-1.5 shadow-card">
        {tabs.map((key) => (
          <button key={key} role="tab" aria-selected={tab === key} onClick={() => setTab(key)} data-testid={`inventory-tab-${key}`}
            className={`rounded-lg px-4 py-2 text-sm transition-colors ${tab === key ? "bg-primary-soft font-semibold text-primary" : "text-ink-muted hover:bg-surface-sunken"}`}>
            {t(`inventory.tab.${key}` as TranslationKey)}
          </button>
        ))}
      </div>
      {tab === "invoices" ? <InvoicesPanel authFetch={authFetch} currency={currency} today={clinicToday(now)} branchId={branch?.id ?? null} branchName={branch?.name ?? null} canManage={canManage} />
        : tab === "reports" ? <ReportsPanel authFetch={authFetch} today={clinicToday(now)} />
        : failed ? <Card><EmptyState icon={Package} title={t("inventory.title")} message={t("inventory.loadFailed")} /></Card>
        : items === null ? <Spinner />
        : <ItemsPanel authFetch={authFetch} items={items} currency={currency} canManage={canManage} isMultiBranch={isMultiBranch} purchase={purchase} onChanged={() => void load()} />}
    </div>
  );
}

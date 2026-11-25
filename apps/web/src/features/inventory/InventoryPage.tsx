// INVENTORY-DESIGN §8: «المخزون» (items and reports, for the owner and admin) and «فواتير الشراء» (for whoever holds inventory.purchase:
// the owner or an admin, or a receptionist granted it). An invoice is entered in the branch chosen at the top of the shell.
import { useCallback, useEffect, useState } from "react";
import { EmptyState } from "../../design-system/display.tsx";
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
const TABS = ["items", "reports"] as const;

export function PurchasesPage({ authFetch, currency, canManage, now = new Date() }: { authFetch: AuthFetch; currency: string; canManage: boolean; now?: Date }) {
  const { t } = useLocale();
  const { branches, selected } = useBranches();
  const branch = branches.find((b) => b.id === selected) ?? branches.find((b) => b.isDefault) ?? branches[0];
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t("inventory.tab.invoices")}</h1>
      <InvoicesPanel authFetch={authFetch} currency={currency} today={clinicToday(now)} branchId={branch?.id ?? null} branchName={branch?.name ?? null} canManage={canManage} />
    </div>
  );
}

export function InventoryPage({ authFetch, currency, canManage, canPurchase, now = new Date() }: { authFetch: AuthFetch; currency: string; canManage: boolean; canPurchase: boolean; now?: Date }) {
  const { t } = useLocale();
  const { isMultiBranch, branches, selected } = useBranches();
  const branch = branches.find((b) => b.id === selected) ?? branches.find((b) => b.isDefault) ?? branches[0];
  const purchase = canPurchase ? { today: clinicToday(now), branchId: branch?.id ?? null, branchName: branch?.name ?? null } : null;
  const [tab, setTab] = useState<(typeof TABS)[number]>("items");
  const [items, setItems] = useState<Item[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      setItems(await loadItems(authFetch));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [authFetch]);
  useEffect(() => { void load(); }, [load]);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t("inventory.title")}</h1>
      <div role="tablist" className="flex gap-2 border-b border-border">
        {TABS.map((key) => (
          <button key={key} role="tab" aria-selected={tab === key} onClick={() => setTab(key)} data-testid={`inventory-tab-${key}`}
            className={`px-3 py-2 text-sm ${tab === key ? "border-b-2 border-primary font-semibold text-ink" : "text-ink-muted"}`}>
            {t(`inventory.tab.${key}` as TranslationKey)}
          </button>
        ))}
      </div>
      {tab === "reports" ? <ReportsPanel authFetch={authFetch} today={clinicToday(now)} />
        : failed ? <EmptyState title={t("inventory.title")} message={t("inventory.loadFailed")} />
        : items === null ? <Spinner />
        : <ItemsPanel authFetch={authFetch} items={items} currency={currency} canManage={canManage} isMultiBranch={isMultiBranch} purchase={purchase} onChanged={() => void load()} />}
    </div>
  );
}

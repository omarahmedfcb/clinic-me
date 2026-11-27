// Ruled 2026-11-26: «المحاسبة», tabs by capability: the dashboard (profit and loss with its expenses breakdown), «المدفوعات» (the payments
// report, with income pies by service type and by doctor for the owner and admin only) and «المصروفات» (the ledger and categories).
import { useState } from "react";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { ExpensesPage } from "../expenses/ExpensesPage.tsx";
import { ReportsPage } from "./ReportsPage.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
type Tab = "dashboard" | "payments" | "expenses";
const holds = (permissions: Record<string, string>, capability: string) => (permissions[capability] ?? "none") !== "none";

export function AccountingPage({ authFetch, currency, permissions, initialTab }: {
  authFetch: AuthFetch; currency: string; permissions: Record<string, string>; initialTab?: Tab;
}) {
  const { t } = useLocale();
  const tabs: Tab[] = [
    ...(holds(permissions, "expenses.read") ? (["dashboard"] as const) : []),
    ...(holds(permissions, "reports.financial") ? (["payments"] as const) : []),
    ...(holds(permissions, "expenses.read") ? (["expenses"] as const) : []),
  ];
  const [tab, setTab] = useState<Tab | undefined>(initialTab !== undefined && tabs.includes(initialTab) ? initialTab : tabs[0]);
  const [category, setCategory] = useState("");
  const canRecord = permissions["expenses.record"] === "full";

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t("shell.nav.reports")}</h1>
      <div role="tablist" className="flex gap-2 border-b border-border">
        {tabs.map((key) => (
          <button key={key} role="tab" aria-selected={tab === key} onClick={() => setTab(key)} data-testid={`accounting-tab-${key}`}
            className={`px-3 py-2 text-sm ${tab === key ? "border-b-2 border-primary font-semibold text-ink" : "text-ink-muted"}`}>
            {t(`accounting.tab.${key}` as TranslationKey)}
          </button>
        ))}
      </div>
      {tab === "dashboard" ? (
        <ExpensesPage authFetch={authFetch} currency={currency} canRecord={canRecord} tabs={["pnl"]} embedded
          onOpenCategory={(picked) => { setCategory(picked); setTab("expenses"); }} />
      ) : tab === "payments" ? (
        <ReportsPage authFetch={authFetch} currency={currency} embedded showPies={permissions["reports.financial"] === "full"} />
      ) : tab === "expenses" ? (
        <ExpensesPage key={category} authFetch={authFetch} currency={currency} canRecord={canRecord} tabs={["ledger", "categories"]} embedded initialCategoryId={category} />
      ) : null}
    </div>
  );
}

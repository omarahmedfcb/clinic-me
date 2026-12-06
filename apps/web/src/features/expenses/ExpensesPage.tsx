// EXPENSES-DESIGN: «المصروفات», owner and admin. The ledger, its profit and loss and the clinic's categories over one date range; a row
// is voided, never edited, and the ledger exports as .xlsx under exactly the filters it shows.
import { useCallback, useEffect, useState } from "react";
import { Download, Plus, ReceiptText } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { PageHeader } from "../../design-system/PageHeader.tsx";
import { Card, DataTable, EmptyState, type Column } from "../../design-system/display.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { Modal } from "../../design-system/overlays.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { useToast } from "../../design-system/Toast.tsx";
import { formatMinor } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { clinicToday } from "../../lib/clinic-clock.ts";
import { refusalText } from "../platform/refusal-text.ts";
import { AddExpenseDrawer } from "./AddExpenseDrawer.tsx";
import { CategoriesPanel } from "./CategoriesPanel.tsx";
import {
  categoryLabel, downloadBill, downloadLedger, EXPENSE_SOURCES, loadCategories, loadExpenses, loadProfitAndLoss, thisMonth, voidExpense,
  type Category, type ExpenseRow, type ProfitAndLoss,
} from "./expenses-api.ts";
import { ProfitAndLossPanel } from "./ProfitAndLossPanel.tsx";
import { ProfitAndLossSheet } from "./ProfitAndLossSheet.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
const TABS = ["ledger", "pnl", "categories"] as const;
type Tab = (typeof TABS)[number];

export function ExpensesPage({ authFetch, currency, canRecord, now = new Date(), tabs = TABS, embedded = false, initialCategoryId = "", onOpenCategory }: {
  authFetch: AuthFetch; currency: string; canRecord: boolean; now?: Date; tabs?: readonly Tab[]; embedded?: boolean; initialCategoryId?: string;
  onOpenCategory?: (categoryId: string) => void;
}) {
  const { t, locale } = useLocale();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>(tabs[0] ?? "ledger");
  const [range, setRange] = useState(() => thisMonth(now));
  const [categoryId, setCategoryId] = useState(initialCategoryId);
  const [source, setSource] = useState("");
  const [printing, setPrinting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [rows, setRows] = useState<ExpenseRow[] | null>(null);
  const [report, setReport] = useState<ProfitAndLoss | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [voiding, setVoiding] = useState<ExpenseRow | null>(null);
  const [reason, setReason] = useState("");
  const query = { ...range, categoryId, source };

  const load = useCallback(async () => {
    try {
      const [ledger, pnl, kinds] = await Promise.all([
        loadExpenses(authFetch, { ...range, categoryId, source }), loadProfitAndLoss(authFetch, range), loadCategories(authFetch),
      ]);
      setRows(ledger);
      setReport(pnl);
      setCategories(kinds);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [authFetch, range, categoryId, source]);

  useEffect(() => {
    void load();
  }, [load]);

  async function confirmVoid(): Promise<void> {
    if (voiding === null || reason.trim() === "") return;
    const result = await voidExpense(authFetch, voiding.id, reason.trim());
    setVoiding(null);
    setReason("");
    toast.push(result.ok ? "success" : "error", result.ok ? t("expenses.voidDone") : refusalText(t, result.code, result.params));
    void load();
  }

  async function exportLedger(): Promise<void> {
    setExporting(true);
    try {
      await downloadLedger(authFetch, query);
    } catch {
      toast.push("error", t("expenses.exportFailed"));
    } finally {
      setExporting(false);
    }
  }

  const money = (minor: number) => formatMinor(minor, currency, locale);
  const columns: Column<ExpenseRow>[] = [
    { key: "date", header: t("expenses.date"), render: (row) => <span className="numeric whitespace-nowrap">{row.expenseDate}</span>, width: "8rem" },
    { key: "category", header: t("expenses.category"), render: (row) => categoryLabel(t, row.category) },
    {
      key: "amount", header: t("expenses.amount"), align: "end",
      render: (row) => <span className={`numeric ${row.void ? "text-ink-muted line-through" : ""}`}>{money(row.amountMinor)}</span>,
    },
    {
      key: "note", header: t("expenses.note"),
      render: (row) => (
        <div className="flex flex-col">
          <span>{row.note ?? ""}</span>
          {row.void ? (
            <span className="text-xs text-ink-muted" data-testid="expense-voided">{t("expenses.voidedBy").replace("{name}", row.void.by).replace("{reason}", row.void.reason)}</span>
          ) : null}
        </div>
      ),
    },
    {
      key: "source", header: t("expenses.source"),
      render: (row) => (
        <span data-testid={`expense-source-${row.id}`}
          className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${row.source === "MANUAL" ? "bg-surface-sunken text-ink-muted" : "bg-info-soft text-info"}`}>
          {t(`expenses.source.${row.source}` as TranslationKey)}
        </span>
      ),
    },
    { key: "branch", header: t("expenses.branch"), render: (row) => row.branchName },
    { key: "by", header: t("expenses.enteredBy"), render: (row) => row.enteredBy },
    {
      key: "actions", header: "", align: "end",
      render: (row) => (
        <div className="flex justify-end gap-2">
          {row.file ? <Button variant="ghost" onClick={() => void downloadBill(authFetch, row.file!)}>{t("expenses.download")}</Button> : null}
          {canRecord && row.void === null && row.source === "MANUAL" ? (
            <Button variant="ghost" onClick={() => setVoiding(row)} data-testid={`void-${row.id}`}>{t("expenses.void")}</Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      {embedded ? null : <PageHeader level={1} icon={ReceiptText} title={t("expenses.title")} />}
      <div className="flex flex-wrap items-end gap-3 rounded-card bg-surface-raised px-card-x py-card-y shadow-card" data-testid="expenses-toolbar">
        {tabs.length > 1 && <div role="tablist" className="flex flex-wrap gap-1 self-center">
          {tabs.map((key) => (
            <button key={key} role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
              className={`rounded-lg px-4 py-1.5 text-sm transition-colors ${tab === key ? "bg-primary text-white font-semibold" : "text-ink-muted hover:bg-primary-soft hover:text-primary"}`}>
              {t(`expenses.tab.${key}` as TranslationKey)}
            </button>
          ))}
        </div>}
        <span className="ms-auto flex flex-wrap items-end gap-3">
          <TextInput label={t("expenses.from")} type="date" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} />
          <TextInput label={t("expenses.to")} type="date" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} />
          {canRecord ? <Button icon={<Plus size={16} aria-hidden="true" />} onClick={() => setAdding(true)} data-testid="expense-add">{t("expenses.add")}</Button> : null}
        </span>
      </div>
      {failed ? (
        <Card><EmptyState icon={ReceiptText} title={t("expenses.title")} message={t("expenses.loadFailed")} /></Card>
      ) : rows === null || report === null ? (
        <Spinner />
      ) : tab === "pnl" ? (
        <ProfitAndLossPanel report={report} onPrint={() => setPrinting(true)}
          onOpenCategory={(picked) => { if (onOpenCategory !== undefined) return onOpenCategory(picked); setCategoryId(picked); setSource(""); setTab("ledger"); }} />
      ) : tab === "categories" ? (
        <CategoriesPanel authFetch={authFetch} categories={categories} canRecord={canRecord} onChanged={() => void load()} />
      ) : (
        <Card
          title={t("expenses.tab.ledger")}
          icon={ReceiptText}
          order={0}
          padded={false}
          actions={
            <div className="flex flex-wrap items-end gap-2">
              <Select label={t("expenses.category")} value={categoryId} onChange={(e) => setCategoryId(e.target.value)} data-testid="ledger-category"
                options={[{ value: "", label: t("expenses.allCategories") }, ...categories.map((row) => ({ value: row.id, label: categoryLabel(t, row) }))]} />
              <Select label={t("expenses.source")} value={source} onChange={(e) => setSource(e.target.value)} data-testid="ledger-source"
                options={[{ value: "", label: t("expenses.allSources") }, ...EXPENSE_SOURCES.map((value) => ({ value, label: t(`expenses.source.${value}` as TranslationKey) }))]} />
              <Button variant="secondary" loading={exporting} icon={<Download size={16} aria-hidden="true" />} onClick={() => void exportLedger()} data-testid="ledger-export">{t("expenses.export")}</Button>
            </div>
          }
        >
          <DataTable banded columns={columns} rows={rows} rowKey={(row) => row.id} empty={<EmptyState icon={ReceiptText} title={t("expenses.empty")} message={t("expenses.emptyHint")}
            action={canRecord ? <Button onClick={() => setAdding(true)} data-testid="expense-add-empty">{t("expenses.add")}</Button> : undefined} />} />
        </Card>
      )}
      {printing && report !== null ? <ProfitAndLossSheet authFetch={authFetch} report={report} onDone={() => setPrinting(false)} /> : null}
      <AddExpenseDrawer open={adding} onOpenChange={setAdding} authFetch={authFetch} currency={currency} today={clinicToday(now)} categories={categories}
        onSaved={() => { setAdding(false); toast.push("success", t("expenses.saved")); void load(); }} />
      <Modal open={voiding !== null} onOpenChange={(open) => { if (!open) { setVoiding(null); setReason(""); } }} title={t("expenses.void")}
        description={voiding ? `${categoryLabel(t, voiding.category)} · ${money(voiding.amountMinor)}` : undefined}
        footer={<Button variant="danger" disabled={reason.trim() === ""} onClick={() => void confirmVoid()} data-testid="void-confirm">{t("expenses.void")}</Button>}>
        <TextInput label={t("expenses.voidReason")} required maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="void-reason" />
      </Modal>
    </div>
  );
}

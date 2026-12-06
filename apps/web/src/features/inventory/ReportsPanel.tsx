// INVENTORY-DESIGN §6: the stock report (on-hand, value at each batch's own price, nearest expiry) and the month's movement report
// (opening, purchased, consumed, adjusted in and out, shortfall, closing), both printable on A4. Quantities per item and branch only.
import { useEffect, useState } from "react";
import { ArrowLeftRight, BarChart3, Boxes, Printer, Wallet } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { StatCell, StatStrip } from "../../design-system/StatTiles.tsx";
import { Card, DataTable, EmptyState, type Column } from "../../design-system/display.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { formatMinor } from "../../i18n/format.ts";
import { useLocale } from "../../i18n/locale-context.tsx";
import { loadMovementReport, loadStockReport, type MovementReport, type MovementRow, type StockReport } from "./inventory-api.ts";
import { ReportSheet } from "./ReportSheet.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
type StockRow = StockReport["rows"][number];

export function ReportsPanel({ authFetch, today }: { authFetch: AuthFetch; today: string }) {
  const { t, locale } = useLocale();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [stock, setStock] = useState<StockReport | null>(null);
  const [movement, setMovement] = useState<MovementReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [printing, setPrinting] = useState<"stock" | "movement" | null>(null);

  useEffect(() => { void loadStockReport(authFetch).then(setStock, () => setFailed(true)); }, [authFetch]);
  useEffect(() => { setMovement(null); void loadMovementReport(authFetch, month).then(setMovement, () => setFailed(true)); }, [authFetch, month]);
  const money = (minor: number, currency: string) => formatMinor(minor, currency, locale);
  const figures = (
    <StatStrip testId="inventory-figures" order={0}>
      <StatCell icon={Boxes} label={t("inventory.tab.items")} value={stock === null ? null : stock.rows.length} testId="stock-items" />
      <StatCell icon={Wallet} tone="primary" label={t("inventory.report.totalValue")} testId="stock-total"
        value={stock === null ? null : money(stock.rows.reduce((s, r) => s + r.valueMinor, 0), stock.currency)} />
    </StatStrip>
  );
  if (failed) {
    return (
      <div className="flex flex-col gap-4">
        {figures}
        <Card><EmptyState icon={BarChart3} title={t("inventory.tab.reports")} message={t("inventory.loadFailed")} /></Card>
      </div>
    );
  }
  const stockColumns: Column<StockRow>[] = [
    { key: "name", header: t("inventory.item.name"), render: (r) => `${r.name} (${r.unit})` },
    { key: "onHand", header: t("inventory.onHand"), align: "end", render: (r) => <span className={`numeric ${r.onHand < 0 ? "text-danger" : ""}`} dir="ltr">{r.onHand}</span> },
    { key: "value", header: t("inventory.report.value"), align: "end", render: (r) => <span className="numeric">{money(r.valueMinor, stock?.currency ?? "")}</span> },
    { key: "expiry", header: t("inventory.report.nearestExpiry"), render: (r) => <span className="numeric">{r.nearestExpiry ?? "—"}</span> },
  ];
  const pair = (q: number, v: number) => <span className="numeric flex flex-col items-end"><span>{q}</span><span className="text-xs text-ink-muted">{money(v, movement?.currency ?? "")}</span></span>;
  const movementColumns: Column<MovementRow>[] = [
    { key: "name", header: t("inventory.item.name"), render: (r) => `${r.name} (${r.unit})` },
    { key: "branch", header: t("inventory.branch"), render: (r) => r.branchName },
    { key: "opening", header: t("inventory.report.opening"), align: "end", render: (r) => pair(r.opening, r.openingMinor) },
    { key: "purchased", header: t("inventory.report.purchased"), align: "end", render: (r) => pair(r.purchased, r.purchasedMinor) },
    { key: "consumed", header: t("inventory.report.consumed"), align: "end", render: (r) => pair(r.consumed, r.consumedMinor) },
    { key: "in", header: t("inventory.report.adjustedIn"), align: "end", render: (r) => pair(r.adjustedIn, r.adjustedInMinor) },
    { key: "out", header: t("inventory.report.adjustedOut"), align: "end", render: (r) => pair(r.adjustedOut, r.adjustedOutMinor) },
    { key: "shortfall", header: t("inventory.shortfall"), align: "end", render: (r) => <span className="numeric">{r.shortfall}</span> },
    { key: "closing", header: t("inventory.report.closing"), align: "end", render: (r) => pair(r.closing, r.closingMinor) },
  ];

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {stock === null ? null : figures}
      <Card title={t("inventory.report.stock")} icon={Boxes} order={1} padded={false}
        actions={<Button variant="secondary" icon={<Printer size={16} aria-hidden="true" />} disabled={stock === null} onClick={() => setPrinting("stock")} data-testid="print-stock">{t("inventory.print")}</Button>}>
        {stock === null ? <Spinner /> : (
          <DataTable banded columns={stockColumns} rows={stock.rows} rowKey={(r) => r.itemId} caption={t("inventory.report.stock")}
            empty={<EmptyState icon={Boxes} title={t("inventory.report.empty")} message={t("inventory.item.emptyHint")} />} />
        )}
      </Card>
      <Card title={t("inventory.report.movement")} icon={ArrowLeftRight} order={2} padded={false}
        actions={<div className="flex flex-wrap items-end gap-2"><div className="w-44"><TextInput label={t("inventory.month")} type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></div>
          <Button variant="secondary" icon={<Printer size={16} aria-hidden="true" />} disabled={movement === null} onClick={() => setPrinting("movement")} data-testid="print-movement">{t("inventory.print")}</Button></div>}>
        {movement === null ? <Spinner /> : (
          <DataTable banded columns={movementColumns} rows={movement.rows} rowKey={(r) => `${r.itemId}:${r.branchId}`} caption={t("inventory.report.movement")}
            empty={<EmptyState icon={ArrowLeftRight} title={t("inventory.report.empty")} message="" />} />
        )}
      </Card>
      {printing === null ? null : <ReportSheet authFetch={authFetch} stock={printing === "stock" ? stock : null} movement={printing === "movement" ? movement : null} onDone={() => setPrinting(null)} />}
    </div>
  );
}

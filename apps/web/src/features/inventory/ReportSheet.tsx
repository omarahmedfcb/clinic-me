// INVENTORY-DESIGN §6, §10: the stock report and the monthly movement report on A4, in Arabic as the fifth exception to Q45 (founder's
// ruling on the #320 preview), from the same figures the screen shows; item names print exactly as the clinic typed them.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatMinor } from "../../i18n/format.ts";
import { translatorFor } from "../../i18n/strings.ts";
import { formatDate, NUMERIC_DATE } from "../../i18n/time.ts";
import { loadClinicIdentity, type ClinicIdentity } from "../visits/clinic-identity-api.ts";
import { Letterhead } from "../visits/print-blocks.tsx";
import { PRINT_STYLESHEET } from "../visits/print-styles.ts";
import { usePrintHost } from "../visits/PrintDocuments.tsx";
import type { MovementReport, StockReport } from "./inventory-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
const AR = translatorFor("ar");

export function ReportSheet({ authFetch, stock, movement, onDone }: { authFetch: AuthFetch; stock: StockReport | null; movement: MovementReport | null; onDone: () => void }) {
  const [clinic, setClinic] = useState<ClinicIdentity | null>(null);
  const [ready, setReady] = useState(false);
  const host = usePrintHost();
  const printed = useRef(false);
  useEffect(() => {
    let cancelled = false;
    void loadClinicIdentity(authFetch).catch(() => null).then((identity) => { if (!cancelled) { setClinic(identity); setReady(true); } });
    return () => { cancelled = true; };
  }, [authFetch]);
  useEffect(() => {
    if (!ready || host === null || printed.current) return;
    printed.current = true;
    requestAnimationFrame(() => requestAnimationFrame(() => { window.print(); onDone(); }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, host]);
  if (host === null) return null;

  const cell = "border border-neutral-400 px-1 py-0.5";
  const num = `${cell} numeric text-end`;
  return createPortal(
    <>
      <style>{PRINT_STYLESHEET}</style>
      <article className="print-sheet mb-8 bg-white p-6 text-black" dir="rtl" lang="ar" data-testid="inventory-sheet">
        <Letterhead clinic={clinic} logo={null} />
        {stock !== null ? (
          <>
            <h2 className="mt-4 text-center text-base font-bold" data-testid="sheet-title">{AR("inventory.report.stock")}</h2>
            <table className="mt-3 w-full border-collapse text-xs">
              <thead><tr data-testid="sheet-head">{["inventory.item.name", "inventory.onHand", "inventory.report.value", "inventory.report.nearestExpiry"].map((k) => <th key={k} className={cell}>{AR(k as never)}</th>)}</tr></thead>
              <tbody>
                {stock.rows.map((r) => (
                  <tr key={r.itemId}><td className={cell}>{r.name} ({r.unit})</td><td className={num}>{r.onHand}</td><td className={num}>{formatMinor(r.valueMinor, stock.currency, "ar")}</td>
                    <td className={num}>{r.nearestExpiry === null ? "-" : formatDate(r.nearestExpiry, "ar", NUMERIC_DATE)}</td></tr>
                ))}
                <tr className="font-bold"><td className={cell}>{AR("inventory.report.totalValue")}</td><td className={cell} /><td className={num} data-testid="sheet-stock-total">
                  {formatMinor(stock.rows.reduce((s, r) => s + r.valueMinor, 0), stock.currency, "ar")}</td><td className={cell} /></tr>
              </tbody>
            </table>
          </>
        ) : null}
        {movement !== null ? (
          <>
            <h2 className="mt-4 text-center text-base font-bold" data-testid="sheet-title">{AR("inventory.report.movement")} · <span className="numeric">{movement.month}</span></h2>
            <table className="mt-3 w-full border-collapse text-xs">
              <thead><tr data-testid="sheet-head">{["inventory.item.name", "inventory.branch", "inventory.report.opening", "inventory.report.purchased", "inventory.report.consumed", "inventory.report.adjustedIn",
                "inventory.report.adjustedOut", "inventory.shortfall", "inventory.report.closing"].map((k) => <th key={k} className={cell}>{AR(k as never)}</th>)}</tr></thead>
              <tbody>
                {movement.rows.map((r) => (
                  <tr key={`${r.itemId}:${r.branchId}`}>
                    <td className={cell}>{r.name} ({r.unit})</td><td className={cell}>{r.branchName}</td>
                    {([[r.opening, r.openingMinor], [r.purchased, r.purchasedMinor], [r.consumed, r.consumedMinor], [r.adjustedIn, r.adjustedInMinor], [r.adjustedOut, r.adjustedOutMinor]] as const)
                      .map(([q, v], i) => <td key={i} className={num}>{q}<br />{formatMinor(v, movement.currency, "ar")}</td>)}
                    <td className={num}>{r.shortfall}</td>
                    <td className={num}>{r.closing}<br />{formatMinor(r.closingMinor, movement.currency, "ar")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : null}
      </article>
    </>,
    host,
  );
}

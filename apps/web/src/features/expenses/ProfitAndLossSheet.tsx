// EXPENSES-DESIGN §3: the profit and loss on one A4 sheet, in Arabic as the second exception to Q45 (founder's ruling on the #317
// preview, PHASE-4.md beside the day list), from the same report the screen shows, so the paper and the screen cannot disagree.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatMinor } from "../../i18n/format.ts";
import { translatorFor } from "../../i18n/strings.ts";
import { formatDate, NUMERIC_DATE } from "../../i18n/time.ts";
import { loadClinicIdentity, type ClinicIdentity } from "../visits/clinic-identity-api.ts";
import { Letterhead, PrintFooter } from "../visits/print-blocks.tsx";
import { PRINT_STYLESHEET } from "../visits/print-styles.ts";
import { usePrintHost } from "../visits/PrintDocuments.tsx";
import { categoryLabel, type ProfitAndLoss } from "./expenses-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
const AR = translatorFor("ar");

export function ProfitAndLossSheet({ authFetch, report, onDone }: { authFetch: AuthFetch; report: ProfitAndLoss; onDone: () => void }) {
  const [clinic, setClinic] = useState<ClinicIdentity | null>(null);
  const [ready, setReady] = useState(false);
  const host = usePrintHost();
  const printed = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void loadClinicIdentity(authFetch).catch(() => null).then((identity) => {
      if (cancelled) return;
      setClinic(identity);
      setReady(true);
    });
    return () => { cancelled = true; };
  }, [authFetch]);

  useEffect(() => {
    if (!ready || host === null || printed.current) return;
    printed.current = true;
    requestAnimationFrame(() => requestAnimationFrame(() => { window.print(); onDone(); }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, host]);

  if (host === null) return null;
  const money = (minor: number) => formatMinor(minor, report.currency, "ar");
  const line = (label: string, value: string, testId: string, strong = false) => (
    <tr className={strong ? "border-t-2 border-neutral-700 font-bold" : "border-b border-neutral-300"}>
      <td className="py-1">{label}</td>
      <td className="numeric py-1 text-end" data-testid={testId}>{value}</td>
    </tr>
  );

  return createPortal(
    <>
      <style>{PRINT_STYLESHEET}</style>
      <article className="print-sheet mb-8 bg-white p-6 text-black" dir="rtl" lang="ar" data-testid="pnl-sheet">
        <Letterhead clinic={clinic} logo={null} />
        <h2 className="mt-4 text-center text-base font-bold">{AR("expenses.tab.pnl")}</h2>
        <p className="numeric mt-1 text-center text-sm" data-testid="pnl-sheet-heading">
          <span dir="ltr" data-testid="pnl-sheet-range">{formatDate(report.from, "ar", NUMERIC_DATE)} – {formatDate(report.to, "ar", NUMERIC_DATE)}</span> · {report.branchName ?? AR("pnl.wholeClinic")}
        </p>
        <p className="mt-1 text-center text-xs">{AR("pnl.cashBasis")}</p>
        <table className="mt-4 w-full border-collapse text-sm">
          <tbody>
            {line(AR("pnl.income"), money(report.incomeMinor), "pnl-sheet-income")}
            {line(AR("pnl.refunds"), report.refundsMinor === null ? AR("pnl.refundsNotAttributable") : money(-report.refundsMinor), "pnl-sheet-refunds")}
            {line(AR("pnl.expenses"), money(-report.expensesMinor), "pnl-sheet-expenses")}
            {line(AR("pnl.net"), money(report.netMinor), "pnl-sheet-net", true)}
          </tbody>
        </table>
        <table className="mt-6 w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-neutral-500 text-xs text-neutral-600">
              <th className="py-1 text-start">{AR("expenses.category")}</th>
              <th className="py-1 text-end">{AR("expenses.amount")}</th>
              <th className="py-1 text-end">{AR("pnl.share")}</th>
              <th className="py-1 text-end">{AR("pnl.count")}</th>
            </tr>
          </thead>
          <tbody>
            {report.categories.map((row) => (
              <tr key={row.categoryId} className="border-b border-neutral-300" data-testid="pnl-sheet-row">
                <td className="py-1">{categoryLabel(AR, row)}</td>
                <td className="numeric py-1 text-end">{money(row.amountMinor)}</td>
                <td className="numeric py-1 text-end">{row.sharePercent}%</td>
                <td className="numeric py-1 text-end">{row.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <PrintFooter clinic={clinic} />
      </article>
    </>,
    host,
  );
}

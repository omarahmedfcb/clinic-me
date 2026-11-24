// ATTENDANCE-DESIGN v2 (the v2 preview ruling): the month's full grid on one A4 landscape sheet in Arabic, the third exception to Q45
// (PHASE-4.md), with each staff member's salary summary under it; from the same rows the grid shows, so paper and screen agree.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatMinor } from "../../i18n/format.ts";
import { translatorFor, type TranslationKey } from "../../i18n/strings.ts";
import { loadClinicIdentity, type ClinicIdentity } from "../visits/clinic-identity-api.ts";
import { Letterhead, PrintFooter } from "../visits/print-blocks.tsx";
import { PRINT_STYLESHEET } from "../visits/print-styles.ts";
import { usePrintHost } from "../visits/PrintDocuments.tsx";
import type { StaffMonth } from "./attendance-api.ts";
import { LETTERS } from "./day-text.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
const AR = translatorFor("ar");
const LANDSCAPE = "@media print { @page { size: A4 landscape; margin: 0; } }";
interface Props { authFetch: AuthFetch; rows: readonly StaffMonth[]; month: string; branchName: string; currency: string; withSalaries: boolean; onDone: () => void }

export function MonthSheet({ authFetch, rows, month, branchName, currency, withSalaries, onDone }: Props) {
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
  const days = rows[0]?.cells.map((c) => c.date) ?? [];
  const money = (minor: number) => formatMinor(minor, currency, "ar");
  const hours = (minutes: number) => (Math.round((minutes / 60) * 10) / 10).toString();
  return createPortal(
    <>
      <style>{PRINT_STYLESHEET}{LANDSCAPE}</style>
      <article className="print-sheet bg-white p-5 text-black" dir="rtl" lang="ar" data-testid="month-sheet">
        <Letterhead clinic={clinic} logo={null} />
        <h2 className="mt-3 text-center text-base font-bold">{AR("monthSheet.title")}</h2>
        <p className="numeric mt-1 text-center text-sm" data-testid="month-sheet-heading">{branchName} · {month}</p>
        <table className="mt-3 w-full border-collapse text-[8pt]" data-testid="month-sheet-grid">
          <thead>
            <tr>
              <th className="border border-neutral-500 px-1 text-start">{AR("attendance.person")}</th>
              {days.map((d) => <th key={d} className="numeric border border-neutral-500 px-0.5">{d.slice(8)}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.staffMemberId}>
                <td className="border border-neutral-500 px-1 whitespace-nowrap">{row.fullName}</td>
                {row.cells.map((c) => (
                  <td key={c.date} className="numeric border border-neutral-500 px-0.5 text-center" data-testid="month-sheet-cell">
                    {c.letter}{c.overtimeMinutes > 0 ? <sup className="font-bold">+{hours(c.overtimeMinutes)}</sup> : null}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-1 text-[8pt]">
          {LETTERS.map((l) => `${l} ${AR(`attendance.letter.${l}` as TranslationKey)}`).join(" · ")} · {AR("monthSheet.overtimeNote")}
        </p>
        {withSalaries ? (
          <table className="mt-4 w-full border-collapse text-[9pt]" data-testid="month-sheet-salaries">
            <thead>
              <tr className="border-b border-neutral-500 text-neutral-700">
                {["attendance.person", "salary.monthly", "monthSheet.overtime", "monthSheet.deductions", "salary.computed", "salary.amountPaid"].map((key) => (
                  <th key={key} className="py-1 text-start">{AR(key as TranslationKey)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.staffMemberId} className="border-b border-neutral-300" data-testid="month-sheet-salary">
                  <td className="py-1">{row.fullName}</td>
                  {row.payment === null ? <td className="py-1" colSpan={5}>{AR("monthSheet.unpaid")}</td> : (
                    <>
                      <td className="numeric py-1">{money(row.payment.salaryMinor)}</td>
                      <td className="numeric py-1">{money(row.payment.overtimeMinor)}</td>
                      <td className="numeric py-1">{money(-row.payment.deductionsMinor)}</td>
                      <td className="numeric py-1">{money(row.payment.computedMinor)}</td>
                      <td className="numeric py-1 font-bold">{money(row.payment.paidMinor)}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        <PrintFooter clinic={clinic} />
      </article>
    </>,
    host,
  );
}

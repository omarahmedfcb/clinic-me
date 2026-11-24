// ATTENDANCE-DESIGN §8.5: the payslip on one A4 sheet in Arabic, printed from the same figures the calculator shows, so the paper and
// the screen cannot disagree; the same print host and letterhead as the profit and loss sheet.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatMinor } from "../../i18n/format.ts";
import { translatorFor } from "../../i18n/strings.ts";
import { loadClinicIdentity, type ClinicIdentity } from "../visits/clinic-identity-api.ts";
import { Letterhead, PrintFooter } from "../visits/print-blocks.tsx";
import { PRINT_STYLESHEET } from "../visits/print-styles.ts";
import { usePrintHost } from "../visits/PrintDocuments.tsx";
import type { Salary } from "./attendance-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
const AR = translatorFor("ar");
interface Props { authFetch: AuthFetch; name: string; branchName: string; month: string; currency: string; figures: Salary; paidMinor: number; onDone: () => void }

export function Payslip({ authFetch, name, branchName, month, currency, figures, paidMinor, onDone }: Props) {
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
  const money = (minor: number) => formatMinor(minor, currency, "ar");
  const line = (label: string, value: string, testId: string, strong = false) => (
    <tr className={strong ? "border-t-2 border-neutral-700 font-bold" : "border-b border-neutral-300"}>
      <td className="py-1">{label}</td>
      <td className="numeric py-1 text-end" data-testid={testId}>{value}</td>
    </tr>
  );
  return createPortal(
    <>
      <style>{PRINT_STYLESHEET}</style>
      <article className="print-sheet mb-8 bg-white p-6 text-black" dir="rtl" lang="ar" data-testid="payslip">
        <Letterhead clinic={clinic} logo={null} />
        <h2 className="mt-4 text-center text-base font-bold">{AR("salary.payslip")}</h2>
        <p className="numeric mt-1 text-center text-sm">{name} · {branchName} · {month}</p>
        <table className="mt-4 w-full border-collapse text-sm">
          <tbody>
            {line(AR("salary.workingDays"), String(figures.workingDays), "payslip-days")}
            {line(AR("salary.dayWage"), money(figures.dayWageMinor), "payslip-day-wage")}
            {line(AR("salary.hourlyRate"), money(figures.hourlyRateMinor), "payslip-rate")}
            {line(AR("salary.monthly"), money(figures.salaryMinor), "payslip-monthly")}
            {line(AR("salary.overtime").replace("{minutes}", String(figures.overtimeMinutes)).replace("{x}", String(figures.multiplier)), money(figures.overtimeMinor), "payslip-overtime")}
            {line(AR("salary.absence").replace("{days}", String(figures.absentDays)), money(-figures.absenceMinor), "payslip-absence")}
            {line(AR("salary.lateness").replace("{minutes}", String(figures.lateMinutes)), money(-figures.latenessMinor), "payslip-lateness")}
            {line(AR("salary.computed"), money(figures.computedMinor), "payslip-computed", true)}
            {line(AR("salary.amountPaid"), money(paidMinor), "payslip-paid", true)}
          </tbody>
        </table>
        <div className="mt-12 grid grid-cols-2 gap-8 text-sm">
          <p className="border-t border-neutral-500 pt-1 text-center">{AR("salary.signEmployee")}</p>
          <p className="border-t border-neutral-500 pt-1 text-center">{AR("salary.signClinic")}</p>
        </div>
        <PrintFooter clinic={clinic} />
      </article>
    </>,
    host,
  );
}

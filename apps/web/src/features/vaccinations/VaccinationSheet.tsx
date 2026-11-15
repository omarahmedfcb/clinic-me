// CHARTS-DESIGN §5 (V): the vaccination report, a patient document and so the D45 exception like the treatment-plan sheet: Arabic, right
// to left, vaccine names in Arabic with the English abbreviation in brackets. Dates keep Latin digits.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PoweredBy } from "../../brand/Logo.tsx";
import { loadClinicIdentity, loadLogo, type ClinicIdentity } from "../visits/clinic-identity-api.ts";
import { usePrintHost } from "../visits/PrintDocuments.tsx";
import { PRINT_STYLESHEET } from "../visits/print-styles.ts";
import { ArabicLetterhead, arabicDate } from "../visits/TreatmentPlanSheet.tsx";
import { clinicToday } from "../../lib/clinic-clock.ts";
import { rowState, type RowState } from "./VaccinationRow.tsx";
import type { Place, RecordRow, VaccinationRecord } from "./vaccinations-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
export interface Child { nameAr: string; nameEn: string | null }

export const AR_V = {
  title: "سجل التطعيمات", name: "اسم الطفل", dob: "تاريخ الميلاد", printed: "تاريخ الطباعة",
  compulsory: "التطعيمات الإجبارية", optional: "التطعيمات الاختيارية المعطاة", next: "الجرعات المستحقة",
  vaccine: "التطعيم", dose: "الجرعة", due: "الموعد", state: "الحالة", givenOn: "تاريخ الإعطاء", place: "المكان",
  nextDose: "الجرعة التالية", none: "لا يوجد.",
  disclaimer: "هذه الشهادة استرشادية فقط ولا تُعد مستندًا رسميًا يُقدَّم للجهات الرسمية",
} as const;
const STATE_AR: Record<RowState, string> = { given: "تم", overdue: "متأخرة", upcoming: "قادمة" };
const PLACE_AR: Record<Place, string> = { THIS_CLINIC: "هذه العيادة", MOH_OFFICE: "مكتب صحة", ELSEWHERE: "مكان آخر" };

const nameOf = (row: RecordRow) => (row.dose === null ? row.vaccineName : `${row.dose.nameAr} (${row.dose.abbr})`);
const cell = "py-1 pe-2 text-start";

export function nextDue(record: VaccinationRecord, today: string): Array<{ key: string; name: string; dose: string; date: string; overdue: boolean }> {
  const compulsory = record.rows.filter((row) => row.kind === "COMPULSORY" && row.current?.given !== true && row.dueOn !== null);
  const overdue = compulsory.filter((row) => row.overdue);
  const nearest = compulsory.filter((row) => !row.overdue && row.dueOn! >= today).map((row) => row.dueOn!).sort()[0];
  const upcoming = compulsory.filter((row) => !row.overdue && row.dueOn === nearest);
  const optional = record.rows.filter((row) => row.kind === "OPTIONAL" && (row.current?.nextDoseOn ?? "") >= today);
  return [
    ...[...overdue, ...upcoming].map((row) => ({ key: row.doseKey, name: nameOf(row), dose: row.dose?.doseAr ?? "", date: row.dueOn!, overdue: row.overdue })),
    ...optional.map((row) => ({ key: row.doseKey, name: nameOf(row), dose: AR_V.nextDose, date: row.current!.nextDoseOn!, overdue: false })),
  ];
}

export function VaccinationReport({ record, child, clinic, logo, today }: {
  record: VaccinationRecord; child: Child | null; clinic: ClinicIdentity | null; logo: string | null; today: string;
}) {
  const compulsory = record.rows.filter((row) => row.kind === "COMPULSORY");
  const optionalGiven = record.rows.filter((row) => row.kind === "OPTIONAL" && row.current?.given === true);
  const due = nextDue(record, today);
  return (
    <article className="print-sheet mb-8 bg-white p-6 text-black" dir="rtl" lang="ar" data-sheet="vaccinations" data-testid="vaccination-report"
      data-empty={record.rows.every((row) => row.current === null) ? "true" : undefined}>
      <ArabicLetterhead clinic={clinic} logo={logo} />
      <h2 className="mt-4 text-center text-base font-bold">{AR_V.title}</h2>
      <section className="mt-4 grid grid-cols-3 gap-x-6 border border-neutral-400 p-3 text-sm">
        <div><span className="block text-[10px] text-neutral-600">{AR_V.name}</span>{child?.nameAr || child?.nameEn || "—"}</div>
        <div><span className="block text-[10px] text-neutral-600">{AR_V.dob}</span>{arabicDate(record.dateOfBirth)}</div>
        <div><span className="block text-[10px] text-neutral-600">{AR_V.printed}</span>{arabicDate(today)}</div>
      </section>

      <h3 className="mt-4 text-sm font-bold">{AR_V.compulsory}</h3>
      <table className="mt-1 w-full border-collapse text-xs" data-testid="vaccination-report-compulsory">
        <thead><tr className="border-y border-black text-[10px]">
          <th className={cell}>{AR_V.vaccine}</th><th className={cell}>{AR_V.dose}</th><th className={cell}>{AR_V.due}</th>
          <th className={cell}>{AR_V.state}</th><th className={cell}>{AR_V.givenOn}</th><th className="py-1 text-start">{AR_V.place}</th>
        </tr></thead>
        <tbody>
          {compulsory.map((row) => (
            <tr key={row.doseKey} className="print-line border-b border-neutral-300" data-dose={row.doseKey} data-state={rowState(row)}>
              <td className={cell}>{nameOf(row)}</td><td className={cell}>{row.dose?.doseAr ?? ""}</td><td className={cell}>{arabicDate(row.current?.dueOn ?? row.dueOn)}</td>
              <td className={cell}>{STATE_AR[rowState(row)]}</td><td className={cell}>{row.current?.given === true ? arabicDate(row.current.givenOn) : ""}</td>
              <td className="py-1">{row.current?.given === true && row.current.givenAt !== null ? PLACE_AR[row.current.givenAt] : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3 className="mt-4 text-sm font-bold">{AR_V.optional}</h3>
      {optionalGiven.length === 0 ? <p className="text-xs">{AR_V.none}</p> : (
        <table className="mt-1 w-full border-collapse text-xs" data-testid="vaccination-report-optional">
          <tbody>
            {optionalGiven.map((row) => (
              <tr key={row.doseKey} className="print-line border-b border-neutral-300" data-dose={row.doseKey}>
                <td className={cell}>{nameOf(row)}</td><td className={cell}>{row.dose?.doseAr ?? ""}</td>
                <td className={cell}>{arabicDate(row.current!.givenOn)}</td><td className="py-1">{row.current!.givenAt === null ? "" : PLACE_AR[row.current!.givenAt]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h3 className="mt-4 text-sm font-bold">{AR_V.next}</h3>
      {due.length === 0 ? <p className="text-xs">{AR_V.none}</p> : (
        <ul className="mt-1 grid gap-1 text-xs" data-testid="vaccination-report-next">
          {due.map((item) => (
            <li key={item.key} className="print-line" data-dose={item.key}>
              {`${item.name}${item.dose === "" ? "" : ` · ${item.dose}`} · ${arabicDate(item.date)}${item.overdue ? ` · ${STATE_AR.overdue}` : ""}`}
            </li>
          ))}
        </ul>
      )}

      <p className="mt-4 text-[11px]" data-testid="vaccination-report-disclaimer">{AR_V.disclaimer}</p>
      <div className="print-footer mt-3 border-t border-neutral-400 pt-2 text-center"><PoweredBy /></div>
    </article>
  );
}

export function VaccinationSheet({ authFetch, record, child, onClose }: { authFetch: AuthFetch; record: VaccinationRecord; child: Child | null; onClose: () => void }) {
  const [clinic, setClinic] = useState<ClinicIdentity | null>(null);
  const [logo, setLogo] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const host = usePrintHost();
  const printed = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    void (async () => {
      const identity = await loadClinicIdentity(authFetch);
      const url = identity?.hasLogo === true ? await loadLogo(authFetch) : null;
      objectUrl = url;
      if (cancelled) { if (url !== null) URL.revokeObjectURL(url); return; }
      setClinic(identity); setLogo(url); setReady(true);
    })();
    return () => { cancelled = true; if (objectUrl !== null) URL.revokeObjectURL(objectUrl); };
  }, [authFetch]);

  useEffect(() => {
    if (!ready || host === null || printed.current) return;
    printed.current = true;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      document.body.dataset["printSheet"] = "vaccinations";
      try { window.print(); } finally { delete document.body.dataset["printSheet"]; onClose(); }
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, host]);

  if (host === null) return null;
  return createPortal(<><style>{PRINT_STYLESHEET}</style><VaccinationReport record={record} child={child} clinic={clinic} logo={logo} today={clinicToday()} /></>, host);
}

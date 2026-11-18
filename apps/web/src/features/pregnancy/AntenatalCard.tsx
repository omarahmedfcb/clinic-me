// CHARTS-DESIGN §11.4: the printed antenatal card, a patient document and so Arabic (the D45 exception): the newest pregnancy's facts and
// its latest 16 visits on one page, with a count of earlier ones (Q9). Printed alone; a record with no pregnancy prints nothing.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PoweredBy } from "../../brand/Logo.tsx";
import { clinicToday } from "../../lib/clinic-clock.ts";
import { loadClinicIdentity, loadLogo, type ClinicIdentity } from "../visits/clinic-identity-api.ts";
import { usePrintHost } from "../visits/PrintDocuments.tsx";
import { PRINT_STYLESHEET } from "../visits/print-styles.ts";
import { ArabicLetterhead, arabicDate } from "../visits/TreatmentPlanSheet.tsx";
import { ga, type PregnancyRecord } from "./pregnancy-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
export const CARD_ROWS = 16;

const AR = {
  title: "كارت متابعة الحمل", name: "اسم المريضة", printed: "تاريخ الطباعة", lmp: "أول يوم لآخر دورة", edd: "الموعد المتوقع للولادة",
  datedBy: "التأريخ", byLmp: "حسب آخر دورة", byScan: "حسب السونار", history: "الحمل / الولادة / الإجهاض",
  date: "التاريخ", week: "الأسبوع", weight: "الوزن", bp: "الضغط", fundal: "قاع الرحم", fhr: "نبض الجنين", movement: "الحركة",
  urine: "البول (زلال/سكر)", oedema: "التورّم", earlier: "و{n} زيارة سابقة مسجّلة في السجل.", none: "لا توجد زيارات متابعة.", closed: "النتيجة",
  disclaimer: "هذا الكارت للمتابعة ولا يُعد تقريرًا طبيًا رسميًا.",
} as const;
const MOVEMENT: Record<string, string> = { PRESENT: "موجودة", REDUCED: "قليلة", ABSENT: "غير موجودة", NOT_ASSESSED: "—" };
const DIP: Record<string, string> = { NEGATIVE: "−", TRACE: "أثر", PLUS_1: "+1", PLUS_2: "+2", PLUS_3: "+3", PLUS_4: "+4" };
const OEDEMA: Record<string, string> = { NONE: "لا يوجد", PLUS_1: "+1", PLUS_2: "+2", PLUS_3: "+3" };
const OUTCOME: Record<string, string> = { LIVE_BIRTH: "ولادة حية", STILLBIRTH: "ولادة جنين متوفى", MISCARRIAGE: "إجهاض", ECTOPIC: "حمل خارج الرحم", TERMINATION: "إنهاء الحمل" };
const cell = "py-1 pe-2 text-start";
const num = (value: number | null | undefined) => (value == null ? "" : String(value));

export function AntenatalReport({ record, patientName, clinic, logo, today }: {
  record: PregnancyRecord; patientName: string; clinic: ClinicIdentity | null; logo: string | null; today: string;
}) {
  const episode = record.episodes[0];
  const rows = episode === undefined ? [] : [...episode.rows].sort((a, b) => a.date.localeCompare(b.date));
  const shown = rows.slice(-CARD_ROWS);
  const earlier = rows.length - shown.length;
  return (
    <article className="print-sheet mb-8 bg-white p-6 text-black" dir="rtl" lang="ar" data-sheet="antenatal" data-testid="antenatal-card"
      data-empty={episode === undefined ? "true" : undefined}>
      <ArabicLetterhead clinic={clinic} logo={logo} />
      <h2 className="mt-4 text-center text-base font-bold">{AR.title}</h2>
      {episode !== undefined && (
        <>
          <section className="mt-3 grid grid-cols-3 gap-x-6 gap-y-2 border border-neutral-400 p-3 text-sm">
            <div><span className="block text-[10px] text-neutral-600">{AR.name}</span>{patientName || "—"}</div>
            <div><span className="block text-[10px] text-neutral-600">{AR.lmp}</span>{arabicDate(episode.current.lmp)}</div>
            <div><span className="block text-[10px] text-neutral-600">{AR.edd}</span><span data-testid="antenatal-card-edd">{arabicDate(episode.current.edd)}</span></div>
            <div><span className="block text-[10px] text-neutral-600">{AR.datedBy}</span>{episode.current.dating === "LMP" ? AR.byLmp : AR.byScan}</div>
            <div><span className="block text-[10px] text-neutral-600">{AR.history}</span><span dir="ltr">{`G${episode.current.gravida} P${episode.current.para}+${episode.current.abortions}`}</span></div>
            <div><span className="block text-[10px] text-neutral-600">{AR.printed}</span>{arabicDate(today)}</div>
            {episode.current.closed && episode.current.outcome !== null && (
              <div className="col-span-3" data-testid="antenatal-card-outcome"><span className="block text-[10px] text-neutral-600">{AR.closed}</span>
                {`${OUTCOME[episode.current.outcome] ?? ""} · ${arabicDate(episode.current.outcomeOn)}`}</div>
            )}
          </section>
          {shown.length === 0 ? <p className="mt-3 text-xs">{AR.none}</p> : (
            <table className="mt-3 w-full border-collapse text-[9pt]" data-testid="antenatal-card-table">
              <thead><tr className="border-y border-black text-[8pt]">
                {[AR.date, AR.week, AR.weight, AR.bp, AR.fundal, AR.fhr, AR.movement, AR.urine, AR.oedema].map((label) => <th key={label} className={cell}>{label}</th>)}
              </tr></thead>
              <tbody>
                {shown.map((row) => (
                  <tr key={row.visitId} className="print-line border-b border-neutral-300" data-testid="antenatal-card-row">
                    <td className={cell}>{arabicDate(row.date)}</td><td className={cell} dir="ltr">{ga(row.gestationalAge)}</td><td className={cell}>{num(row.vitals.weightKg)}</td>
                    <td className={cell} dir="ltr">{row.vitals.systolic != null && row.vitals.diastolic != null ? `${row.vitals.systolic}/${row.vitals.diastolic}` : ""}</td>
                    <td className={cell}>{num(row.current.fundalHeightCm)}</td><td className={cell}>{row.current.fetalHeartNotHeard ? "لم يُسمع" : num(row.current.fetalHeartBpm)}</td>
                    <td className={cell}>{row.current.fetalMovement === null ? "" : MOVEMENT[row.current.fetalMovement]}</td>
                    <td className={cell}>{[row.current.urineProtein, row.current.urineGlucose].map((value) => (value === null ? "" : DIP[value])).join(" / ")}</td>
                    <td className="py-1">{row.current.oedema === null ? "" : OEDEMA[row.current.oedema]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {earlier > 0 && <p className="mt-1 text-[10px]" data-testid="antenatal-card-earlier">{AR.earlier.replace("{n}", String(earlier))}</p>}
        </>
      )}
      <p className="mt-4 text-[11px]">{AR.disclaimer}</p>
      <div className="print-footer mt-3 border-t border-neutral-400 pt-2 text-center"><PoweredBy /></div>
    </article>
  );
}

export function AntenatalCard({ authFetch, record, patientName, onClose }: { authFetch: AuthFetch; record: PregnancyRecord; patientName: string; onClose: () => void }) {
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
      document.body.dataset["printSheet"] = "antenatal";
      try { window.print(); } finally { delete document.body.dataset["printSheet"]; onClose(); }
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, host]);

  if (host === null) return null;
  return createPortal(<><style>{PRINT_STYLESHEET}</style><AntenatalReport record={record} patientName={patientName} clinic={clinic} logo={logo} today={clinicToday()} /></>, host);
}

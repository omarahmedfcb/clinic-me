// CHARTS-DESIGN §14.4 (§15 Q16): the hearing record's own Arabic sheet: letterhead, patient, date, the audiogram 90 mm high, the threshold
// table and PTA per ear. Printed alone on one page; an empty audiogram prints nothing.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PoweredBy } from "../../brand/Logo.tsx";
import { loadClinicIdentity, loadLogo, type ClinicIdentity } from "../visits/clinic-identity-api.ts";
import { usePrintHost } from "../visits/PrintDocuments.tsx";
import { PRINT_STYLESHEET } from "../visits/print-styles.ts";
import { ArabicLetterhead, arabicDate } from "../visits/TreatmentPlanSheet.tsx";
import { Audiogram } from "./Audiogram.tsx";
import { height, width } from "./audiogram-geometry.ts";
import type { HearingRow } from "./hearing-api.ts";
import { FREQUENCIES, isEmptyAudiogram, ptaText, type Ear } from "./hearing-rules.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
const AR = { title: "تقرير قياس السمع", name: "اسم المريض", date: "التاريخ", doctor: "الطبيب", note: "القيم بالديسيبل (dB HL). NR: لا استجابة عند أقصى شدة، M: مع حجب الأذن الأخرى." } as const;
const HEIGHT_MM = 90;
const cell = "border border-neutral-500 px-1 py-0.5 text-center";

const valueText = (row: HearingRow, ear: Ear, conduction: "air" | "bone", frequency: number) => {
  const value = row.current.audiogram[ear][conduction][`${frequency}` as `${(typeof FREQUENCIES)[number]}`];
  return value === undefined ? "" : `${value.db}${value.masked ? " M" : ""}${value.noResponse ? " NR" : ""}`;
};

export function HearingReport({ row, patientName, clinic, logo }: { row: HearingRow | null; patientName: string; clinic: ClinicIdentity | null; logo: string | null }) {
  const empty = row === null || isEmptyAudiogram(row.current.audiogram);
  return (
    <article className="print-sheet mb-8 bg-white p-6 text-black" dir="rtl" lang="ar" data-sheet="hearing" data-testid="hearing-sheet" data-empty={empty ? "true" : undefined}>
      <ArabicLetterhead clinic={clinic} logo={logo} />
      <h2 className="mt-3 text-center text-base font-bold">{AR.title}</h2>
      {row !== null && !empty && (
        <>
          <section className="mt-2 grid grid-cols-2 gap-x-6 border border-neutral-400 p-2 text-[12px]">
            <div><span className="block text-[10px] text-neutral-600">{AR.name}</span>{patientName || "—"}</div>
            <div><span className="block text-[10px] text-neutral-600">{AR.date}</span>{arabicDate(row.date)}</div>
          </section>
          <div className="mx-auto mt-3" style={{ height: `${HEIGHT_MM}mm`, width: `${(HEIGHT_MM * width) / height}mm` }}>
            <Audiogram value={row.current.audiogram} style={{ height: "100%", width: "100%" }} testId="hearing-sheet-chart" />
          </div>
          <table className="mx-auto mt-3 border-collapse text-[11px]" dir="ltr" lang="en" data-testid="hearing-sheet-table">
            <thead><tr><th className={cell} />{FREQUENCIES.map((frequency) => <th key={frequency} className={cell}>{frequency} Hz</th>)}</tr></thead>
            <tbody>
              {(["right", "left"] as const).flatMap((ear) => (["air", "bone"] as const).map((conduction) => (
                <tr key={`${ear}-${conduction}`}>
                  <th className={`${cell} text-start`}>{`${ear === "right" ? "Right" : "Left"} ${conduction}`}</th>
                  {FREQUENCIES.map((frequency) => <td key={frequency} className={cell}>{valueText(row, ear, conduction, frequency)}</td>)}
                </tr>
              )))}
            </tbody>
          </table>
          <div className="mt-2 text-[12px]" dir="ltr" lang="en" data-testid="hearing-sheet-pta">
            <p>{ptaText("Right PTA (WHO, 4 frequencies)", row.current.ptaRight)}</p>
            <p>{ptaText("Left PTA (WHO, 4 frequencies)", row.current.ptaLeft)}</p>
          </div>
          <p className="mt-2 text-[10px]">{AR.note}</p>
          <div className="print-signature mt-4 text-[12px]">{`${AR.doctor}: ${row.current.recordedBy}`}</div>
        </>
      )}
      <div className="print-footer mt-4 border-t border-neutral-400 pt-2 text-center"><PoweredBy /></div>
    </article>
  );
}

export function HearingSheet({ authFetch, row, patientName, onClose }: { authFetch: AuthFetch; row: HearingRow | null; patientName: string; onClose: () => void }) {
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
      document.body.dataset["printSheet"] = "hearing";
      try { window.print(); } finally { delete document.body.dataset["printSheet"]; onClose(); }
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, host]);

  if (host === null) return null;
  return createPortal(<><style>{PRINT_STYLESHEET}</style><HearingReport row={row} patientName={patientName} clinic={clinic} logo={logo} /></>, host);
}

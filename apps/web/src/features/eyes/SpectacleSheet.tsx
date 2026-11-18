// CHARTS-DESIGN §12.2: the spectacle prescription for the optician, an Arabic sheet (the D45 exception): letterhead, patient, date, the
// OD/OS grid in Latin and LTR at most 120 mm wide, the doctor and a signature line. Printed alone; a record with no prescription prints nothing.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PoweredBy } from "../../brand/Logo.tsx";
import { loadClinicIdentity, loadLogo, type ClinicIdentity } from "../visits/clinic-identity-api.ts";
import { usePrintHost } from "../visits/PrintDocuments.tsx";
import { PRINT_STYLESHEET } from "../visits/print-styles.ts";
import { ArabicLetterhead, arabicDate } from "../visits/TreatmentPlanSheet.tsx";
import { diopter, hasRx, type EyeRecord, type EyeRow, type EyeSide } from "./eyes-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
const AR = { title: "وصفة نظارة طبية", name: "اسم المريض", date: "التاريخ", doctor: "الطبيب", signature: "التوقيع", note: "تُصرف هذه الوصفة لدى أخصائي البصريات." } as const;

export const latestRx = (record: EyeRecord): EyeRow | undefined => record.rows.find((row) => hasRx(row.current.od) || hasRx(row.current.os));
const cell = "border border-black px-2 py-1 text-center";
const line = (label: string, side: EyeSide) => (
  <tr data-testid={`spectacle-${label}`}>
    <th className={cell}>{label}</th><td className={cell}>{diopter(side.sphere)}</td><td className={cell}>{diopter(side.cylinder)}</td>
    <td className={cell}>{side.axis === null ? "" : `${side.axis}°`}</td><td className={cell}>{diopter(side.add)}</td>
  </tr>
);
const pdLine = (pd: number | null, nearPd: number | null) =>
  pd === null ? null : `PD ${pd} mm${nearPd === null ? "" : ` · Near PD ${nearPd} mm`}`;

export function SpectacleReport({ row, patientName, clinic, logo }: { row: EyeRow | undefined; patientName: string; clinic: ClinicIdentity | null; logo: string | null }) {
  return (
    <article className="print-sheet mb-8 bg-white p-6 text-black" dir="rtl" lang="ar" data-sheet="spectacles" data-testid="spectacle-sheet" data-empty={row === undefined ? "true" : undefined}>
      <ArabicLetterhead clinic={clinic} logo={logo} />
      <h2 className="mt-4 text-center text-base font-bold">{AR.title}</h2>
      {row !== undefined && (
        <>
          <section className="mt-3 grid grid-cols-2 gap-x-6 border border-neutral-400 p-3 text-sm">
            <div><span className="block text-[10px] text-neutral-600">{AR.name}</span>{patientName || "—"}</div>
            <div><span className="block text-[10px] text-neutral-600">{AR.date}</span>{arabicDate(row.date)}</div>
          </section>
          <table className="mx-auto mt-6 w-full max-w-[120mm] border-collapse text-sm" dir="ltr" data-testid="spectacle-grid">
            <thead><tr>{["", "SPH", "CYL", "AXIS", "ADD"].map((label) => <th key={label} className={cell}>{label}</th>)}</tr></thead>
            <tbody>{line("OD", row.current.od)}{line("OS", row.current.os)}</tbody>
          </table>
          {pdLine(row.current.pd, row.current.nearPd) !== null && (
            <p className="mx-auto mt-2 max-w-[120mm] text-sm font-semibold" dir="ltr" data-testid="spectacle-pd">{pdLine(row.current.pd, row.current.nearPd)}</p>
          )}
          <p className="mt-4 text-[11px]">{AR.note}</p>
          <div className="print-signature mt-10 flex justify-between text-sm">
            <span>{`${AR.doctor}: ${row.current.recordedBy}`}</span><span>{`${AR.signature}: ____________`}</span>
          </div>
        </>
      )}
      <div className="print-footer mt-6 border-t border-neutral-400 pt-2 text-center"><PoweredBy /></div>
    </article>
  );
}

export function SpectacleSheet({ authFetch, record, patientName, onClose }: { authFetch: AuthFetch; record: EyeRecord; patientName: string; onClose: () => void }) {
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
      document.body.dataset["printSheet"] = "spectacles";
      try { window.print(); } finally { delete document.body.dataset["printSheet"]; onClose(); }
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, host]);

  if (host === null) return null;
  return createPortal(<><style>{PRINT_STYLESHEET}</style><SpectacleReport row={latestRx(record)} patientName={patientName} clinic={clinic} logo={logo} /></>, host);
}

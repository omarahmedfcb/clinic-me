// OFFLINE-ASSESSMENT §6: the day's patients on one A4 sheet for the desk to work from if the line drops. Arabic by the founder's ruling on
// #311, the one exception to Q45 (PHASE-4.md): an internal sheet that never leaves the clinic. Clinic clock, time order, nothing clinical.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { translatorFor, type TranslationKey } from "../../i18n/strings.ts";
import { formatDate, formatTime } from "../../i18n/time.ts";
import { clinicDate } from "../../lib/clinic-clock.ts";
import { loadClinicIdentity, loadLogo, type ClinicIdentity } from "../visits/clinic-identity-api.ts";
import { Letterhead, PrintFooter } from "../visits/print-blocks.tsx";
import { PRINT_STYLESHEET } from "../visits/print-styles.ts";
import { usePrintHost } from "../visits/PrintDocuments.tsx";
import type { QueueEntry } from "./queue-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
const AR = translatorFor("ar");
const FULL_DATE: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long", year: "numeric" };

export function DayListSheet({ authFetch, entries, doctorName, doctorLabel, now, onDone }: {
  authFetch: AuthFetch;
  entries: QueueEntry[];
  doctorName: (doctorId: string) => string;
  doctorLabel: string | null;
  now: Date;
  onDone: () => void;
}) {
  const [clinic, setClinic] = useState<ClinicIdentity | null>(null);
  const [logo, setLogo] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const host = usePrintHost();
  const printed = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    void (async () => {
      const identity = await loadClinicIdentity(authFetch).catch(() => null);
      const url = identity?.hasLogo === true ? await loadLogo(authFetch).catch(() => null) : null;
      objectUrl = url;
      if (cancelled) return;
      setClinic(identity);
      setLogo(url);
      setReady(true);
    })();
    return () => {
      cancelled = true;
      if (objectUrl !== null) URL.revokeObjectURL(objectUrl);
    };
  }, [authFetch]);

  useEffect(() => {
    if (!ready || host === null || printed.current) return;
    printed.current = true;
    requestAnimationFrame(() => requestAnimationFrame(() => { window.print(); onDone(); }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, host]);

  if (host === null) return null;
  const rows = [...entries].sort((a, b) => a.scheduledStart.localeCompare(b.scheduledStart));

  return createPortal(
    <>
      <style>{PRINT_STYLESHEET}</style>
      <article className="print-sheet mb-8 bg-white p-6 text-black" dir="rtl" lang="ar" data-testid="day-list-sheet">
        <Letterhead clinic={clinic} logo={logo} />
        <h2 className="mt-4 text-center text-base font-bold">{AR("dayList.title")}</h2>
        <p className="numeric mt-1 text-center text-sm" data-testid="day-list-heading">
          {formatDate(clinicDate(now), "ar", FULL_DATE)} · {doctorLabel ?? AR("dayList.allDoctors")} · {AR("dayList.printedAt").replace("{time}", formatTime(now, "ar"))}
        </p>
        <table className="mt-4 w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-neutral-500 text-xs text-neutral-600">
              <th className="py-1 text-start">#</th>
              <th className="py-1 text-start">{AR("dayList.time")}</th>
              <th className="py-1 text-start">{AR("dayList.patient")}</th>
              <th className="py-1 text-start">{AR("dayList.doctor")}</th>
              <th className="py-1 text-start">{AR("dayList.status")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((entry, index) => (
              <tr key={entry.appointmentId} className="border-b border-neutral-300" data-testid="day-list-row">
                <td className="numeric py-1">{index + 1}</td>
                <td className="numeric py-1">{formatTime(entry.scheduledStart, "ar")}{entry.isWalkIn ? ` (${AR("dayList.walkIn")})` : ""}</td>
                <td className="py-1" dir="auto">{entry.patientName ?? "—"}</td>
                <td className="py-1" dir="auto">{doctorName(entry.doctorId)}</td>
                <td className="py-1">{AR(`appointment.status.${entry.status}` as TranslationKey)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="numeric mt-2 text-xs" data-testid="day-list-count">{AR("dayList.count").replace("{count}", String(rows.length))}</p>
        <PrintFooter clinic={clinic} />
      </article>
    </>,
    host,
  );
}

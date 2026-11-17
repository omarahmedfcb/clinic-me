// CHARTS-DESIGN §11.0, ruled 2026-11-17: the specialty records in the patient header. The doctor's own specialty's record is a button; every
// other record sits under «سجلات أخرى». Clinical content, so shown only to a caller holding visits.readContent; never to reception.
import { useEffect, useRef, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { useOptionalSession } from "../auth/session.tsx";
import { ownDoctorId } from "../auth/own-doctor.ts";
import { loadDoctors } from "../doctors/doctors-api.ts";
import type { VisitVitals } from "../pregnancy/AntenatalRow.tsx";
import { PregnancyButton } from "../pregnancy/PregnancyButton.tsx";
import { VaccinationsButton } from "../vaccinations/VaccinationsButton.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
export const RECORDS = [{ key: "pregnancy", specialty: "OBGYN" }, { key: "vaccinations", specialty: "PAEDIATRICS" }] as const;
type RecordKey = (typeof RECORDS)[number]["key"];

export function splitRecords(specialties: readonly string[]): { own: RecordKey[]; other: RecordKey[] } {
  const own = RECORDS.filter((record) => specialties.includes(record.specialty)).map((record) => record.key);
  return { own, other: RECORDS.map((record) => record.key).filter((key) => !own.includes(key)) };
}

export function RecordsMenu({ authFetch, patientId, appointmentId, vitals, onVitals }: {
  authFetch: AuthFetch; patientId?: string; appointmentId?: string; vitals?: VisitVitals; onVitals?: (next: VisitVitals) => void;
}) {
  const { t } = useLocale();
  const me = useOptionalSession()?.me;
  const [specialties, setSpecialties] = useState<string[] | null>(null);
  const [menu, setMenu] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const clinical = me?.permissions["visits.readContent"] === "full";

  useEffect(() => {
    if (!clinical || me === undefined) return;
    let cancelled = false;
    void loadDoctors(authFetch).then(
      (doctors) => { if (!cancelled) setSpecialties(doctors.find((doctor) => doctor.id === ownDoctorId(me, doctors))?.specialties ?? []); },
      () => { if (!cancelled) setSpecialties([]); },
    );
    return () => { cancelled = true; };
  }, [authFetch, me, clinical]);

  useEffect(() => {
    if (!menu) return;
    const close = (event: MouseEvent) => { if (panel.current !== null && !panel.current.contains(event.target as Node)) setMenu(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menu]);

  if (!clinical || specialties === null) return null;
  const { own, other } = splitRecords(specialties);
  const button = (key: RecordKey, asMenuItem: boolean) => key === "pregnancy"
    ? <PregnancyButton key={key} authFetch={authFetch} patientId={patientId} appointmentId={appointmentId} vitals={vitals} onVitals={onVitals} asMenuItem={asMenuItem} testId={`record-${key}`} />
    : <VaccinationsButton key={key} authFetch={authFetch} patientId={patientId} appointmentId={appointmentId} canWrite printButton={!asMenuItem} asMenuItem={asMenuItem} testId={`record-${key}`} />;

  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="records-menu">
      {own.map((key) => button(key, false))}
      {other.length > 0 && (
        <div className="relative" ref={panel}>
          <Button size="sm" variant="ghost" aria-expanded={menu} data-testid="records-other" onClick={() => setMenu(!menu)}>{t("records.other")}</Button>
          <div hidden={!menu} className="absolute inset-e-0 top-full z-20 mt-1 grid min-w-48 gap-1 rounded-xl border border-border bg-surface p-2 shadow-lg" data-testid="records-other-list">
            {other.map((key) => button(key, true))}
          </div>
        </div>
      )}
    </div>
  );
}

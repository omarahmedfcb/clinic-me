// CHARTS-DESIGN §11.0, ruled 2026-11-18: the patient header shows one button per record whose specialty is assigned to the signed-in doctor,
// for any patient; nothing else, no «other records». A caller without clinical read sees none and asks for nothing.
import { useEffect, useState } from "react";
import { useOptionalSession } from "../auth/session.tsx";
import { ownDoctorId } from "../auth/own-doctor.ts";
import { loadDoctors } from "../doctors/doctors-api.ts";
import { EyesButton } from "../eyes/EyesButton.tsx";
import { NutritionButton } from "../nutrition/NutritionButton.tsx";
import { HearingButton } from "../hearing/HearingButton.tsx";
import type { VisitVitals } from "../pregnancy/AntenatalRow.tsx";
import { PregnancyButton } from "../pregnancy/PregnancyButton.tsx";
import { VaccinationsButton } from "../vaccinations/VaccinationsButton.tsx";
import { shownRecords, type RecordKey } from "./record-rules.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function RecordsMenu({ authFetch, patientId, appointmentId, vitals, onVitals }: {
  authFetch: AuthFetch; patientId: string; appointmentId?: string; vitals?: VisitVitals; onVitals?: (next: VisitVitals) => void;
}) {
  const me = useOptionalSession()?.me;
  const [shown, setShown] = useState<RecordKey[]>([]);
  const clinical = me?.permissions["visits.readContent"] === "full";

  useEffect(() => {
    if (!clinical || me === undefined) return;
    let cancelled = false;
    void (async () => {
      const doctors = await loadDoctors(authFetch).catch(() => []);
      if (!cancelled) setShown(shownRecords(doctors.find((doctor) => doctor.id === ownDoctorId(me, doctors))?.specialties ?? []));
    })();
    return () => { cancelled = true; };
  }, [authFetch, me, clinical]);

  if (!clinical || shown.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="records-menu">
      {shown.map((key) => key === "pregnancy"
        ? <PregnancyButton key={key} authFetch={authFetch} patientId={patientId} appointmentId={appointmentId} vitals={vitals} onVitals={onVitals} testId={`record-${key}`} />
        : key === "eyes"
          ? <EyesButton key={key} authFetch={authFetch} patientId={patientId} appointmentId={appointmentId} testId={`record-${key}`} />
          : key === "nutrition"
            ? <NutritionButton key={key} authFetch={authFetch} patientId={patientId} appointmentId={appointmentId} testId={`record-${key}`} />
            : key === "hearing"
              ? <HearingButton key={key} authFetch={authFetch} patientId={patientId} appointmentId={appointmentId} testId={`record-${key}`} />
            : <VaccinationsButton key={key} authFetch={authFetch} patientId={patientId} appointmentId={appointmentId} canWrite printButton testId={`record-${key}`} />)}
    </div>
  );
}

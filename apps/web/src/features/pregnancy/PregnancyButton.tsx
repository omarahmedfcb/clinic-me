// CHARTS-DESIGN §11: the pregnancy record's button and drawer, as the vaccination record's. Opened from a visit it carries that visit, so
// today's row can be added and its weight and BP edited through the visit screen's vitals; the drawer prints the antenatal card.
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Drawer } from "../../design-system/overlays.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { loadPatient } from "../patients/patients-api.ts";
import { loadPatientHeader } from "../visits/draft-api.ts";
import { AntenatalCard } from "./AntenatalCard.tsx";
import type { VisitVitals } from "./AntenatalRow.tsx";
import { loadPregnancy, type PregnancyRecord as Record_ } from "./pregnancy-api.ts";
import { PregnancyRecord } from "./PregnancyRecord.tsx";
import { SendSheetButton } from "../sheets/SendSheetButton.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

async function patientOf(authFetch: AuthFetch, patientId?: string, appointmentId?: string): Promise<{ id: string; name: string } | null> {
  if (patientId !== undefined) {
    const patient = await loadPatient(authFetch, patientId).catch(() => null);
    return { id: patientId, name: patient?.fullNameAr ?? patient?.fullNameEn ?? "" };
  }
  const header = appointmentId === undefined ? null : await loadPatientHeader(authFetch, appointmentId);
  return header === null ? null : { id: header.patientId, name: header.fullNameAr };
}

export function PregnancyButton({ authFetch, patientId, appointmentId, vitals, onVitals, testId = "pregnancy" }: {
  authFetch: AuthFetch; patientId?: string; appointmentId?: string; vitals?: VisitVitals; onVitals?: (next: VisitVitals) => void; testId?: string;
}) {
  const { t } = useLocale();
  const [patient, setPatient] = useState<{ id: string; name: string } | null>(null);
  const [record, setRecord] = useState<Record_ | null>(null);
  const [open, setOpen] = useState(false);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void patientOf(authFetch, patientId, appointmentId).then((found) => { if (!cancelled) setPatient(found); });
    return () => { cancelled = true; };
  }, [authFetch, patientId, appointmentId]);

  const reload = useCallback(async () => {
    if (patient !== null) setRecord(await loadPregnancy(authFetch, patient.id, appointmentId));
  }, [authFetch, patient, appointmentId]);
  useEffect(() => { if (open) void reload(); }, [open, reload]);

  if (patient === null) return null;
  const empty = record === null || record.episodes.length === 0;
  return (
    <>
      <Button size="sm" variant="secondary" data-testid={`${testId}-open`} onClick={() => setOpen(true)}>{t("records.pregnancy")}</Button>
      <Drawer open={open} onOpenChange={setOpen} title={t("pregnancy.title")}
        actions={<>
          <Button size="sm" variant="ghost" disabled={empty} data-testid={`${testId}-print`} onClick={() => setPrinting(true)}>{t("pregnancy.print")}</Button>
          {appointmentId !== undefined && <SendSheetButton authFetch={authFetch} appointmentId={appointmentId} kind="ANTENATAL" disabled={empty} />}
        </>}>
        {record !== null && <PregnancyRecord authFetch={authFetch} record={record} readOnly={false} vitals={vitals} onVitals={onVitals} onRecord={setRecord} />}
      </Drawer>
      {printing && record !== null && <AntenatalCard authFetch={authFetch} record={record} patientName={patient.name} onClose={() => setPrinting(false)} />}
    </>
  );
}

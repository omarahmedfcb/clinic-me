// CHARTS-DESIGN §5.1, 5.4 (V): the "Vaccinations" button, on the paediatric section, the doctor's patient record and reception's patient
// page. It shows the overdue count and opens the record, whose header prints the report; the caller says whether it may write (doctors).
import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Drawer } from "../../design-system/overlays.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { loadPatient } from "../patients/patients-api.ts";
import { loadPatientHeader } from "../visits/draft-api.ts";
import { loadVaccinations, type VaccinationRecord as Record_ } from "./vaccinations-api.ts";
import { VaccinationRecord } from "./VaccinationRecord.tsx";
import { VaccinationSheet, type Child } from "./VaccinationSheet.tsx";
import { SendSheetButton } from "../sheets/SendSheetButton.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

async function loadChild(authFetch: AuthFetch, patientId?: string, appointmentId?: string): Promise<{ id: string; child: Child } | null> {
  if (patientId !== undefined) {
    const patient = await loadPatient(authFetch, patientId).catch(() => null);
    return { id: patientId, child: { nameAr: patient?.fullNameAr ?? "", nameEn: patient?.fullNameEn ?? null } };
  }
  const header = appointmentId === undefined ? null : await loadPatientHeader(authFetch, appointmentId);
  return header === null ? null : { id: header.patientId, child: { nameAr: header.fullNameAr, nameEn: header.fullNameEn } };
}

export function VaccinationsButton({ authFetch, patientId, appointmentId, canWrite, printButton = false, testId = "vaccinations" }: {
  authFetch: AuthFetch; patientId?: string; appointmentId?: string; canWrite: boolean; printButton?: boolean; testId?: string;
}) {
  const { t } = useLocale();
  const [record, setRecord] = useState<Record_ | null>(null);
  const [child, setChild] = useState<Child | null>(null);
  const [open, setOpen] = useState(false);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const found = await loadChild(authFetch, patientId, appointmentId);
      if (found === null) return;
      const loaded = await loadVaccinations(authFetch, found.id);
      if (!cancelled) { setRecord(loaded); setChild(found.child); }
    })();
    return () => { cancelled = true; };
  }, [authFetch, patientId, appointmentId]);

  if (record === null) return null;
  const print = (id: string) => (
    <>
      <Button size="sm" variant="ghost" data-testid={id} onClick={() => setPrinting(true)}>{t("vaccinations.print")}</Button>
      {appointmentId !== undefined && id.endsWith("drawer-print") && (
        <SendSheetButton authFetch={authFetch} appointmentId={appointmentId} kind="VACCINATIONS" disabled={!(record.rows ?? []).some((row) => row.current !== null)} />
      )}
    </>
  );
  return (
    <>
      <Button size="sm" variant="secondary" data-testid={`${testId}-open`} onClick={() => setOpen(true)}>
        {t("vaccinations.title")}
        {record.overdueCount > 0 && (
          <span className="ms-2 rounded-full bg-danger px-2 text-xs text-surface" data-testid={`${testId}-overdue-badge`}>{record.overdueCount}</span>
        )}
      </Button>
      {printButton && print(`${testId}-print`)}
      <Drawer open={open} onOpenChange={setOpen} title={t("vaccinations.title")} actions={print(`${testId}-drawer-print`)}>
        <VaccinationRecord authFetch={authFetch} record={record} readOnly={!canWrite} onRecord={setRecord} />
      </Drawer>
      {printing && <VaccinationSheet authFetch={authFetch} record={record} child={child} onClose={() => setPrinting(false)} />}
    </>
  );
}

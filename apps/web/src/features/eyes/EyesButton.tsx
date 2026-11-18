// CHARTS-DESIGN §12: the eye record's button and drawer, as the other records'. Opened from a visit it carries that visit, so today's
// examination can be added; the drawer prints the latest spectacle prescription, and nothing when there is none.
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Drawer } from "../../design-system/overlays.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../../i18n/refusals.ts";
import { loadPatient } from "../patients/patients-api.ts";
import { loadPatientHeader } from "../visits/draft-api.ts";
import { EyeRow } from "./EyeRow.tsx";
import { loadEyes, saveEyes, type EyeInput, type EyeRecord as Record_ } from "./eyes-api.ts";
import { latestRx, SpectacleSheet } from "./SpectacleSheet.tsx";
import { SendSheetButton } from "../sheets/SendSheetButton.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function EyeRecord({ authFetch, record, readOnly, onRecord }: { authFetch: AuthFetch; record: Record_; readOnly: boolean; onRecord: (next: Record_) => void }) {
  const { t } = useLocale();
  const [expanded, setExpanded] = useState<string | null>(null);
  const visit = record.currentVisit;
  const save = async (input: Omit<EyeInput, "appointmentId">) => {
    const result = await saveEyes(authFetch, record.patientId, { ...input, ...(input.visitId === undefined && visit !== null ? { appointmentId: visit.appointmentId } : {}) });
    if (!result.ok) {
      const fields = result.code === "FIELD_OUT_OF_RANGE" && Array.isArray(result.params?.["fields"]) ? (result.params["fields"] as string[]) : [];
      return { message: fields.length > 0 ? null : refusalText(result, t), fields };
    }
    onRecord(result.record);
    return null;
  };
  const toggle = (key: string) => setExpanded((current) => (current === key ? null : key));
  const today = visit === null ? undefined : record.rows.find((row) => row.visitId === visit.visitId);
  return (
    <div className="grid gap-2" data-testid="eye-record">
      {record.rows.length === 0 && <p className="text-sm text-ink-muted" data-testid="eyes-none">{t("eyes.none")}</p>}
      <ul className="grid gap-1.5">
        {!readOnly && visit !== null && today === undefined && (
          <EyeRow row={null} date={visit.date} expanded={expanded === "new"} readOnly={false} onToggle={() => toggle("new")} onSave={save} />
        )}
        {record.rows.map((row) => (
          <EyeRow key={`${row.visitId}-${row.trail.length}`} row={row} date={row.date} expanded={expanded === row.visitId} readOnly={readOnly} onToggle={() => toggle(row.visitId)} onSave={save} />
        ))}
      </ul>
      {!readOnly && visit === null && <p className="text-xs text-ink-muted">{t("eyes.addFromVisit")}</p>}
    </div>
  );
}

export function EyesButton({ authFetch, patientId, appointmentId, testId = "eyes" }: {
  authFetch: AuthFetch; patientId?: string; appointmentId?: string; testId?: string;
}) {
  const { t } = useLocale();
  const [patient, setPatient] = useState<{ id: string; name: string } | null>(null);
  const [record, setRecord] = useState<Record_ | null>(null);
  const [open, setOpen] = useState(false);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (patientId !== undefined) {
        const found = await loadPatient(authFetch, patientId).catch(() => null);
        if (!cancelled) setPatient({ id: patientId, name: found?.fullNameAr ?? found?.fullNameEn ?? "" });
        return;
      }
      const header = appointmentId === undefined ? null : await loadPatientHeader(authFetch, appointmentId);
      if (!cancelled && header !== null) setPatient({ id: header.patientId, name: header.fullNameAr });
    })();
    return () => { cancelled = true; };
  }, [authFetch, patientId, appointmentId]);

  const reload = useCallback(async () => { if (patient !== null) setRecord(await loadEyes(authFetch, patient.id, appointmentId)); }, [authFetch, patient, appointmentId]);
  useEffect(() => { if (open) void reload(); }, [open, reload]);

  if (patient === null) return null;
  return (
    <>
      <Button size="sm" variant="secondary" data-testid={`${testId}-open`} onClick={() => setOpen(true)}>{t("records.eyes")}</Button>
      <Drawer open={open} onOpenChange={setOpen} title={t("eyes.title")}
        actions={<>
          <Button size="sm" variant="ghost" disabled={record === null || latestRx(record) === undefined} data-testid={`${testId}-print`} onClick={() => setPrinting(true)}>{t("eyes.print")}</Button>
          {appointmentId !== undefined && <SendSheetButton authFetch={authFetch} appointmentId={appointmentId} kind="SPECTACLES" disabled={record === null || latestRx(record) === undefined} />}
        </>}>
        {record !== null && <EyeRecord authFetch={authFetch} record={record} readOnly={false} onRecord={setRecord} />}
      </Drawer>
      {printing && record !== null && <SpectacleSheet authFetch={authFetch} record={record} patientName={patient.name} onClose={() => setPrinting(false)} />}
    </>
  );
}

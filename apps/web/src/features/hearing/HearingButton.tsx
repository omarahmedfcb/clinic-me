// CHARTS-DESIGN §14 (R4): the hearing record's button and drawer, as the other records'. Opened from a visit it carries that visit, so
// today's audiogram is recorded there, the chart redrawn from the grid as it is typed; the drawer prints and sends the latest one.
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { Drawer } from "../../design-system/overlays.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../../i18n/refusals.ts";
import { loadPatient } from "../patients/patients-api.ts";
import { SendSheetButton } from "../sheets/SendSheetButton.tsx";
import { loadPatientHeader } from "../visits/draft-api.ts";
import { Audiogram } from "./Audiogram.tsx";
import { loadHearing, saveHearing, type HearingRecord as Record_ } from "./hearing-api.ts";
import { EMPTY_AUDIOGRAM, isEmptyAudiogram, pta, ptaText } from "./hearing-rules.ts";
import { HearingGrid, audiogramOf, formOf } from "./HearingGrid.tsx";
import { HearingSheet } from "./HearingSheet.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function HearingRecord({ authFetch, record, onRecord }: { authFetch: AuthFetch; record: Record_; onRecord: (next: Record_) => void }) {
  const { t } = useLocale();
  const visit = record.currentVisit;
  const today = visit === null ? undefined : record.rows.find((row) => row.visitId === visit.visitId);
  const [form, setForm] = useState(formOf(today?.current.audiogram ?? EMPTY_AUDIOGRAM));
  const [reason, setReason] = useState("");
  const [invalid, setInvalid] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const live = audiogramOf(form);
  const shown = visit !== null ? live : record.rows[0]?.current.audiogram ?? EMPTY_AUDIOGRAM;

  const save = async () => {
    const result = await saveHearing(authFetch, record.patientId, { appointmentId: visit!.appointmentId, audiogram: live, ...(today === undefined ? {} : { reason }) });
    if (!result.ok) {
      const fields = result.code === "FIELD_OUT_OF_RANGE" && Array.isArray(result.params["fields"]) ? (result.params["fields"] as string[]) : [];
      setInvalid(fields);
      setError(fields.length > 0 ? t("hearing.range") : refusalText(result, t));
      return;
    }
    setInvalid([]); setError(null); setReason(""); onRecord(result.record);
  };

  return (
    <div className="grid gap-4" data-testid="hearing-record">
      <ul className="grid gap-1 text-sm" data-testid="hearing-rows">
        {record.rows.length === 0 && <li className="text-ink-muted">{t("hearing.none")}</li>}
        {record.rows.map((row) => (
          <li key={row.visitId} className="flex flex-wrap gap-3" dir="auto" data-testid={`hearing-row-${row.visitId}`}>
            <span className="font-medium">{row.date}</span>
            <span dir="ltr">{ptaText("Right PTA", row.current.ptaRight)}</span>
            <span dir="ltr">{ptaText("Left PTA", row.current.ptaLeft)}</span>
          </li>
        ))}
      </ul>
      <div className="grid gap-3 lg:grid-cols-[minmax(0,480px)_1fr]">
        <div style={{ maxWidth: visit !== null ? 480 : 360 }}><Audiogram value={shown} style={{ width: "100%" }} /></div>
        {visit !== null && (
          <div className="grid gap-2">
            <HearingGrid form={form} disabled={false} invalid={invalid} onChange={setForm} />
            <div className="text-xs" dir="ltr" lang="en" data-testid="hearing-pta">
              <p>{ptaText("Right PTA (WHO, 4 frequencies)", pta(live.right))}</p>
              <p>{ptaText("Left PTA (WHO, 4 frequencies)", pta(live.left))}</p>
            </div>
            {today !== undefined && <TextInput label={t("hearing.reason")} value={reason} data-testid="hearing-reason" onChange={(event) => setReason(event.target.value)} />}
            {error !== null && <p role="alert" className="text-sm text-danger" data-testid="hearing-error">{error}</p>}
            <div><Button size="sm" disabled={today !== undefined && reason.trim() === ""} data-testid="hearing-save" onClick={() => void save()}>{t("hearing.save")}</Button></div>
          </div>
        )}
      </div>
    </div>
  );
}

export function HearingButton({ authFetch, patientId, appointmentId, testId = "hearing" }: { authFetch: AuthFetch; patientId?: string; appointmentId?: string; testId?: string }) {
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

  const reload = useCallback(async () => { if (patient !== null) setRecord(await loadHearing(authFetch, patient.id, appointmentId)); }, [authFetch, patient, appointmentId]);
  useEffect(() => { if (open) void reload(); }, [open, reload]);

  if (patient === null) return null;
  const latest = record?.rows.find((row) => !isEmptyAudiogram(row.current.audiogram)) ?? null;
  return (
    <>
      <Button size="sm" variant="secondary" data-testid={`${testId}-open`} onClick={() => setOpen(true)}>{t("records.hearing")}</Button>
      <Drawer open={open} onOpenChange={setOpen} title={t("hearing.title")}
        actions={<>
          <Button size="sm" variant="ghost" disabled={latest === null} data-testid={`${testId}-print`} onClick={() => setPrinting(true)}>{t("hearing.print")}</Button>
          {appointmentId !== undefined && <SendSheetButton authFetch={authFetch} appointmentId={appointmentId} kind="HEARING" disabled={latest === null} />}
        </>}>
        {record !== null && <HearingRecord key={record.rows.length} authFetch={authFetch} record={record} onRecord={setRecord} />}
      </Drawer>
      {printing && <HearingSheet authFetch={authFetch} row={latest} patientName={patient.name} onClose={() => setPrinting(false)} />}
    </>
  );
}

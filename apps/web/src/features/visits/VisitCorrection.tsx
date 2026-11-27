// F4's correction screen (ruled 2026-11-10): on the doctor's own completed visit, within the amendment rule, the visit's text
// and its specialty sections corrected in one save with a required reason. Outside the rule it offers nothing and says why.
import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Textarea, TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { refusalText } from "../../i18n/refusals.ts";
import type { TranslationKey } from "../../i18n/strings.ts";
import { fieldLabel, sectionTitle } from "./section-labels.ts";
import { chartValues, isChart, valuesToSave, type SectionValue, type VisitSection } from "./sections-api.ts";
import { Odontogram } from "./odontogram/Odontogram.tsx";
import { asOdontogram } from "./odontogram/odontogram-model.ts";
import { asText, asValue, FieldInput } from "./SpecialtySections.tsx";
import type { Vitals } from "../../domain/vitals.ts";
import { VitalsSection } from "./VitalsSection.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
const TEXT_FIELDS = ["complaint", "medicalHistory", "examination", "diagnosis", "treatmentPlan", "doctorNotes"] as const;
type TextField = (typeof TEXT_FIELDS)[number];
const LABEL: Record<TextField, TranslationKey> = {
  complaint: "visit.complaint", medicalHistory: "visit.medicalHistory", examination: "visit.examination",
  diagnosis: "detail.diagnosis", treatmentPlan: "visit.treatmentPlan", doctorNotes: "visit.doctorNotes",
};
const sameVitals = (a: Vitals, b: Vitals) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

export function VisitCorrection({ authFetch, appointmentId, visitId, text, vitals = null, sections, onSaved }: {
  authFetch: AuthFetch; appointmentId: string; visitId: string; text: Record<TextField, string | null>; vitals?: Vitals | null; sections: VisitSection[]; onSaved: () => void;
}) {
  const [vitalsDraft, setVitalsDraft] = useState<Vitals>(vitals ?? {});
  const speech = useLocale();
  const { t } = speech;
  const [status, setStatus] = useState<{ allowed: boolean; closed: string | null } | null>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Record<TextField, string>>(() => Object.fromEntries(TEXT_FIELDS.map((f) => [f, text[f] ?? ""])) as Record<TextField, string>);
  const [values, setValues] = useState<Record<string, Record<string, string>>>({});
  const [charts, setCharts] = useState<Record<string, Record<string, SectionValue>>>({});
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void authFetch(`/api/appointments/${appointmentId}/visit/${visitId}/correction`).then(async (response) => {
      if (cancelled) return;
      setStatus(response.ok ? ((await response.json()) as { allowed: boolean; closed: string | null }) : { allowed: false, closed: null });
    });
    return () => { cancelled = true; };
  }, [authFetch, appointmentId, visitId]);

  function start(): void {
    setDraft(Object.fromEntries(TEXT_FIELDS.map((f) => [f, text[f] ?? ""])) as Record<TextField, string>);
    setValues(Object.fromEntries(sections.map((s) => [s.code, Object.fromEntries(s.fields.map((f) => [f.key, asText(s.values[f.key])]))])));
    setCharts(Object.fromEntries(sections.map((s) => [s.code, chartValues(s)])));
    setVitalsDraft(vitals ?? {});
    setReason("");
    setError(null);
    setOpen(true);
  }

  async function save(): Promise<void> {
    setBusy(true);
    setError(null);
    const changes = Object.fromEntries(TEXT_FIELDS.filter((f) => draft[f] !== (text[f] ?? "")).map((f) => [f, draft[f]]));
    const sectionValues = Object.fromEntries(sections.map((s) => [s.code, valuesToSave(s.fields, charts[s.code] ?? {}, (f) => asValue(f, values[s.code]?.[f.key] ?? ""))]));
    const response = await authFetch(`/api/appointments/${appointmentId}/visit/${visitId}/correction`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason, changes, sections: sectionValues, ...(sameVitals(vitalsDraft, vitals ?? {}) ? {} : { vitals: vitalsDraft }) }) });
    setBusy(false);
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { code?: string; params?: Record<string, unknown> } | null;
      return setError(refusalText({ code: body?.code ?? "INTERNAL", params: body?.params ?? {} }, t));
    }
    setOpen(false);
    onSaved();
  }

  if (status === null) return null;
  if (!status.allowed) {
    return status.closed === null ? null : (
      <p className="rounded-lg bg-surface-sunken px-3 py-2 text-xs text-ink-muted" data-testid="correction-closed">{t(`correction.closed.${status.closed}` as TranslationKey)}</p>
    );
  }
  if (!open) return <Button size="sm" variant="secondary" data-testid="correction-open" onClick={start}>{t("correction.open")}</Button>;

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border p-4" data-testid="correction-form">
      <h5 className="text-sm font-semibold text-ink">{t("correction.title")}</h5>
      {TEXT_FIELDS.map((field) => (
        <Textarea key={field} label={t(LABEL[field])} rows={2} value={draft[field]} data-testid={`correction-${field}`} onChange={(e) => setDraft({ ...draft, [field]: e.target.value })} />
      ))}
      <div data-testid="correction-vitals"><VitalsSection vitals={vitalsDraft} previous={{}} patientDateOfBirth={null} onChange={setVitalsDraft} sectionId="correction-vitals" defaultOpen /></div>
      {sections.map((section) => (
        <div key={section.id} className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-2" data-testid={`correction-section-${section.code}`}>
          <p className="text-sm font-semibold sm:col-span-2">{sectionTitle(section.code, t)}</p>
          {section.fields.filter((field) => field.component === "odontogram").map((field) => (
            <div key={field.key} className="sm:col-span-2">
              <p className="mb-1 text-sm font-medium">{fieldLabel(field, speech)}</p>
              <Odontogram value={asOdontogram(charts[section.code]?.[field.key])} testId={`correction-chart-${field.key}`} speech={speech}
                onChange={(next) => setCharts({ ...charts, [section.code]: { ...charts[section.code], [field.key]: next as unknown as SectionValue } })} />
            </div>
          ))}
          {section.fields.filter((field) => !isChart(field)).map((field) => (
            <FieldInput key={field.key} field={field} disabled={false} value={values[section.code]?.[field.key] ?? ""}
              onChange={(next) => setValues({ ...values, [section.code]: { ...values[section.code], [field.key]: next } })} />
          ))}
        </div>
      ))}
      <TextInput label={t("correction.reason")} hint={t("correction.reasonHint")} required value={reason} data-testid="correction-reason" onChange={(e) => setReason(e.target.value)} />
      {error !== null && <p role="alert" className="text-sm text-danger" data-testid="correction-error">{error}</p>}
      <div className="flex gap-2">
        <Button loading={busy} disabled={reason.trim() === ""} data-testid="correction-save" onClick={() => void save()}>{t("correction.save")}</Button>
        <Button variant="secondary" onClick={() => setOpen(false)}>{t("correction.cancel")}</Button>
      </div>
    </section>
  );
}

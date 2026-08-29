import { useCallback, useEffect, useState } from "react";
import { EmptyState } from "../../design-system/display.tsx";
import { Select } from "../../design-system/fields.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { useSession } from "../auth/session.tsx";
import { ExceptionList } from "./ExceptionList.tsx";
import { WeeklyTemplates } from "./WeeklyTemplates.tsx";
import {
  addException,
  loadDoctors,
  loadSchedule,
  removeException,
  saveTemplates,
  type DoctorSummary,
  type ScheduleException,
  type ScheduleTemplate,
} from "./schedules-api.ts";

/**
 * Checkpoint 4, screen one: the schedule editor.
 *
 * ## Why the doctor list drives everything
 *
 * A DOCTOR sees only their own schedule — the API answers 404 for a colleague's, deliberately
 * indistinguishable from a doctor who does not exist (PHASE-1's `own`-scoping rule). So the picker
 * lists every doctor the clinic has, and a doctor selecting a colleague gets an empty schedule and
 * a read-only editor rather than an error. That is the honest rendering of what the server says:
 * it will not confirm the colleague's schedule exists.
 *
 * ## The working copy
 *
 * Templates are edited locally and PUT as a whole set, because overlap is a property of the set
 * (Q6). Nothing is saved until the button is pressed, and the server is still the arbiter — its
 * 400 names the two templates that overlap, and that message is shown verbatim.
 *
 * Exceptions are the opposite: each is created or deleted immediately, because there is no set-wide
 * rule to validate and holding them locally would only invent a way to lose them.
 */
export function SchedulesPage() {
  const { t } = useLocale();
  const { authFetch, me } = useSession();

  const [doctors, setDoctors] = useState<DoctorSummary[] | null>(null);
  const [doctorId, setDoctorId] = useState<string | null>(null);
  const [templates, setTemplates] = useState<ScheduleTemplate[]>([]);
  const [exceptions, setExceptions] = useState<ScheduleException[]>([]);

  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [exceptionBusy, setExceptionBusy] = useState(false);
  const [exceptionError, setExceptionError] = useState<string | null>(null);
  /** Set when the server would not show this doctor's schedule — a colleague, for a DOCTOR. */
  const [readOnly, setReadOnly] = useState(false);

  // Owner and admin hold `full`; a doctor holds `own` and cannot create a clinic-wide exception.
  const canManageClinicWide = me.permissions["doctorSchedules.manage"] === "full";

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const list = await loadDoctors(authFetch);
        if (cancelled) return;
        setDoctors(list);
        setDoctorId((current) => current ?? list[0]?.id ?? null);
      } catch {
        if (!cancelled) setLoadFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authFetch]);

  const refresh = useCallback(
    async (id: string): Promise<void> => {
      setSaveError(null);
      setExceptionError(null);
      try {
        const schedule = await loadSchedule(authFetch, id);
        setTemplates(schedule.templates);
        setExceptions(schedule.exceptions);
        setReadOnly(false);
      } catch {
        // A 404 here is the `own` rule, not a fault: this doctor may not see that schedule, and
        // the server will not say whether it exists. Empty and read-only is the truthful render.
        setTemplates([]);
        setExceptions([]);
        setReadOnly(true);
      }
    },
    [authFetch],
  );

  useEffect(() => {
    if (doctorId === null) return;
    void refresh(doctorId);
  }, [doctorId, refresh]);

  async function onSave(): Promise<void> {
    if (doctorId === null) return;
    setSaving(true);
    setSaveError(null);
    const result = await saveTemplates(authFetch, doctorId, templates);
    if (!result.ok) setSaveError(result.message);
    else await refresh(doctorId);
    setSaving(false);
  }

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner size="lg" />
      </div>
    );
  }

  if (loadFailed) {
    return <EmptyState title={t("schedules.loadFailed")} message={t("schedules.loadFailed")} />;
  }

  if (doctors === null || doctors.length === 0) {
    return <EmptyState title={t("schedules.noDoctors.title")} message={t("schedules.noDoctors.body")} />;
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-lg font-semibold">{t("schedules.title")}</h1>
        <p className="text-sm text-ink-muted">{t("schedules.subtitle")}</p>
      </div>

      <div className="w-72">
        <Select
          label={t("schedules.doctor.label")}
          value={doctorId ?? ""}
          onChange={(event) => setDoctorId(event.target.value)}
          options={doctors.map((doctor) => ({
            value: doctor.id,
            label: `${doctor.title} ${doctor.fullName} — ${doctor.specialty}`,
          }))}
        />
      </div>

      <WeeklyTemplates
        templates={templates}
        onChange={setTemplates}
        saving={saving}
        error={saveError}
        onSave={() => void onSave()}
        readOnly={readOnly}
      />

      {!readOnly && (
        <ExceptionList
          exceptions={exceptions}
          canManageClinicWide={canManageClinicWide}
          busy={exceptionBusy}
          error={exceptionError}
          onAdd={async (input) => {
            if (doctorId === null) return;
            setExceptionBusy(true);
            setExceptionError(null);
            const result = await addException(authFetch, doctorId, input);
            if (!result.ok) setExceptionError(result.message);
            else await refresh(doctorId);
            setExceptionBusy(false);
          }}
          onRemove={async (exceptionId) => {
            if (doctorId === null) return;
            setExceptionBusy(true);
            setExceptionError(null);
            const ok = await removeException(authFetch, doctorId, exceptionId);
            if (!ok) setExceptionError(t("schedules.exceptions.removeFailed"));
            else await refresh(doctorId);
            setExceptionBusy(false);
          }}
        />
      )}
    </div>
  );
}

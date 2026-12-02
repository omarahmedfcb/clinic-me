// The schedule settings (SCHEDULE-DESIGN, restructured 2026-11-26): «حجز إجازة» first and always open, then five folding sections
// remembered per viewer as the visit's are: the doctor's hours, rest days, exceptional times, daily caps, and the unavailable times.
import { useState } from "react";
import { CalendarCog, CalendarX, Printer, Stethoscope } from "lucide-react";
import { ActionBar } from "../../design-system/ActionBar.tsx";
import { Button } from "../../design-system/Button.tsx";
import { Card, EmptyState } from "../../design-system/display.tsx";
import { PageHeader } from "../../design-system/PageHeader.tsx";
import { Select } from "../../design-system/fields.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../i18n/strings.ts";
import { useSession } from "../auth/session.tsx";
import { isDoctorRole } from "../auth/own-doctor.ts";
import { SectionMemory } from "../visits/CollapsibleSection.tsx";
import { downloadCsv, downloadFile } from "./download.ts";
import { scheduleToCsv } from "./export-spreadsheet.ts";
import { ExceptionList } from "./ExceptionList.tsx";
import { DoctorHoursSection } from "./DoctorHoursSection.tsx";
import { RestDaysSection } from "./RestDaysSection.tsx";
import { ExceptionalSection } from "./ExceptionalSection.tsx";
import { LeaveBooking } from "./LeaveBooking.tsx";
import { ServiceCapsSection } from "./ServiceCapsSection.tsx";
import { DoctorServicesSection } from "./DoctorServicesSection.tsx";
import { weekToIcs } from "./export-calendar.ts";
import { addException, removeException } from "./schedules-api.ts";
import { clinicToday as today } from "../../lib/clinic-clock.ts";
import { useScheduleEditor } from "./use-schedule-editor.ts";

export function SchedulesPage() {
  const { t } = useLocale();
  const { authFetch, me } = useSession();
  const {
    doctors, doctorId, setDoctorId, doctor, canManageClinicWide, baseline, exceptions, pattern, setPattern, rows, setRows, dirty,
    weekStart, week, loading, loadFailed, saving, saveError, exceptionBusy, setExceptionBusy, exceptionError, setExceptionError,
    readOnly, refresh, templates, onSave,
  } = useScheduleEditor();
  const [servicesVersion, setServicesVersion] = useState(0);

  function onExportCalendar(): void {
    if (doctor === null) return;
    const ics = weekToIcs({
      days: week,
      doctorName: `${doctor.title} ${doctor.fullName}`,
      clinicName: me.memberships.find((m) => m.membershipId === me.membershipId)?.tenantName ?? "",
      busyLabel: t("schedules.week.appointments").replace("{n} ", ""),
      generatedAt: new Date(),
    });
    downloadFile(`${t("schedules.export.filename")}-${weekStart}.ics`, ics, "text/calendar;charset=utf-8");
  }

  function onExport(): void {
    if (pattern === null || doctor === null) return;
    const weekdayNames = [0, 1, 2, 3, 4, 5, 6].map((d) =>
      t(`schedules.weekday.${d}` as TranslationKey),
    );
    const csv = scheduleToCsv({
      doctorName: `${doctor.title} ${doctor.fullName}`,
      clinicName: me.memberships.find((m) => m.membershipId === me.membershipId)?.tenantName ?? "",
      pattern,
      templates,
      exceptions,
      weekdayNames,
      generatedAt: new Date(),
      labels: {
        doctor: t("schedules.doctor.label"),
        clinic: t("shell.switchClinic"),
        pattern: t("schedules.pattern.title"),
        validity: t("schedules.pattern.validity"),
        from: t("schedules.weekly.from"),
        to: t("schedules.weekly.to"),
        daysOff: t("schedules.pattern.daysOff"),
        weekly: t("schedules.weekly.title"),
        day: t("schedules.weekly.day"),
        breaks: t("schedules.breaks.title"),
        breakLabel: t("schedules.breaks.label"),
        exceptions: t("schedules.exceptions.title"),
        date: t("schedules.exceptions.date"),
        type: t("schedules.exceptions.type"),
        scope: t("schedules.exceptions.scope"),
        clinicWide: t("schedules.exceptions.clinicWide"),
        reason: t("schedules.exceptions.reason"),
        wholeDay: t("schedules.exceptions.wholeDay"),
        generatedAt: t("schedules.export.filename"),
      },
    });
    downloadCsv(`${t("schedules.export.filename")}-${doctor.fullName}-${today()}.csv`, csv);
  }

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner size="lg" />
      </div>
    );
  }

  if (loadFailed) return <Card><EmptyState icon={CalendarX} title={t("schedules.loadFailed")} message={t("schedules.loadFailed")} /></Card>;
  if (doctors === null || doctors.length === 0) {
    return <Card><EmptyState icon={Stethoscope} title={t("schedules.noDoctors.title")} message={t("schedules.noDoctors.body")} /></Card>;
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader level={1} icon={CalendarCog} title={t("schedules.title")} subtitle={t("schedules.subtitle")} actions={
        <>
          <Button variant="secondary" size="sm" icon={<Printer size={16} aria-hidden="true" />} onClick={() => window.print()}>
            {t("schedules.export.print")}
          </Button>
          <Button variant="secondary" size="sm" disabled={readOnly} onClick={onExport}>
            {t("schedules.export.spreadsheet")}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={week.length === 0}
            onClick={onExportCalendar}
          >
            {t("schedules.export.calendarFile")}
          </Button>
        </>
      } />

      {/* A doctor account is one doctor, so it gets a label, not a picker. See own-doctor.ts. */}
      <div className="rounded-card bg-surface-raised px-card-x py-card-y shadow-card print:hidden" data-testid="schedule-doctor-bar">
       <div className="w-full max-w-72">
        {isDoctorRole(me) ? (
          <div>
            <span className="block text-sm font-medium text-ink-muted">{t("schedules.doctor.label")}</span>
            <p className="mt-1 text-sm">
              {doctor === null ? "—" : `${doctor.title} ${doctor.fullName} — ${doctor.specialty}`}
            </p>
          </div>
        ) : (
          <Select
            label={t("schedules.doctor.label")}
            value={doctorId ?? ""}
            onChange={(event) => setDoctorId(event.target.value)}
            options={doctors.map((d) => ({ value: d.id, label: `${d.title} ${d.fullName} — ${d.specialty}` }))}
          />
        )}
       </div>
      </div>

      {/* Printed sheets need to say whose schedule they are; on screen the header already does. */}
      <p className="hidden text-sm font-medium print:block">
        {doctor === null ? "" : `${doctor.title} ${doctor.fullName} — ${doctor.specialty}`}
      </p>

      {!readOnly && doctorId !== null && <LeaveBooking authFetch={authFetch} doctorId={doctorId} onDone={() => void refresh(doctorId)} />}

      {baseline.length === 0 && !readOnly && (
        <p className="rounded-lg bg-primary-soft px-3 py-2 text-sm text-primary print:hidden">{t("schedules.settings.firstTime")}</p>
      )}

      <SectionMemory.Provider value={`schedule-settings:${me.membershipId}`}>
      {pattern !== null && (
        <>
          <DoctorHoursSection pattern={pattern} onChange={setPattern} readOnly={readOnly} saving={saving} onSave={() => void onSave()} />
          <RestDaysSection pattern={pattern} onChange={setPattern} readOnly={readOnly} saving={saving} onSave={() => void onSave()} />
          <ExceptionalSection pattern={pattern} rows={rows} onChange={setRows} readOnly={readOnly} saving={saving} error={saveError} onSave={() => void onSave()} />
        </>
      )}

      {doctorId !== null && <ServiceCapsSection key={servicesVersion} authFetch={authFetch} doctorId={doctorId} readOnly={readOnly} />}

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

      {doctorId !== null && (
        <DoctorServicesSection authFetch={authFetch} doctorId={doctorId} readOnly={readOnly} onSaved={() => setServicesVersion((v) => v + 1)} />
      )}
      </SectionMemory.Provider>

      {!readOnly && pattern !== null && (
        <ActionBar
          status={dirty ? { tone: "progress", label: t("schedules.unsaved"), testId: "schedule-bar-state", state: "dirty" } : undefined}
          primary={<Button loading={saving} disabled={pattern.startTime === pattern.endTime} data-testid="schedule-bar-save" onClick={() => void onSave()}>{t("schedules.saveAll")}</Button>}
        />
      )}
    </div>
  );
}

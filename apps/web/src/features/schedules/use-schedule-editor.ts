// The schedule editor's state, loading and saving. The working week is the pattern plus the exceptional rows, built into the stored
// rows on save (pattern.ts); switching doctor clears everything before the fetch, so one doctor's week is never saved onto another's.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSession } from "../auth/session.tsx";
import { isDoctorRole, ownDoctorId } from "../auth/own-doctor.ts";
import { buildTemplates, deriveRows, inferPattern, type ExceptionalRow, type WorkingHoursPattern } from "./pattern.ts";
import { clinicToday as today } from "../../lib/clinic-clock.ts";
import { addDays, weekStartOf } from "./schedule-dates.ts";
import {
  loadDoctors, loadSchedule, loadWeek, saveTemplates, type DoctorSummary, type ScheduleException, type ScheduleTemplate, type WeekDay,
} from "./schedules-api.ts";

export function useScheduleEditor() {
  const { authFetch, me } = useSession();
  const [doctors, setDoctors] = useState<DoctorSummary[] | null>(null);
  const [doctorId, setDoctorId] = useState<string | null>(null);
  const [baseline, setBaseline] = useState<ScheduleTemplate[]>([]);
  const [exceptions, setExceptions] = useState<ScheduleException[]>([]);
  const [pattern, setPatternState] = useState<WorkingHoursPattern | null>(null);
  const [rows, setRowsState] = useState<ExceptionalRow[]>([]);
  const [dirty, setDirty] = useState(false);
  const [weekStart] = useState(() => weekStartOf(today()));
  const [week, setWeek] = useState<WeekDay[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [exceptionBusy, setExceptionBusy] = useState(false);
  const [exceptionError, setExceptionError] = useState<string | null>(null);
  const [readOnly, setReadOnly] = useState(false);

  const canManageClinicWide = me.permissions["doctorSchedules.manage"] === "full";
  const doctor = doctors?.find((d) => d.id === doctorId) ?? null;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const list = await loadDoctors(authFetch);
        if (cancelled) return;
        setDoctors(list);
        const pinned = isDoctorRole(me) ? ownDoctorId(me, list) : null;
        setDoctorId((current) => (isDoctorRole(me) ? pinned : (current ?? list[0]?.id ?? null)));
      } catch {
        if (!cancelled) setLoadFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [authFetch]);

  const refresh = useCallback(async (id: string): Promise<void> => {
    setSaveError(null);
    setExceptionError(null);
    setDirty(false);
    try {
      const schedule = await loadSchedule(authFetch, id);
      const inferred = inferPattern(schedule.templates, today());
      setBaseline(schedule.templates);
      setExceptions(schedule.exceptions);
      setPatternState(inferred);
      setRowsState(deriveRows(schedule.templates, inferred));
      setReadOnly(false);
    } catch {
      // A 404 is the `own` rule, not a fault: empty and read-only is the truthful render.
      setBaseline([]);
      setExceptions([]);
      setPatternState(null);
      setRowsState([]);
      setReadOnly(true);
    }
  }, [authFetch]);

  useEffect(() => {
    if (doctorId === null) return;
    setBaseline([]);
    setPatternState(null);
    setRowsState([]);
    setSaveError(null);
    void refresh(doctorId);
  }, [doctorId, refresh]);

  useEffect(() => {
    if (doctorId === null) return;
    let cancelled = false;
    void loadWeek(authFetch, doctorId, weekStart, addDays(weekStart, 6)).then((days) => { if (!cancelled) setWeek(days); }).catch(() => { if (!cancelled) setWeek([]); });
    return () => { cancelled = true; };
  }, [authFetch, doctorId, weekStart, baseline]);

  const templates = useMemo(() => (pattern === null ? [] : buildTemplates(pattern, rows)), [pattern, rows]);
  const setPattern = (next: WorkingHoursPattern) => { setPatternState(next); setDirty(true); };
  const setRows = (next: ExceptionalRow[]) => { setRowsState(next); setDirty(true); };

  async function onSave(): Promise<void> {
    if (doctorId === null || pattern === null) return;
    setSaving(true);
    setSaveError(null);
    const result = await saveTemplates(authFetch, doctorId, templates);
    if (!result.ok) setSaveError(result.message);
    else await refresh(doctorId);
    setSaving(false);
  }

  return {
    doctors, doctorId, setDoctorId, doctor, canManageClinicWide, baseline, exceptions, pattern, setPattern, rows, setRows, dirty,
    weekStart, week, loading, loadFailed, saving, saveError, exceptionBusy, setExceptionBusy, exceptionError, setExceptionError,
    readOnly, refresh, templates, onSave,
  };
}

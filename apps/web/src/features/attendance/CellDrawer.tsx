// ATTENDANCE-DESIGN v2 §5: one cell's detail and its free edits, each saved at once as a new row with an optional note: any state,
// corrected times, a check-in and check-out on an empty day; with each press's selfie, distance and face flag, admin and owner only.
import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { TextInput } from "../../design-system/fields.tsx";
import { Drawer } from "../../design-system/overlays.tsx";
import { useToast } from "../../design-system/Toast.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { clinicMoment, clinicOffsetMinutes } from "../../lib/clinic-clock.ts";
import { refusalText } from "../platform/refusal-text.ts";
import { addMark, addSession, DAY_STATES, instantOf, LETTER_OF, selfiePhoto, type Cell, type DayState, type Outcome, type SessionView, type StaffMonth } from "./attendance-api.ts";
import { LETTER_TONE, useDayText } from "./day-text.ts";
import { MarkHistory } from "./MarkHistory.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
const hhmm = (iso: string | null) => {
  if (iso === null) return "";
  const at = clinicMoment(new Date(iso));
  return `${String(at.hour).padStart(2, "0")}:${String(at.minute).padStart(2, "0")}`;
};

function Selfie({ authFetch, sessionId, end }: { authFetch: AuthFetch; sessionId: string; end: "in" | "out" }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void selfiePhoto(authFetch, sessionId, end).then((u) => { if (live) setUrl(u); });
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authFetch, sessionId, end]);
  return url === null ? null : <img src={url} alt="" className="h-20 w-20 rounded-lg object-cover" data-testid={`selfie-${end}`} />;
}

interface Props { authFetch: AuthFetch; branchId: string; row: StaffMonth; cell: Cell; editable: boolean; onClose: () => void; onChanged: () => void }

export function CellDrawer({ authFetch, branchId, row, cell, editable, onClose, onChanged }: Props) {
  const { t } = useLocale();
  const toast = useToast();
  const text = useDayText();
  const [note, setNote] = useState("");
  const [times, setTimes] = useState<Record<string, { in: string; out: string }>>({});
  const [fresh, setFresh] = useState({ in: row.shiftStart, out: row.shiftEnd });
  useEffect(() => setTimes(Object.fromEntries(cell.sessions.map((s) => [s.id, { in: hhmm(s.inAt), out: hhmm(s.outAt) }]))), [cell]);

  const offset = clinicOffsetMinutes(new Date(`${cell.date}T12:00:00Z`));
  const base = { branchId, clinicDate: cell.date, staffMemberId: row.staffMemberId, ...(note.trim() ? { note: note.trim() } : {}) };
  async function done(outcomes: Outcome<unknown>[]): Promise<void> {
    const failed = outcomes.find((o) => !o.ok);
    if (failed !== undefined && !failed.ok) toast.push("error", refusalText(t, failed.code, failed.params));
    setNote("");
    onChanged();
  }
  const setState = async (state: DayState) => done([await addMark(authFetch, { ...base, kind: "STATE", state })]);
  async function saveTimes(session: SessionView): Promise<void> {
    const edit = times[session.id];
    if (edit === undefined) return;
    const outcomes: Outcome<unknown>[] = [];
    if (edit.in && edit.in !== hhmm(session.inAt)) outcomes.push(await addMark(authFetch, { ...base, kind: "CHECK_IN_SET", sessionId: session.id, at: instantOf(cell.date, edit.in, offset) }));
    if (edit.out && edit.out !== hhmm(session.outAt)) outcomes.push(await addMark(authFetch, { ...base, kind: "CHECK_OUT_SET", sessionId: session.id, at: instantOf(cell.date, edit.out, offset) }));
    if (outcomes.length > 0) await done(outcomes);
  }
  const addTimes = async () => done([await addSession(authFetch, { staffMemberId: row.staffMemberId, clinicDate: cell.date, checkIn: fresh.in, ...(fresh.out ? { checkOut: fresh.out } : {}) })]);

  return (
    <Drawer open onOpenChange={(open) => { if (!open) onClose(); }} title={`${row.fullName} · ${text.date(cell.date)}`}>
      <div className="flex flex-col gap-4" data-testid="cell-drawer">
        <p className="flex items-center gap-2 text-sm">
          <span className={`inline-flex h-7 w-7 items-center justify-center rounded font-semibold ${LETTER_TONE[cell.letter]}`}>{cell.letter || "—"}</span>
          {text.letter(cell.letter)}
          {cell.lateMinutes > 0 ? <span className="numeric text-warning">{t("attendance.lateBy").replace("{m}", String(cell.lateMinutes))}{cell.excused ? ` · ${t("attendance.excused").replace("{m}", String(cell.excusedMinutes))}` : ""}</span> : null}
          {cell.overtimeMinutes > 0 ? <span className="numeric text-success">{t("attendance.overtimeBy").replace("{h}", text.hours(cell.overtimeMinutes))}</span> : null}
        </p>
        {!editable ? <p className="rounded-lg bg-surface-sunken px-3 py-2 text-sm text-ink-muted">{row.locked ? t("attendance.monthLocked") : t("attendance.readOnly")}</p> : null}
        {editable ? (
          <div className="flex flex-wrap gap-2" data-testid="state-buttons">
            {DAY_STATES.map((state) => (
              <button key={state} type="button" onClick={() => void setState(state)} data-testid={`state-${LETTER_OF[state]}`}
                className={`h-9 min-w-9 rounded-lg border border-border px-2 text-sm font-semibold ${LETTER_TONE[LETTER_OF[state]]} ${cell.letter === LETTER_OF[state] ? "ring-2 ring-primary" : ""}`}>
                {LETTER_OF[state]} <span className="text-xs font-normal">{text.state(state)}</span>
              </button>
            ))}
          </div>
        ) : null}
        {cell.sessions.map((session) => (
          <div key={session.id} className="flex flex-col gap-2 rounded-lg border border-border p-3" data-testid="cell-session">
            <div className="flex gap-2">
              <TextInput label={t("attendance.in")} type="time" disabled={!editable} value={times[session.id]?.in ?? ""} data-testid="session-in"
                onChange={(e) => setTimes((all) => ({ ...all, [session.id]: { in: e.target.value, out: all[session.id]?.out ?? "" } }))} />
              <TextInput label={t("attendance.out")} type="time" disabled={!editable} value={times[session.id]?.out ?? ""} data-testid="session-out"
                onChange={(e) => setTimes((all) => ({ ...all, [session.id]: { in: all[session.id]?.in ?? "", out: e.target.value } }))} />
            </div>
            {editable ? <Button variant="secondary" size="sm" onClick={() => void saveTimes(session)} data-testid="session-save">{t("attendance.saveTimes")}</Button> : null}
            {session.recordedInAt !== session.inAt || session.recordedOutAt !== session.outAt ? (
              <p className="numeric text-xs text-ink-muted">{t("attendance.recorded").replace("{in}", text.time(session.recordedInAt)).replace("{out}", session.recordedOutAt ? text.time(session.recordedOutAt) : "…")}</p>
            ) : null}
            <div className="flex flex-wrap items-start gap-3 text-xs" data-testid="session-evidence">
              {(["in", "out"] as const).map((end) => {
                const face = end === "in" ? session.inFace : session.outFace;
                const distance = end === "in" ? session.inDistanceM : session.outDistanceM;
                const mode = end === "in" ? session.inMode : session.outMode;
                if (mode === null) return null;
                return (
                  <div key={end} className="flex flex-col gap-1">
                    <span className="font-semibold">{t(end === "in" ? "attendance.in" : "attendance.out")} · {t(mode === "LINK" ? "attendance.mode.LINK" : "attendance.mode.ADMIN")}</span>
                    {(end === "in" ? session.inSelfie : session.outSelfie) ? <Selfie authFetch={authFetch} sessionId={session.id} end={end} /> : null}
                    {distance !== null ? <span className="numeric">{t("attendance.distance").replace("{m}", String(distance))}</span> : null}
                    {face === "MISMATCH" ? <span className="text-danger" data-testid="face-flag">{t("attendance.faceMismatch")}</span> : null}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
        {editable && cell.sessions.length === 0 ? (
          <div className="flex flex-wrap items-end gap-2 rounded-lg border border-dashed border-border p-3" data-testid="add-times">
            <TextInput label={t("attendance.in")} type="time" value={fresh.in} onChange={(e) => setFresh((f) => ({ ...f, in: e.target.value }))} data-testid="add-in" />
            <TextInput label={t("attendance.out")} type="time" value={fresh.out} onChange={(e) => setFresh((f) => ({ ...f, out: e.target.value }))} data-testid="add-out" />
            <Button variant="secondary" size="sm" onClick={() => void addTimes()} data-testid="add-save">{t("attendance.addTimes")}</Button>
          </div>
        ) : null}
        {editable ? <TextInput label={t("attendance.noteOptional")} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} data-testid="mark-note" /> : null}
        <p className="text-sm font-semibold">{t("attendance.history")}</p>
        <MarkHistory marks={row.marks.filter((m) => m.clinicDate === cell.date)} />
      </div>
    </Drawer>
  );
}

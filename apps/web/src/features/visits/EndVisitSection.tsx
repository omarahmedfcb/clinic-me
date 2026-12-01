// Follow-up, pause and completion (Q6, Q24, Q26, Q34) in one hook, so the v2 screen puts the follow-up in its card and the pause and
// «إنهاء الزيارة» in the action bar on one state; completion saves the autosave and orders first, and says whether the follow-up was booked.
import { useState } from "react";
import { CalendarCheck } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { Card } from "../../design-system/display.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { formatMinor } from "../../i18n/format.ts";
import { refusalText } from "../../i18n/refusals.ts";
import { completeVisit, type CompletedVisit } from "./draft-api.ts";
import { pauseVisit, resumeVisit } from "./pause-api.ts";
import { runPendingSaves } from "./pending-saves.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
type FollowUpMode = "NONE" | "INTERVAL" | "DATE";

export interface EndVisitInput {
  authFetch: AuthFetch;
  appointmentId: string;
  visitId: string;
  revision: () => number;
  flush: () => Promise<void>;
  onCompleted: (completed: CompletedVisit) => void;
  currency: string;
}

export type EndVisit = ReturnType<typeof useEndVisit>;

export function useEndVisit({ currency, authFetch, appointmentId, visitId, revision, flush, onCompleted }: EndVisitInput) {
  const { t, locale } = useLocale();
  const withMoney = (params: Record<string, unknown>): Record<string, unknown> =>
    typeof params["limit"] === "number" ? { ...params, limit: formatMinor(params["limit"], currency, locale) } : params;
  const [mode, setMode] = useState<FollowUpMode>("NONE");
  const [days, setDays] = useState("14");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [paused, setPaused] = useState(false);
  const [pauseReason, setPauseReason] = useState("");

  async function end(): Promise<void> {
    setBusy(true);
    setMessage(null);
    await flush();
    if (!(await runPendingSaves(visitId))) {
      setBusy(false);
      setMessage(t("visit.endOrdersNotSaved"));
      return;
    }
    const result = await completeVisit(authFetch, appointmentId, visitId, {
      expectedRevision: revision(),
      ...(mode === "INTERVAL" ? { followUpIntervalDays: Math.max(1, Number(days) || 1) } : {}),
      ...(mode === "DATE" && date !== "" ? { followUpDate: date } : {}),
    });
    setBusy(false);
    if (!result.ok) {
      setMessage(result.reason === "STALE" ? t("visit.endStale") : result.reason === "ALREADY_COMPLETED" ? t("visit.alreadyCompleted")
        : result.refusal === undefined ? t("visit.endFailed") : refusalText({ code: result.refusal.code, params: withMoney(result.refusal.params) }, t));
      return;
    }
    setDone(true);
    const { followUpDate, followUpAppointmentId } = result.completed;
    setMessage(followUpDate === null ? t("visit.ended")
      : followUpAppointmentId === null ? t("followUp.notBooked").replace("{at}", followUpDate) : t("followUp.booked").replace("{at}", followUpDate));
    onCompleted(result.completed);
  }

  async function togglePause(): Promise<void> {
    setBusy(true);
    setMessage(null);
    const moved = paused ? await resumeVisit(authFetch, appointmentId) : await pauseVisit(authFetch, appointmentId, pauseReason.trim());
    setBusy(false);
    if (!moved) return setMessage(t("visit.pauseFailed"));
    setPaused(!paused);
    setMessage(paused ? null : t("visit.paused"));
  }

  return { mode, setMode, days, setDays, date, setDate, busy, message, done, paused, pauseReason, setPauseReason, end, togglePause };
}

export function FollowUpCard({ visit }: { visit: EndVisit }) {
  const { t } = useLocale();
  return (
    <Card title={t("followUp.title")} icon={CalendarCheck} testId="visit-follow-up">
      <div className="grid gap-3">
        <Select label={t("followUp.title")} value={visit.mode} onChange={(event) => visit.setMode(event.target.value as FollowUpMode)}
          options={[{ value: "NONE", label: t("followUp.none") }, { value: "INTERVAL", label: t("followUp.interval") }, { value: "DATE", label: t("followUp.date") }]} />
        {visit.mode === "INTERVAL" && <TextInput label={t("followUp.days")} numeric value={visit.days} onChange={(event) => visit.setDays(event.target.value)} />}
        {visit.mode === "DATE" && <TextInput label={t("followUp.date")} type="date" value={visit.date} onChange={(event) => visit.setDate(event.target.value)} />}
      </div>
    </Card>
  );
}

export function PauseControl({ visit }: { visit: EndVisit }) {
  const { t } = useLocale();
  return (
    <span className="flex flex-wrap items-center gap-2">
      {!visit.paused && !visit.done && (
        <input aria-label={t("visit.pauseReason")} placeholder={t("visit.pauseReason")} value={visit.pauseReason} onChange={(event) => visit.setPauseReason(event.target.value)}
          className="w-44 rounded-lg border border-border-strong bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus:border-primary" />
      )}
      <Button data-testid={visit.paused ? "resume-visit" : "pause-visit"} variant="secondary" disabled={visit.done} onClick={() => void visit.togglePause()}>
        {t(visit.paused ? "visit.resume" : "visit.pause")}
      </Button>
    </span>
  );
}

export function EndVisitButton({ visit }: { visit: EndVisit }) {
  const { t } = useLocale();
  return <Button data-testid="end-visit" loading={visit.busy} disabled={visit.done} onClick={() => void visit.end()}>{t("visit.end")}</Button>;
}

export function EndVisitMessage({ visit }: { visit: EndVisit }) {
  return visit.message === null ? null : <p role="status" data-testid="end-visit-message" className="basis-full text-sm text-ink-muted">{visit.message}</p>;
}

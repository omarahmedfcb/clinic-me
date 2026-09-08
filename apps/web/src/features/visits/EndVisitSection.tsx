// The follow-up (Q24) and the button that finishes the visit (Q26), plus Q27's disabled placeholder.
// Ending the visit is Q6's completion: one act, which also returns the patient to reception.

import { useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Select, TextInput } from "../../design-system/fields.tsx";
import { useLocale } from "../../i18n/locale-context.tsx";
import { completeVisit, type CompletedVisit } from "./draft-api.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

type FollowUpMode = "NONE" | "INTERVAL" | "DATE";

interface Props {
  authFetch: AuthFetch;
  appointmentId: string;
  visitId: string;
  /** The revision the screen last saw confirmed. Completion is a write and compares against it. */
  revision: () => number;
  /** Flushes anything typed but not yet saved, so completion cannot race the autosave. */
  flush: () => Promise<void>;
  onCompleted: (completed: CompletedVisit) => void;
}

export function EndVisitSection({
  authFetch,
  appointmentId,
  visitId,
  revision,
  flush,
  onCompleted,
}: Props) {
  const { t } = useLocale();
  const [mode, setMode] = useState<FollowUpMode>("NONE");
  const [days, setDays] = useState("14");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function end(): Promise<void> {
    setBusy(true);
    setMessage(null);
    // Anything still in the autosave timer goes first: completing with unflushed text would refuse
    // on the revision, or worse, finish a visit without the last sentence.
    await flush();

    const result = await completeVisit(authFetch, appointmentId, visitId, {
      expectedRevision: revision(),
      ...(mode === "INTERVAL" ? { followUpIntervalDays: Math.max(1, Number(days) || 1) } : {}),
      ...(mode === "DATE" && date !== "" ? { followUpDate: date } : {}),
    });
    setBusy(false);

    if (!result.ok) {
      setMessage(
        result.reason === "STALE"
          ? t("visit.endStale")
          : result.reason === "ALREADY_COMPLETED"
            ? t("visit.alreadyCompleted")
            : t("visit.endFailed"),
      );
      return;
    }

    setDone(true);
    const { followUpDate, followUpAppointmentId } = result.completed;
    setMessage(
      followUpDate === null
        ? t("visit.ended")
        : followUpAppointmentId === null
          ? // Never silent: a follow-up nobody knows is missing is worse than none at all.
            t("followUp.notBooked").replace("{at}", followUpDate)
          : t("followUp.booked").replace("{at}", followUpDate),
    );
    onCompleted(result.completed);
  }

  return (
    <section className="mt-4 grid gap-3 rounded-lg border border-border p-3">
      <h2 className="text-sm font-semibold text-ink">{t("followUp.title")}</h2>

      <div className="grid gap-2 sm:grid-cols-2 sm:items-end">
        <Select
          label={t("followUp.title")}
          value={mode}
          options={[
            { value: "NONE", label: t("followUp.none") },
            { value: "INTERVAL", label: t("followUp.interval") },
            { value: "DATE", label: t("followUp.date") },
          ]}
          onChange={(event) => setMode(event.target.value as FollowUpMode)}
        />
        {mode === "INTERVAL" && (
          <TextInput
            label={t("followUp.days")}
            numeric
            value={days}
            onChange={(event) => setDays(event.target.value)}
          />
        )}
        {mode === "DATE" && (
          <TextInput
            label={t("followUp.date")}
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button data-testid="end-visit" loading={busy} disabled={done} onClick={() => void end()}>
          {t("visit.end")}
        </Button>

        {/* Q27, a deliberate exception to the no-dead-buttons rule: a visible gap is information,
            where a missing one is indistinguishable from a bug. Disabled, and no handler. */}
        <Button
          data-testid="stock-button"
          variant="secondary"
          disabled
          title={t("visit.stockTooltip")}
        >
          {t("visit.stock")} — {t("visit.stockSoon")}
        </Button>
      </div>

      {message !== null && (
        <p role="status" data-testid="end-visit-message" className="text-sm text-ink-muted">
          {message}
        </p>
      )}
    </section>
  );
}

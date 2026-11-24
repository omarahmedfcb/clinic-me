// ATTENDANCE-DESIGN v2 §4: «طلب» on the staff page: a leave day, or an expected late arrival with its time, with an optional note.
import { useState } from "react";
import { Button } from "../../../design-system/Button.tsx";
import { Select, TextInput } from "../../../design-system/fields.tsx";
import { useLocale } from "../../../i18n/locale-context.tsx";
import { refusalText } from "../../platform/refusal-text.ts";
import { sendRequest } from "./staff-link-api.ts";

export function RequestForm({ token, today, onDone, onCancel }: { token: string; today: string; onDone: () => void; onCancel: () => void }) {
  const { t } = useLocale();
  const [kind, setKind] = useState<"LEAVE" | "LATE">("LEAVE");
  const [date, setDate] = useState(today);
  const [time, setTime] = useState("10:00");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(): Promise<void> {
    setBusy(true);
    const outcome = await sendRequest(token, { kind, clinicDate: date, ...(kind === "LATE" ? { expectedTime: time } : {}), ...(note.trim() ? { note: note.trim() } : {}) });
    setBusy(false);
    if (outcome.ok) onDone();
    else setError(refusalText(t, outcome.code, outcome.params));
  }

  return (
    <div className="flex flex-col gap-3" data-testid="request-form">
      <Select label={t("staffPage.requestKind")} value={kind} onChange={(e) => setKind(e.target.value as "LEAVE" | "LATE")} data-testid="request-kind"
        options={[{ value: "LEAVE", label: t("staffPage.request.LEAVE") }, { value: "LATE", label: t("staffPage.request.LATE") }]} />
      <TextInput label={t("staffPage.requestDate")} type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} data-testid="request-date" />
      {kind === "LATE" ? <TextInput label={t("staffPage.requestTime")} type="time" value={time} onChange={(e) => setTime(e.target.value)} data-testid="request-time" /> : null}
      <TextInput label={t("staffPage.requestNote")} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} data-testid="request-note" />
      {error !== null ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      <div className="flex gap-2">
        <Button loading={busy} disabled={date === ""} onClick={() => void submit()} data-testid="request-send">{t("staffPage.requestSend")}</Button>
        <Button variant="ghost" onClick={onCancel}>{t("staffPage.cancel")}</Button>
      </div>
    </div>
  );
}
